import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from '../server.mjs';
import {channelReport} from '../public/charts.js';

const start=Date.parse('2026-12-19T00:00:00+08:00');
const url='https://example.org/work?ticket=target-secret';
const channels=['邮箱-private','社区-private','主页-private'];
const mobile={'user-agent':'iPhone Mobile agent-private',referer:'https://www.example.org/p-private/?key=ref-private'};
const robot={'user-agent':'curl/8.0 private-bot'};
const sum=xs=>xs.reduce((a,b)=>a+b,0);
async function fixture(t,{demo=false,disk=false}={}){
  let time=start+3600000;
  const dir=mkdtempSync(join(tmpdir(),'orbit-privacy-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=disk?join(dir,'test.sqlite'):':memory:';
  const server=createServer({demo,file,clock:()=>time});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const close=()=>new Promise(resolve=>server.listening?server.close(resolve):resolve());
  t.after(close);
  const base='http://127.0.0.1:'+server.address().port;
  const request=(path,init={})=>fetch(base+path,{...init,redirect:'manual'});
  const get=async path=>{
    const res=await request('/api/'+path);
    assert.equal(res.status,200);
    return res.json();
  };
  const write=(path,method,data)=>request('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const group=async prefix=>{
    const res=await write('campaigns','POST',{url,channels,prefix,title:'项目-private'});
    assert.equal(res.status,201);
    return res.json();
  };
  const hit=async(code,headers=mobile,method='GET',extra='')=>{
    const r=await request('/s/'+code+extra,{headers,method});
    assert.equal(r.status,302);
    assert.equal(r.headers.get('referrer-policy'),'no-referrer');
    assert.equal(r.headers.get('cache-control'),'no-store');
    return r;
  };
  async function inspect(query){
    const [data,log,csv]=await Promise.all([get('summary?'+query),get('visits?'+query),request('/api/visits.csv?'+query)]);
    assert.equal(csv.status,200);
    const lines=(await csv.text()).trimEnd().split('\r\n').slice(1);
    assert.equal(data.total,log.total);
    assert.equal(data.total,lines.length);
    assert.equal(data.total,sum(data.current));
    for(const key of ['sources','devices'])assert.equal(sum(data[key].map(row=>row.count)),data.total);
    const link=new URLSearchParams(query).get('link');
    const links=data.links.filter(l=>!link||String(l.id)===link);
    assert.equal(data.total,sum(links.map(l=>l.hits)));
    assert.equal(data.demoTotal,sum(links.map(l=>l.demoHits)));
    if(data.excludeBots){
      assert.ok(lines.every(line=>!line.includes('机器人')));
      assert.ok(log.entries.every(e=>e.device!=='机器人'));
      assert.ok(data.devices.every(e=>e.label!=='机器人'));
    }
    return {data,log,lines};
  }
  return {file,request,get,group,write,hit,inspect,close,at:v=>{time=v}};
}

test('3 个渠道、2 次手机和 3 次 curl，筛选同步覆盖本期、上期、趋势、分组、明细和 CSV',async t=>{
  const f=await fixture(t),links=await f.group('cv');
  f.at(start-1);
  await f.hit('cv-1',mobile);await f.hit('cv-2',robot);
  f.at(start);
  for(const i of [1,1])await f.hit('cv-'+i,mobile);
  for(const i of [1,2,2])await f.hit('cv-'+i,robot);
  const raw=await f.inspect('days=1');
  assert.deepEqual([raw.data.total,raw.data.priorTotal],[5,2]);
  const q='days=1&scope=live&excludeBots=1';
  const {data,log}=await f.inspect(q);
  assert.deepEqual([data.total,data.priorTotal,data.current[0],data.prior[23]],[2,1,2,1]);
  assert.deepEqual(data.links.map(l=>l.hits),[0,0,2]);
  assert.deepEqual(data.sources,[{label:'example.org',count:2}]);
  assert.ok(log.entries.every(row=>row.channel===channels[0]));
  assert.equal((await f.inspect(q+'&link='+links[1].id)).data.total,0);
  assert.equal((await f.inspect('days=1&excludeBots=0')).data.total,5);
});

test('同名渠道跨组隔离，短码决定入口，来源只做独立维度，零访问不丢行',async t=>{
  const f=await fixture(t);
  await f.group('cv');await f.group('other');
  await f.hit('cv-1',mobile);await f.hit('cv-2',mobile);
  await f.hit('cv-1',{'user-agent':'Android Mobile'});
  await f.hit('other-1',mobile);
  const {data}=await f.inspect('scope=live&excludeBots=1');
  assert.equal(data.total,4);
  const report=channelReport(data,'cv');
  assert.match(report,/总访问 3 次/);
  assert.match(report,/邮箱-private  2 次，占 66.7%/);
  assert.match(report,/社区-private  1 次，占 33.3%/);
  assert.match(report,/主页-private  0 次，占 0%/);
  assert.match(channelReport(data,'other'),/总访问 1 次/);
});

test('隐私信号保留跳转但不写 SQLite，普通请求只留下域名和设备，不向目标拼接参数',async t=>{
  const f=await fixture(t,{disk:true});
  await f.group('cv');
  for(const signal of [{DNT:'1'},{'Sec-GPC':'1'},{'Sec-GPC':'1',DNT:'0'}]){
    const r=await f.hit('cv-1',{...mobile,...signal},'GET','?email=inbound-private');
    assert.equal(r.headers.get('location'),url);
  }
  await f.hit('cv-1',mobile,'HEAD');
  assert.equal((await f.inspect('')).data.total,0);
  const r=await f.hit('cv-2',{...mobile,DNT:'0','x-forwarded-for':'192.0.2.17'},'GET','?email=inbound-private');
  assert.equal(r.headers.get('location'),url);
  const {data,log,lines}=await f.inspect('scope=live');
  assert.equal(data.total,1);
  assert.doesNotMatch(JSON.stringify([log,lines]),/agent-private|ref-private|p-private|inbound-private|192\.0\.2\.17|target-secret/);
  await f.close();
  const db=new DatabaseSync(f.file,{readOnly:true});
  try{
    const stored=db.prepare('SELECT * FROM visits').all();
    assert.equal(stored.length,1);
    assert.deepEqual(Object.keys(stored[0]).sort(),['at','demo','device','id','linkId','source']);
    assert.equal(stored[0].source,'example.org');
    assert.equal(stored[0].device,'手机');
  }finally{db.close()}
});

test('隐私偏好不能绕开到期、暂停和缺失检查',async t=>{
  const f=await fixture(t),links=await f.group('cv');
  assert.equal((await f.write('links/'+links[0].id,'PATCH',{version:1,active:false})).status,200);
  assert.equal((await f.write('links/'+links[1].id,'PATCH',{version:1,expiresAt:start+3600001})).status,200);
  f.at(start+3600001);
  for(const [code,status] of [['cv-1',410],['cv-2',410],['missing',404]]){
    const r=await f.request('/s/'+code,{headers:{DNT:'1'}});
    assert.equal(r.status,status);
    assert.equal(r.headers.get('location'),null);
  }
  assert.equal((await f.get('summary')).total,0);
});

test('展示简报使用创建序号，排名变化、暂停提示与零访问都不暴露自定义名称',async t=>{
  const f=await fixture(t),links=await f.group('hidden-key');
  await f.hit('hidden-key-2');await f.hit('hidden-key-1',robot);
  await f.write('links/'+links[0].id,'PATCH',{version:1,active:false});
  const data=await f.get('summary?excludeBots=1&scope=live');
  const report=channelReport(data,'hidden-key',{redact:true});
  assert.doesNotMatch(report,/private|hidden-key|example\.org|https?:|target-secret|NaN|Infinity/);
  assert.match(report,/入口 2  1 次，占 100%/);
  assert.match(report,/暂停或过期的入口有 入口 1/);
  assert.match(report,/已排除识别为机器人的请求/);
  assert.match(report,/仅实测/);
  const blank=channelReport({...data,links:data.links.map(l=>({...l,hits:0}))},'hidden-key',{redact:true});
  assert.equal(blank.match(/占 0%/g).length,3);
});

test('演示与实测筛选可叠加，逐链去除机器人且翻页和导出数量一致',async t=>{
  const f=await fixture(t,{demo:true});
  const id=(await f.get('summary')).links.find(l=>l.code==='folio-1').id;
  for(let i=0;i<31;i++)await f.hit('folio-1',mobile);
  await f.hit('folio-1',robot);
  const q='days=7&excludeBots=1&link='+id;
  const all=await f.inspect(q);
  assert.ok(all.data.demoTotal>0);
  assert.equal(all.data.total-all.data.demoTotal,31);
  const live=await f.inspect(q+'&scope=live');
  assert.equal(live.data.demoTotal,0);
  assert.equal(live.log.entries.length,30);
  const page=await f.get('visits?'+q+'&scope=live&page=2');
  assert.equal(page.entries.length,1);
  assert.equal(page.entries[0].device,'手机');
  assert.equal(live.lines.length,31);
});

test('拒绝歧义或错误过滤参数，避免明细下载意外扩大范围',async t=>{
  const f=await fixture(t);
  for(const endpoint of ['summary','visits','visits.csv']){
    for(const flag of ['yes','2','','1&excludeBots=0']){
      assert.equal((await f.request('/api/'+endpoint+'?excludeBots='+flag)).status,400);
    }
  }
});
