import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.mjs';
import { templates } from '../public/templates.js';
import { validateForm,validateAnswers } from '../public/schema.js';
import { dayKey,summarize,toCsv } from '../api/analytics.mjs';

const template=()=>structuredClone(templates[1]);
const valid=()=>({q1:4,q2:['搜索','项目看板'],q3:0,q4:'家里'});
const submission=(answers=valid(),version=1)=>({token:randomUUID(),version,answers});

async function fixture(t, {seed=false,dbPath=':memory:'}={}) {
  const app = createApp({dbPath,seed});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const origin='http://127.0.0.1:'+app.address().port;
  async function close() {
    if (app.listening) {
      const done=once(app,'close');
      app.close();
      await done;
    }
  }
  t.after(close);
  const raw=(path,init={})=>fetch(origin+path,init);
  async function call(path,method='GET',body,expected=200) {
    const r=await raw(path,{method,body:JSON.stringify(body),headers:{'Content-Type':'application/json',Origin:origin}});
    const data=await r.json();
    assert.equal(r.status,expected,`${method} ${path} → ${r.status}: ${data.error??''}`);
    if(expected>=400)assert.equal(typeof data.error,'string');
    return data;
  }
  const make=(content=template())=>call('/api/surveys','POST',{content},201);
  const published=async(content)=>{
    const draft=await make(content);
    const url='/api/surveys/'+draft.id;
    const s=await call(url+'/publish','POST',{rev:draft.rev});
    return {s,url,publicPath:'/api/public/'+s.slug};
  };
  return {origin,raw,call,make,published,close};
}

describe('HTTP 主流程',()=>{
  test('静态页面与前端模块同源可用，拒绝暴露数据库、源文件与任意路径',async t=>{
    const {raw}=await fixture(t);
    for (const path of ['/','/s/example','/app.js','/ui.js','/style.css','/schema.js','/logo.svg','/templates.js','/editor.js','/respond.js','/reports.js']) {
      const res=await raw(path);
      assert.equal(res.status,200);
      assert.ok((await res.text()).length>80);
      assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    }
    for (const path of ['/data/pulse.sqlite','/server.mjs','/foo','/api/store.mjs'])assert.equal((await raw(path)).status,404);
  });

  test('草稿可暂存空字段，预览发布前必须完成题目，关闭时仍保留所有版本',async t=>{
    const {make,call}=await fixture(t);
    let s=await make(templates[0]);
    const url='/api/surveys/'+s.id;
    const pub='/api/public/'+s.slug;
    assert.equal(s.status,'draft');
    await call(pub,'GET',undefined,404);
    await call(url+'/publish','POST',{rev:s.rev},400);
    await call(url+'/close','POST',{rev:s.rev},409);
    s=await call(url,'PATCH',{rev:s.rev,content:template()});
    s=await call(url+'/publish','POST',{rev:s.rev});
    assert.equal(s.active,1);
    s=await call(url+'/publish','POST',{rev:s.rev});
    assert.equal(s.active,1);
    const publicForm=await call(pub);
    assert.deepEqual(Object.keys(publicForm).sort(),['content','publishedAt','version']);
    const first=await call(pub,'POST',submission(),201);
    assert.equal(first.duplicate,false);
    s=await call(url+'/close','POST',{rev:s.rev});
    await call(pub,'GET',undefined,410);
    await call(pub,'POST',submission(),410);
    assert.equal((await call(url+'/results')).stats.size,1);
    await call(url,'DELETE',{rev:s.rev},409);
    s=await call(url+'/publish','POST',{rev:s.rev});
    assert.equal(s.active,1);
    assert.equal(s.count,1);
    assert.equal((await call(pub)).version,1);
  });

  test('可删除无答卷问卷；不允许使用旧版本号删除、保存或覆盖发布',async t=>{
    const {published,call}=await fixture(t);
    const {s,url,publicPath}=await published();
    const content=template();content.title='新标题';
    const saved=await call(url,'PATCH',{rev:s.rev,content});
    await call(url,'PATCH',{rev:s.rev,content:template()},409);
    await call(url+'/publish','POST',{rev:s.rev},409);
    await call(url,'DELETE',{rev:s.rev},409);
    assert.equal(saved.dirty,1);
    assert.notEqual((await call(publicPath)).content.title,content.title);
    await call(url,'DELETE',{rev:saved.rev});
    await call(publicPath,'GET',undefined,404);
    assert.deepEqual(await call('/api/surveys'),[]);
  });

  test('更新题型与题目顺序后拒收旧版本新答卷，按快照读历史，不混合统计',async t=>{
    const {call,published}=await fixture(t);
    const {s,url,publicPath}=await published();
    await call(publicPath,'POST',submission(),201);
    const c=template();
    c.questions[0].prompt='修改后的口径';
    c.questions[3].options=['北京','上海'];
    c.questions.pop();
    c.questions.push({id:'qNew',type:'text',prompt:'新问题',required:false,hint:''});
    c.questions.reverse();
    const edited=await call(url,'PATCH',{rev:s.rev,content:c});
    assert.equal((await call(publicPath)).version,1);
    await call(publicPath,'POST',submission(),201);
    const latest=await call(url+'/publish','POST',{rev:edited.rev});
    assert.equal(latest.active,2);
    assert.equal(latest.slug,s.slug);
    await call(publicPath,'POST',submission(),409);
    await call(publicPath,'POST',submission({...valid(),q3:10,q4:'上海'},2),201);
    const old=await call(url+'/results?version=1');
    assert.equal(old.stats.size,2);
    assert.equal(old.content.questions[0].prompt,template().questions[0].prompt);
    const current=await call(url+'/results?version=2&baseline=1');
    assert.equal(current.stats.size,1);
    const grouped=Object.fromEntries(current.comparison.questions.map(q=>[q.id,q]));
    assert.equal(grouped.q1.state,'changed');
    assert.equal(grouped.q5.state,'removed');
    assert.equal(grouped.qNew.state,'added');
    assert.deepEqual(grouped.q4.fields,['options']);
    assert.deepEqual(grouped.q3.details[0],{label:'净推荐值',old:-100,current:100,delta:200,unit:'分'});
    await call(url+'/results?version=1&baseline=2','GET',undefined,400);
    await call(url+'/results?version=9','GET',undefined,404);
    await call(url+'/results?version=1&page=0','GET',undefined,400);
  });

  test('两次同时保存只允许一次成功，状态冲突不会悄悄覆盖他人操作',async t=>{
    const {raw,published}=await fixture(t);
    const {s,url}=await published();
    const attempts=await Promise.all(['A','B'].map(title=>raw(url,{
      method:'PATCH',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({rev:s.rev,content:{...template(),title}})
    })));
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
    assert.equal((await (await raw(url)).json()).rev,s.rev+1);
  });

  test('多次并发提交同一标识只写入一次，重复请求可在问卷关闭后重试',async t=>{
    const {call,published,raw}=await fixture(t);
    const {s,url,publicPath}=await published();
    const body=submission();
    const rows=await Promise.all(Array.from({length:12},()=>raw(publicPath,{
      method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}
    })));
    assert.equal(rows.filter(r=>r.status===201).length,1);
    assert.equal(rows.filter(r=>r.status===200).length,11);
    const outcomes=await Promise.all(rows.map(r=>r.json()));
    assert.equal(new Set(outcomes.map(o=>o.id)).size,1);
    assert.equal((await call(url)).count,1);
    await call(publicPath,'POST',{...body,answers:{...valid(),q3:9}},409);
    await call(url+'/close','POST',{rev:s.rev});
    assert.equal((await call(publicPath,'POST',body)).duplicate,true);
  });

  test('对不可信请求重复校验并拒绝跨站、损坏、过大与非 JSON 的写入',async t=>{
    const {raw,published,call}=await fixture(t);
    const {publicPath,url}=await published();
    for (const answers of [
      {},null,{...valid(),q1:'3'},{...valid(),q2:[]},{...valid(),q3:11},
      {...valid(),q4:'无效选项'},{...valid(),q2:['搜索','搜索']},{...valid(),q5:'0'.repeat(2001)},
      {...valid(),extra:'伪造'},{...valid(),q5:[]}
    ])await call(publicPath,'POST',submission(answers),400);
    const post=(body,headers={})=>raw(publicPath,{method:'POST',headers:{'Content-Type':'application/json',...headers},body});
    assert.equal((await post('oops')).status,400);
    assert.equal((await post('[]')).status,400);
    assert.equal((await post('{}',{'Content-Type':'text/plain'})).status,415);
    assert.equal((await post('{}',{Origin:'https://elsewhere.invalid'})).status,403);
    assert.equal((await post('x'.repeat(530000))).status,413);
    assert.equal((await call(url)).count,0);
  });

  test('样例数据、比较、分页及 CSV 保持版本一致，分析基于已交卷人群',async t=>{
    const {call,raw}=await fixture(t,{seed:true});
    const list=await call('/api/surveys');
    assert.equal(list.length,6);
    assert.equal(list.reduce((n,s)=>n+s.count,0),212);
    const s=list.find(s=>s.active===2);
    const url='/api/surveys/'+s.id;
    const r=await call(url+'/results?version=2&baseline=1&page=7');
    assert.equal(r.stats.size,66);
    assert.equal(r.comparison.size,40);
    assert.equal(r.rows.length,6);
    assert.equal(r.stats.week.length,7);
    assert.equal(r.comparison.questions.filter(q=>q.state==='changed').length,1);
    assert.equal(r.comparison.questions.filter(q=>q.state==='removed').length,1);
    const csv=await raw(url+'/responses.csv?version=1');
    assert.match(csv.headers.get('content-disposition'),/-v1.csv/);
    const buffer=Buffer.from(await csv.arrayBuffer());
    assert.equal(buffer.subarray(0,3).toString('hex'),'efbbbf');
    assert.match(buffer.toString(),/你来自哪个渠道/);
    assert.equal(buffer.toString().trimEnd().split('\r\n').length,41);
  });

  test('SQLite 重启后保留数据，空数据模式不会二次注入样例',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'pulse-'));
    const dbPath=join(dir,'state.sqlite');
    let first,second;
    try {
      first=await fixture(t,{dbPath});
      const {url,publicPath}=await first.published();
      await first.call(publicPath,'POST',submission(),201);
      await first.close();
      second=await fixture(t,{dbPath,seed:true});
      assert.equal((await second.call('/api/surveys')).length,1);
      assert.equal((await second.call(url)).count,1);
    } finally {
      await first?.close();await second?.close();
      rmSync(dir,{recursive:true,force:true});
    }
  });
});

describe('校验与报表口径',()=>{
  test('校验模版、唯一题号和去空白后重复选项，0 分是有效回答',()=>{
    for(const t of templates.slice(1))assert.deepEqual(validateForm(t),t);
    const c=template();c.questions[0].id=c.questions[1].id;
    assert.throws(()=>validateForm(c),/重复/);
    const d=template();d.questions[1].options=[' 搜索','搜索 '];
    assert.throws(()=>validateForm(d),/重复选项/);
    const safe=validateAnswers(template(),{...valid(),q5:'  '});
    assert.equal(safe.q3,0);
    assert.equal('q5' in safe,false);
    assert.deepEqual(safe.q2,['项目看板','搜索']);
  });
  test('UTC+8 过日边界、NPS 分组、填答率与多选题分母',()=>{
    const t=Date.parse('2026-12-18T16:00:00Z');
    assert.equal(dayKey(t),'2026-12-19');
    const rows=[0,6,7,8,9,10].map((q3,i)=>({createdAt:i===0?t-1:t,answers:{...valid(),q3}}));
    const a=summarize(template(),rows,t);
    assert.equal(a.week.at(-1).count,5);assert.equal(a.week.at(-2).count,1);
    assert.equal(a.answerRate,80);
    assert.equal(a.metrics[1].bars.reduce((sum,b)=>sum+b.pct,0),200);
    assert.equal(a.metrics[2].nps,0);
    assert.equal(a.metrics[2].passives,2);
    assert.equal(summarize(template(),[],t).metrics[2].nps,null);
  });
  test('CSV 对逗号、换行、双引号和表格公式开头进行处理',()=>{
    const content=template();
    const data=toCsv({content,version:1},[
      {id:'a',createdAt:0,answers:{...valid(),q5:'=1+2'}},
      {id:'b',createdAt:5,answers:{...valid(),q5:'这是一条,"原文"\n第二行'}}
    ]);
    assert.ok(data.includes('"\'=1+2"'));
    assert.ok(data.includes('"这是一条,""原文""\n第二行"'));
    assert.ok(data.includes('"1970-01-01 08:00:00"'));
  });
});
