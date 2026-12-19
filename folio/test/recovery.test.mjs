import assert from 'node:assert/strict';
import test from 'node:test';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {createApp} from '../server.mjs';

// Controller integration only. A small input/output adapter records text and listeners.
// It does not parse HTML, execute a browser, or test CSS and printed layout.
class Surface {
  constructor() {
    this.listeners={};
    this.dataset={};
    this.children=[];
    this.style={setProperty(){}};
    this.classList={toggle(){},add(){}};
    this.textContent='';
    this.innerHTML='';
  }
  addEventListener(name,callback){this.listeners[name]=callback;}
  close(){this.open=false;}
  showModal(){this.open=true;}
  querySelector(){return null;}
  setAttribute(){}
  scrollTo(){}
  focus(){}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  get firstElementChild(){return this.children[0];}
  get lastElementChild(){return this.children.at(-1);}
  get childElementCount(){return this.children.length;}
  getBoundingClientRect(){return {bottom:this.className==='print-area'?1000:10};}
  querySelectorAll(){return [];}
}
async function until(condition){
  const end=Date.now()+3000;
  while(!condition()){
    if(Date.now()>end) throw new Error('未观察到预期的界面状态变化');
    await sleep(10);
  }
}

import {blank,LIMIT,validate} from '../public/model.js';
const key='folio.working.v1';
let sequence=0;
async function fixture(t) {
  const api=createApp({filename:':memory:'});
  api.listen(0,'127.0.0.1');
  await once(api,'listening');
  t.after(()=>new Promise(resolve=>api.close(resolve)));
  const url='http://127.0.0.1:'+api.address().port+'/api/resumes';
  const net=globalThis.fetch;
  async function read(path='') {return (await net(url+path)).json();}
  const [first]=await read();
  const id=first.id;
  const current=()=>read('/'+id);
  const row=await current();
  const page=new Surface(), controls=new Map(), data=new Map(), downloads=[], writes=[];
  const select=k=>{if(!controls.has(k)) controls.set(k,new Surface());return controls.get(k);};
  page.querySelector=select;
  page.getElementById=k=>select('#'+k);
  page.body=new Surface();
  page.createElement=tag=>{
    const el=new Surface();
    if(tag==='a') el.click=()=>downloads.push({name:el.download,text:net(el.href).then(r=>r.text())});
    return el;
  };
  const flags={};
  const timeout=globalThis.setTimeout;
  const replacements={
    document:page,window:new Surface(),matchMedia:()=>new Surface(),
    ResizeObserver:class{observe(){}},
    requestAnimationFrame:cb=>setImmediate(cb),cancelAnimationFrame:id=>clearImmediate(id),
    sessionStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
    async fetch(path,options){
      if(flags.offline) throw new Error('offline');
      const method=options.method;
      if(method!=='GET') writes.push(method);
      if(method==='PUT' && flags.beforeWrite){
        await flags.beforeWrite();
        throw new Error('request was not delivered');
      }
      const response=await net(new URL(path,url),options);
      if(method==='PUT' && flags.drop && response.ok){
        await response.text();
        flags.drop=false;
        await flags.afterCommit?.();
        throw new Error('lost response');
      }
      return response;
    },
    setTimeout:(fn,delay)=>{const timer=timeout(fn,delay);timer.unref();return timer;}
  };
  for(const [k,value] of Object.entries(replacements)){
    const original=globalThis[k];
    globalThis[k]=value;
    t.after(()=>{if(original===undefined) delete globalThis[k];else globalThis[k]=original;});
  }
  return {flags,data,row,downloads,writes,read,current,select,win:replacements.window,
    start:()=>import('../public/app.js?test='+ ++sequence),
    click:(act,attrs={})=>page.listeners.click({target:{closest:()=>({dataset:{act,...attrs}})}}),
    status:()=>select('#save-state').innerHTML,
    edit:value=>select('#body').listeners.input({target:{dataset:{field:'identity.name'},type:'text',value}}),
    upload:async file=>{
      const target={files:[file],value:'x'};
      await select('#json').listeners.change({target});
      assert.equal(target.value,'');
    },
    async update(version,name){
      const document=blank('另一个窗口');
      document.identity.name=name;
      const res=await net(url+'/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,document})});
      assert.equal(res.status,200);
    }
  };
}

test('启动断网保留原草稿，可下载，重连后自动保存一次',async t=>{
  const f=await fixture(t);
  f.row.document.identity.name='离线编辑';
  const raw=JSON.stringify(f.row);
  f.data.set(key,raw);
  f.flags.offline=true;
  await f.start();
  assert.ok(f.data.get(key)===raw,'断网启动误删暂存');
  f.click('rescue');
  assert.deepEqual(JSON.parse(await f.downloads[0].text),f.row.document);
  f.flags.offline=false;
  f.click('retryBoot');
  await until(()=>f.status().includes('已保存'));
  assert.equal((await f.current()).document.identity.name,'离线编辑');
  assert.deepEqual(f.writes,['PUT']);
  assert.equal(f.data.has(key),false);
});

test('坏草稿按原文抢救，继续操作不能绕过恢复页覆盖它',async t=>{
  const f=await fixture(t);
  const raw='{"document":{"title":"截断';
  f.data.set(key,raw);
  await f.start();
  f.click('example');
  await sleep(30);
  assert.equal(f.data.get(key),raw);
  f.click('rescue');
  assert.match(f.downloads[0].name,/\.txt$/);
  assert.equal(await f.downloads[0].text,raw);
  assert.deepEqual(f.writes,[]);
});

test('过期草稿停止自动写入，保存副本不覆盖另一窗口',async t=>{
  const f=await fixture(t);
  f.row.document.identity.name='我的编辑';
  f.data.set(key,JSON.stringify(f.row));
  await f.update(1,'远端编辑');
  await f.start();
  assert.match(f.select('#alert').innerHTML,/保留为副本/);
  assert.ok(f.data.has(key));
  f.click('fork');
  await until(()=>!f.data.has(key));
  assert.equal((await f.current()).document.identity.name,'远端编辑');
  assert.ok((await f.read()).some(r=>r.name==='我的编辑'&&r.version===1));
  assert.deepEqual(f.writes,['POST']);
});

test('已提交但响应丢失，核对快照后继续保存新输入，无重复历史',async t=>{
  const f=await fixture(t);
  await f.start();
  f.flags.drop=true;
  f.flags.afterCommit=()=>f.edit('第二次修改');
  f.edit('第一次修改');
  f.click('save');
  await until(()=>f.status().includes('已保存')||f.status().includes('失败'));
  assert.match(f.status(),/已保存/);
  const row=await f.current();
  assert.equal(row.version,3);
  assert.equal(row.document.identity.name,'第二次修改');
  assert.deepEqual((await f.read('/'+row.id+'/history')).map(r=>r.version),[2,1]);
  assert.equal((await f.read('/'+row.id+'/history/2')).document.identity.name,'第一次修改');
  assert.deepEqual(f.writes,['PUT','PUT']);
});

test('回读时另一窗口已写入，保留本地稿且不继续写入',async t=>{
  const f=await fixture(t);
  await f.start();
  f.flags.drop=true;
  f.flags.afterCommit=()=>f.update(2,'远端第三版');
  f.edit('未确认修改');
  f.click('save');
  await until(()=>f.status().includes('失败'));
  assert.match(f.select('#alert').innerHTML,/保留为副本/);
  assert.equal(JSON.parse(f.data.get(key)).document.identity.name,'未确认修改');
  assert.equal((await f.current()).document.identity.name,'远端第三版');
  assert.deepEqual(f.writes,['PUT']);
});

test('拒绝 JSON 内的损坏 UTF-8、截断、超限及不支持版本，原稿不变',async t=>{
  const f=await fixture(t);
  await f.start();
  const [left,right]=JSON.stringify(blank('替换点')).split('替换点');
  for(const parts of [[left,new Uint8Array([255]),right],['{'],[' '.repeat(LIMIT)+ '{}'],[JSON.stringify({...blank(),format:'folio/v2'})]]){
    await f.upload(new File(parts,'bad.json'));
    assert.deepEqual(f.writes,[]);
    assert.ok(f.select('#toast').textContent);
  }
  assert.deepEqual(await f.current(),f.row);
});

test('当前编辑立即备份，带 BOM 重导为 v1，旧稿先保存到 v2',async t=>{
  const f=await fixture(t);
  await f.start();
  f.edit('编辑尚未落库 🌱');
  f.click('hide',{idx:0});
  f.click('backup');
  const text=await f.downloads[0].text;
  const copy=JSON.parse(text);
  assert.equal(copy.identity.name,'编辑尚未落库 🌱');
  assert.equal(copy.sections[0].hidden,true);
  assert.equal(copy.identity.phone,f.row.document.identity.phone);
  validate(copy);
  await f.upload(new File(['\uFEFF',text],'copy.json'));
  assert.deepEqual(f.writes,['PUT','POST']);
  const rows=await f.read();
  const other=rows.find(r=>r.id!==f.row.id);
  assert.equal(rows.length,2);
  assert.equal(other.version,1);
  assert.equal((await f.current()).version,2);
  assert.deepEqual((await f.current()).document,copy);
  assert.deepEqual((await f.read('/'+other.id)).document,copy);
  assert.deepEqual(await f.read('/'+other.id+'/history'),[]);
});

test('展示稿去掉隐藏模块与联系方式，可重新导入，原稿不变',async t=>{
  const f=await fixture(t);
  const doc=blank('私人标题');
  Object.assign(doc.identity,{name:'私人姓名',phone:'私人电话',website:'私人网站',city:'私人城市',email:'私人邮箱',summary:'可见正文'});
  doc.sections[0].hidden=true;
  doc.sections[0].title='私人模块';
  await f.start();
  await f.upload(new File([JSON.stringify(doc)],'example.json'));
  f.click('options');
  assert.match(f.select('#dialog').innerHTML,/展示稿/);
  f.click('backupDemo');
  const text=await f.downloads[0].text;
  assert.doesNotMatch(f.downloads[0].name+text,/私人/);
  const copy=JSON.parse(text);
  validate(copy);
  assert.deepEqual(copy.sections,doc.sections.slice(1));
  assert.equal(copy.identity.summary,'可见正文');
  f.click('backup');
  assert.deepEqual(JSON.parse(await f.downloads[1].text),doc);
  await f.upload(new File([text],'demo.json'));
  assert.deepEqual(f.writes,['POST','POST']);
  assert.equal((await f.read()).length,3);
});

test('保存失败阻断导入，离线仍能导出未提交内容',async t=>{
  const f=await fixture(t);
  await f.start();
  f.flags.offline=true;
  f.edit('留在当前稿');
  await f.upload(new File([JSON.stringify(blank())],'ok.json'));
  assert.match(f.status(),/失败/);
  f.click('backup');
  assert.equal(JSON.parse(await f.downloads[0].text).identity.name,'留在当前稿');
  assert.equal((await f.read()).length,1);
  assert.ok(f.data.has(key));
});

test('回读恰好是下一版本但内容不同，不能将别人的写入当成本地成功',async t=>{
  const f=await fixture(t);
  await f.start();
  f.flags.beforeWrite=()=>f.update(1,'他人第二版');
  f.edit('自己的第二版');
  f.click('save');
  await until(()=>f.status().includes('失败')||f.status().includes('已保存'));
  assert.match(f.select('#alert').innerHTML,/保留为副本/);
  assert.equal(JSON.parse(f.data.get(key)).document.identity.name,'自己的第二版');
  const row=await f.current();
  assert.equal(row.version,2);
  assert.equal(row.document.identity.name,'他人第二版');
  assert.deepEqual(f.writes,['PUT']);
});

test('取消放弃或确认后断网均保留坏稿，仅成功载入后清除',async t=>{
  const f=await fixture(t);
  const raw=JSON.stringify({...f.row,version:0});
  f.data.set(key,raw);
  await f.start();
  f.win.confirm=()=>false;
  f.click('discardDraft');
  assert.equal(f.data.get(key),raw);
  f.flags.offline=true;
  f.win.confirm=()=>true;
  f.click('discardDraft');
  await until(()=>f.select('#body').innerHTML.includes('未连接'));
  assert.equal(f.data.get(key),raw);
  f.flags.offline=false;
  f.click('discardDraft');
  await until(()=>f.status().includes('已保存'));
  assert.equal(f.data.has(key),false);
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(await f.current(),f.row);
});

test('恰好 256 KiB 可导入，超出 1 字节在读取前拒绝，慢读取期间不能切稿',async t=>{
  const f=await fixture(t);
  await f.start();
  const text=JSON.stringify(blank('边界'));
  const file=new File([text,' '.repeat(LIMIT-Buffer.byteLength(text))],'limit.json');
  let release,read=false;
  const gate=new Promise(resolve=>{release=resolve;});
  const pending=f.upload({size:file.size,arrayBuffer:async()=>{await gate;return file.arrayBuffer();}});
  assert.equal(f.select('#workspace').inert,true);
  f.click('example');
  release();
  await pending;
  assert.equal(f.select('#workspace').inert,false);
  assert.deepEqual(f.writes,['POST']);
  assert.equal(f.select('#title').textContent,'边界');
  await f.upload({size:LIMIT+1,arrayBuffer(){read=true;}});
  assert.equal(read,false);
  assert.match(f.select('#toast').textContent,/256 KiB/);
  assert.deepEqual(f.writes,['POST']);
});

test('超出字段限额的草稿仍可导出原文，不生成不可导入的 JSON 备份',async t=>{
  const f=await fixture(t);
  await f.start();
  const value='字'.repeat(41);
  f.edit(value);
  f.click('save');
  await until(()=>f.status().includes('失败'));
  f.click('backup');
  assert.match(f.downloads[0].name,/\.txt$/);
  assert.equal(JSON.parse(await f.downloads[0].text).identity.name,value);
  assert.deepEqual(f.writes,[]);
  assert.ok(f.data.has(key));
});
