import {test} from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, unlinkSync, existsSync, rmdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from '../server.mjs';
import { sourceOf, deviceOf, DAY, HOUR, startOfDay, displayTime } from '../lib/domain.mjs';
import { tickSize, pct, curve, donut, channelReport } from '../public/charts.js';

const start = Date.parse('2026-12-19T10:08:00+08:00');
const target = 'https://example.org/work?utm_campaign=portfolio';
const jsonBody = data => ({headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
async function fixture(t,options={}) {
  let now = start;
  const server = createServer({file:':memory:', demo:false,clock:()=>now, ...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = (path,init={}) => fetch(origin+path,{redirect:'manual',...init});
  const write = (method,path,data) => request('/api/'+path,{method,...jsonBody(data)});
  const get = path => request('/api/'+path).then(r=>r.json());
  const close = () => new Promise(resolve=>server.listening ? server.close(resolve) : resolve());
  t.after(close);
  return {
    request,write,get,origin,close,
    create: (code='work',props={}) => write('POST','links',{code,url:target,...props}),
    setClock:t=>{now=t;}
  };
}

test('首页、图表、样式和脚本由本机提供，未公开 SQLite 文件',async t=>{
  const {request} = await fixture(t);
  const html=await request('/');
  assert.match(await html.text(),/Orbit/);
  assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for(const path of ['/icon.svg','/charts.js','/app.js','/styles.css']) assert.equal((await request(path)).status,200);
  for(const path of ['/data/orbit.sqlite','/server.mjs','/lib/store.mjs']) assert.equal((await request(path)).status,404);
});

test('创建短链、标准化短码、自动生成、编辑与版本冲突',async t=>{
  const f = await fixture(t);
  const res = await f.create('Work');
  assert.equal(res.status,201);
  const l=await res.json();
  assert.equal(l.code,'work');
  assert.equal(l.title,'example.org');
  assert.equal((await f.create('WORK')).status,409);
  const auto = await (await f.create('')).json();
  assert.match(auto.code,/^[a-f0-9]{10}$/);
  const patch = data=>f.write('PATCH','links/'+l.id,{version:l.version,...data});
  assert.equal((await patch({code:auto.code})).status,409);
  const updated=await (await patch({url:'https://example.net/updated',code:'next'})).json();
  assert.equal(updated.version,2);
  assert.equal((await patch({title:'旧标签页'})).status,409);
  assert.equal((await f.request('/s/work')).status,404);
  assert.equal((await f.request('/s/next')).headers.get('location'),'https://example.net/updated');
});

test('同时创建同一短码只成功一次',async t=>{
  const f = await fixture(t);
  const results=await Promise.all(Array.from({length:8},()=>f.create('same-code')));
  assert.equal(results.filter(r=>r.status===201).length,1);
  assert.equal(results.filter(r=>r.status===409).length,7);
});

test('拒绝非法目标地址、控制字符和异常字段', async t=>{
  const f=await fixture(t);
  for(const url of ['javascript:alert(1)','file:///tmp/a','ftp://example.org','https://u:p@example.org','https:///bad',
      'http://example.org\r\nLocation: https://bad.example/',f.origin+'/s/loop','//example.org']) {
    assert.equal((await f.create('invalid',{url})).status,400,url);
  }
  for(const slug of ['x','has space','/abc','_abc','foo?bar','中文','x'.repeat(49),'a%00']) {
    assert.equal((await f.create(slug)).status,400,slug);
  }
  for(const attrs of [{active:1},{expiresAt:start-1},{title:'oops\nmore'},{expiresAt:'2028'}]) {
    assert.equal((await f.create('invalid',attrs)).status,400);
  }
  assert.equal((await f.get('summary')).links.length,0);
});

test('写请求验证 JSON 类型、容量和同源；拒绝非法日期和页码',async t=>{
  const f=await fixture(t);
  const post = init=>f.request('/api/links',{method:'POST',...init});
  assert.equal((await post({body:'{}'})).status,415);
  assert.equal((await post({headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal((await post({headers:{origin:'https://elsewhere.example','Content-Type':'application/json'},body:'{}'})).status,403);
  assert.equal((await post(jsonBody({v:'x'.repeat(17000)}))).status,413);
  for(const endpoint of ['summary?days=4','summary?scope=none','visits?page=-1','visits?page=0']) {
    assert.equal((await f.request('/api/'+endpoint)).status,400);
  }
});

test('真实 GET 返回 302，HEAD 不计数，日志不保存完整来源或用户代理',async t=>{
  const f=await fixture(t);
  await f.create();
  const head=await f.request('/s/work',{method:'HEAD'});
  assert.equal(head.status,302);
  assert.equal((await f.get('visits')).total,0);
  const res=await f.request('/s/WORK',{headers:{referer:'https://www.github.com/demo?q=private','user-agent':'iPhone Mobile secret-token'}});
  assert.equal(res.status,302);
  assert.equal(res.headers.get('location'),target);
  assert.equal(res.headers.get('cache-control'),'no-store');
  const log=await f.get('visits');
  assert.equal(log.total,1);
  assert.equal(log.entries[0].device,'手机');
  assert.equal(log.entries[0].source,'github.com');
  assert.doesNotMatch(JSON.stringify(log),/private|secret-token|iPhone/);
});

test('精简来源域名与设备类型，过滤 IP 来源',()=>{
  for(const url of [undefined,'unknown','http://localhost:4176/','https://127.0.0.1/info','https://[2001:db8::1]/','data:text/html,example']) {
    assert.equal(sourceOf(url),'直接访问');
  }
  assert.equal(sourceOf('https://www.Example.org:8080/foo#bar'),'example.org');
  assert.equal(deviceOf('Android Mobile'),'手机');
  assert.equal(deviceOf('Android Tablet'),'平板');
  assert.equal(deviceOf('Googlebot/2.1'),'机器人');
  assert.equal(deviceOf('Mozilla Firefox'),'桌面端');
});

test('暂停、过期和不存在的短码不记访问，过期可恢复',async t=>{
  const f=await fixture(t);
  let l=await (await f.create('work',{expiresAt:start+1000})).json();
  const patch=async data=>l=await (await f.write('PATCH','links/'+l.id,{...data,version:l.version})).json();
  await patch({active:false});
  assert.equal((await f.request('/s/work')).status,410);
  assert.equal((await f.request('/s/missing')).status,404);
  await patch({active:true});
  f.setClock(start+1000);
  assert.equal((await f.request('/s/work')).status,410);
  assert.equal((await f.get('summary')).total,0);
  await patch({expiresAt:null});
  assert.equal((await f.request('/s/work')).status,302);
  assert.equal((await f.get('summary')).total,1);
});

test('渠道组创建遇到第二条冲突会整体回滚，并校验渠道重名',async t=>{
  const f=await fixture(t);
  await f.create('cv-2');
  const group=channels=>f.write('POST','campaigns',{prefix:'cv',title:'作品',url:target,channels});
  assert.equal((await group(['主页','主页'])).status,400);
  assert.equal((await group(['简历','社区','主页'])).status,409);
  assert.equal((await f.request('/s/cv-1')).status,404);
  assert.deepEqual((await f.get('summary')).links.map(l=>l.code),['cv-2']);
});

test('同一作品三个渠道各自计数且禁止改目标，整组删除会核对版本',async t=>{
  const f=await fixture(t);
  const group=await f.write('POST','campaigns',{prefix:'cv',url:target,channels:['简历','主页','邮件']});
  assert.equal(group.status,201);
  const links=await group.json();
  assert.equal(new Set(links.map(l=>l.url)).size,1);
  for(const i of [1,2,2,2]) assert.equal((await f.request('/s/cv-'+i)).status,302);
  const summary=await f.get('summary?days=1&scope=live');
  assert.deepEqual(summary.links.map(l=>[l.channel,l.hits]),[['邮件',0],['主页',3],['简历',1]]);
  assert.equal(summary.total,4);
  assert.equal((await f.get('summary?link='+links[1].id)).total,3);
  assert.equal((await f.write('PATCH','links/'+links[0].id,{version:1,url:'https://example.com/'})).status,400);
  assert.equal((await f.write('DELETE','links/'+links[0].id,{version:1})).status,400);
  assert.equal((await f.write('DELETE','campaigns/cv',{snapshot:'invalid'})).status,409);
  const snapshot=links.map(l=>l.id+':'+l.version).join(',');
  assert.equal((await f.write('DELETE','campaigns/cv',{snapshot})).status,200);
  assert.equal((await f.get('visits')).total,0);
});

test('北京时间日界线前后分别归入上一期和当前期，时间窗口按日或小时',async t=>{
  const f=await fixture(t);
  const midnight=startOfDay(start);
  assert.equal(displayTime(midnight),'2026-12-19 00:00:00');
  f.setClock(midnight-DAY);
  await f.create();
  f.setClock(midnight-1);await f.request('/s/work');
  f.setClock(midnight);await f.request('/s/work');
  f.setClock(midnight+2*HOUR);await f.request('/s/work');
  const day=await f.get('summary?days=1');
  assert.equal(day.current.length,24);
  assert.equal(day.prior[23],1);
  assert.equal(day.current[0],1);
  assert.equal(day.current[2],1);
  assert.equal(day.total,2);
  const week=await f.get('summary');
  assert.deepEqual(week.current,[0,0,0,0,0,1,2]);
  assert.equal((await f.get('summary?days=30')).current.length,30);
});

test('示例访问与实测分开，同一条示例短链的真实访问在两个范围都可见',async t=>{
  const f=await fixture(t,{demo:true});
  const a=await f.get('summary');
  assert.ok(a.total>0);
  assert.equal(a.total,a.demoTotal);
  assert.equal((await f.get('summary?scope=live')).total,0);
  await f.request('/s/folio-1');
  const b=await f.get('summary?scope=live');
  assert.equal(b.total,1);
  assert.equal(b.demoTotal,0);
  assert.equal((await f.get('summary')).total,a.total+1);
  assert.equal((await f.get('visits?scope=live')).total,1);
  assert.doesNotMatch(await (await f.request('/api/visits.csv?scope=live')).text(),/演示/);
});

test('CSV 仅导出指定短链，含 BOM、引号转义与公式防护',async t=>{
  const f=await fixture(t);
  const first=await (await f.create('sheet',{title:'=HYPERLINK("safe")'})).json();
  await f.create('other');
  await f.request('/s/sheet');await f.request('/s/other');
  const res=await f.request('/api/visits.csv?link='+first.id);
  assert.equal(res.status,200);
  const body=Buffer.from(await res.arrayBuffer()).toString('utf8');
  assert.ok(body.startsWith('\uFEFF'));
  assert.ok(body.includes('"\'=HYPERLINK(""safe"")"'));
  assert.doesNotMatch(body,/other/);
  assert.equal(body.trim().split('\r\n').length,2);
});

test('分页结果正确；删除链接时级联删除对应日志',async t=>{
  const f=await fixture(t);
  const l=await (await f.create()).json();
  for(let i=0;i<32;i++) await f.request('/s/work');
  const logs=await f.get('visits?page=2');
  assert.equal(logs.entries.length,2);
  assert.equal(logs.total,32);
  assert.equal((await f.write('DELETE','links/'+l.id,{version:99})).status,409);
  assert.equal((await f.write('DELETE','links/'+l.id,{version:l.version})).status,200);
  assert.equal((await f.get('visits')).total,0);
});

test('重新打开数据库保留修改，不因空表重新填入示例',async t=>{
  const dir=mkdtempSync(fileURLToPath(new URL('./db-',import.meta.url)));
  const file=join(dir,'test.sqlite');
  try {
    const f=await fixture(t,{file});
    const l=await (await f.create()).json();
    await f.request('/s/work');await f.close();
    const second=await fixture(t,{file,demo:true});
    assert.equal((await second.get('summary')).total,1);
    await second.write('DELETE','links/'+l.id,{version:1});
    await second.close();
    const third=await fixture(t,{file,demo:true});
    assert.equal((await third.get('summary')).links.length,0);
    await third.close();
  } finally {
    for(const name of [file,file+'-wal',file+'-shm']) if(existsSync(name)) unlinkSync(name);
    rmdirSync(dir);
  }
});

test('图表刻度、折线和零访问占比避免 NaN 或 Infinity',()=>{
  for(const n of [0,1,4,6,9,15,19,101,250,99999,1000000]) {
    assert.ok(Number.isInteger(tickSize(n)));
    assert.ok(4*tickSize(n)>=n);
  }
  assert.equal(pct(3,4),'75%');
  assert.equal(pct(0,0),'0%');
  assert.match(curve([[0,2],[3,6]]),/^M0 2 C/);
  assert.doesNotMatch(donut([],0),/NaN|Infinity/);
});

test('渠道简报区分演示和实测，标出已暂停入口，不泄露目标网址',async t=>{
  const f=await fixture(t,{demo:true});
  await f.request('/s/folio-1');
  const first=(await f.get('summary')).links.find(l=>l.code==='folio-2');
  await f.write('PATCH','links/'+first.id,{version:first.version,active:false});
  const all=channelReport(await f.get('summary'),'folio');
  const live=channelReport(await f.get('summary?scope=live'),'folio');
  assert.match(all,/实测 1 次，演示 [1-9]/);
  assert.match(live,/实测 1 次，演示 0 次/);
  assert.match(live,/技术社区  1 次，占 100%/);
  assert.match(live,/暂停或过期的入口有 简历附件/);
  assert.doesNotMatch(live,/https?:|NaN/);
});
