import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {blank,sample,LIMIT} from '../public/model.js';

const api='/api/resumes';
async function serve(t,filename=':memory:') {
  const app=createApp({filename});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  async function close(){
    if (!app.listening) return;
    await new Promise(resolve=>app.close(resolve));
  }
  t.after(close);
  const root='http://127.0.0.1:'+app.address().port;
  async function raw(path,options){return fetch(root+path,options);}
  async function req(path,method='GET',data) {
    const result=await raw(path,{method,...(data?{headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{})});
    return {code:result.status,body:await result.json()};
  }
  return {raw,req,close,root};
}

test('静态资源依赖完整，拒绝读取源码和数据库',async t=>{
  const {raw}=await serve(t);
  const pending=['/'],checked=new Set();
  while(pending.length){
    const path=pending.pop();
    if (checked.has(path)) continue;
    const response=await raw(path);
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal(response.headers.get('cache-control'),'no-store');
    const source=await response.text();
    if (path==='/') {
      assert.match(source,/简历工坊/);
      for(const [,asset] of source.matchAll(/(?:src|href)="(\/[^"]+)"/g)) pending.push(asset);
    }
    if (path.endsWith('.js')) {
      for(const [,asset] of source.matchAll(/from\s+['"]\.(\/[^'"]+)['"]/g)) pending.push(asset);
    }
    checked.add(path);
  }
  assert.ok(checked.has('/sync.js')&&checked.has('/review.js')&&checked.has('/icons.js'));
  for(const path of ['/server.mjs','/data/folio.sqlite','/%2e%2e%2fserver.mjs','/.gitignore'])
    assert.equal((await raw(path)).status,404);
});

test('创建、读写、恢复为副本、级联删除，原稿与副本独立',async t=>{
  const {req}=await serve(t);
  const initial=await req(api);
  assert.equal(initial.body.length,1);
  const item=await req(api,'POST',{document:blank('简历 A')});
  assert.equal(item.code,201);
  const path=api+'/'+item.body.id;
  const revised=blank('简历 B');
  revised.identity.name='一位同学';
  const saved=await req(path,'PUT',{version:1,document:revised});
  assert.equal(saved.code,200);
  assert.equal(saved.body.version,2);
  assert.deepEqual((await req(path)).body.document,revised);
  const history=await req(path+'/history');
  assert.deepEqual(history.body.map(x=>x.version),[1]);
  const old=(await req(path+'/history/1')).body;
  const copy=(await req(api,'POST',{document:old.document})).body;
  assert.notEqual(copy.id,item.body.id);
  assert.equal(copy.document.title,'简历 A');
  assert.equal((await req(path)).body.document.title,'简历 B');
  assert.equal((await req(path,'DELETE',{version:1})).code,409);
  assert.equal((await req(path,'DELETE',{version:2})).code,200);
  assert.equal((await req(path)).code,404);
  assert.equal((await req(path+'/history/1')).code,404);
  assert.equal((await req(api+'/'+copy.id)).code,200);
});

test('两次并行写同一版本，仅一个通过，失败不污染历史',async t=>{
  const {req}=await serve(t);
  const path=api+'/'+(await req(api)).body[0].id;
  const results=await Promise.all(['窗口一','窗口二'].map(title=>req(path,'PUT',{version:1,document:blank(title)})));
  assert.deepEqual(results.map(x=>x.code).sort(),[200,409]);
  assert.deepEqual((await req(path)).body,results.find(r=>r.code===200).body);
  assert.deepEqual((await req(path+'/history/1')).body.document,sample());
  assert.equal((await req(path+'/history')).body.length,1);
});

test('最多保留 12 份已被替换的版本',async t=>{
  const {req}=await serve(t);
  const path=api+'/'+(await req(api)).body[0].id;
  for(let version=1;version<=16;version++)
    assert.equal((await req(path,'PUT',{document:blank('稿件 '+(version+1)),version})).code,200);
  const history=await req(path+'/history');
  assert.deepEqual(history.body.map(x=>x.version),[16,15,14,13,12,11,10,9,8,7,6,5]);
  assert.equal((await req(path+'/history/4')).code,404);
  assert.equal((await req(path+'/history/5')).body.document.title,'稿件 5');
  assert.equal((await req(path)).body.version,17);
});

test('异常 JSON、伪造来源、超大请求与无效格式不会落库',async t=>{
  const {raw,root,req}=await serve(t);
  const headers={'Content-Type':'application/json'};
  const valid=JSON.stringify({document:blank()});
  const post=(body,extra={})=>raw(api,{method:'POST',headers:{...headers,...extra},body});
  assert.equal((await post(valid,{Origin:'http://example.org'})).status,403);
  assert.equal((await post(valid,{Origin:'null'})).status,403);
  assert.equal((await post(valid,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await post('{')).status,400);
  assert.equal((await post('a'.repeat(LIMIT+1))).status,413);
  assert.equal((await post('{"document":null}')).status,422);
  assert.equal((await req(api,'PUT',{})).code,405);
  assert.equal((await req(api)).body.length,1);
  assert.equal((await post(valid,{Origin:root})).status,201);
});

test('重启数据库后修改与删除仍有效，示例不会反复注入',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'folio-test-'));
  const filename=join(dir,'scratch.sqlite');
  try {
    const a=await serve(t,filename);
    const path=api+'/'+(await a.req(api)).body[0].id;
    await a.req(path,'PUT',{version:1,document:blank('重启后保留')});
    await a.close();
    const b=await serve(t,filename);
    assert.equal((await b.req(path)).body.document.title,'重启后保留');
    assert.equal((await b.req(path+'/history')).body.length,1);
    assert.equal((await b.req(path,'DELETE',{version:2})).code,200);
    await b.close();
    const c=await serve(t,filename);
    assert.deepEqual((await c.req(api)).body,[]);
    await c.close();
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
