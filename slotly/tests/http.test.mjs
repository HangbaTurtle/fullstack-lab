import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openStore} from '../lib/store.mjs';
import {makeServer} from '../server.mjs';
import {race} from '../tools/race.mjs';

async function fixture(t) {
  const store = openStore(':memory:',()=>Date.parse('2026-03-02T00:00:00Z'));
  const server = makeServer(store);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async ()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    store.close();
  });
  const origin = 'http://127.0.0.1:'+server.address().port;
  return (path,method='GET',body,headers={})=>fetch(origin+path,{
    method,headers:{'Content-Type':'application/json',origin,...headers},
    body:body===undefined?undefined:JSON.stringify(body)
  });
}

test('静态资源可用，拒绝跨源访问和越界路径',async t=>{
  const request=await fixture(t);
  for (const file of ['/','/app.js','/style.css','/shore.svg','/lin.svg','/mark.svg']) {
    const res = await request(file);
    assert.equal(res.status,200);
    assert.ok((await res.text()).length>100);
  }
  assert.equal((await request('/data/slotly.sqlite')).status,404);
  assert.equal((await request('/api/admin/bookings','GET',undefined,{origin:'https://example.org'})).status,403);
  assert.equal((await request('/api/bookings','POST',{},{'Content-Type':'text/plain'})).status,415);
  assert.equal((await request('/api/bookings','POST',{note:'a'.repeat(70000)})).status,413);
  assert.equal((await request('/api/bookings','POST',null)).status,400);
});

test('HTTP 层并发创建、查看、改期、取消与导出',async t=>{
  const request = await fixture(t);
  const available = await (await request('/api/availability?service=design&zone=UTC')).json();
  const payload = {service:'design',start:available.slots[0].start,zone:'UTC',name:'演示',email:'example@example.com'};
  const responses = await Promise.all(Array.from({length:12},()=>request('/api/bookings','POST',payload)));
  assert.equal(responses.filter(res=>res.status===409).length,11);
  const successes = responses.filter(res=>res.status===201);
  assert.equal(successes.length,1);
  const booking = await successes[0].json();
  const path = '/api/bookings/'+booking.token;
  assert.equal((await (await request('/api/admin/bookings')).json()).bookings.length,1);
  assert.equal((await (await request(path)).json()).email, payload.email);
  const ics=await request(path+'.ics');
  assert.equal(ics.status,200);
  assert.match(ics.headers.get('Content-Type'),/text\/calendar/);
  assert.match(await ics.text(),/BEGIN:VEVENT/);
  const move={action:'move',version:1,start:available.slots[3].start,zone:'Asia/Tokyo'};
  assert.equal((await request(path,'PATCH',move)).status,200);
  assert.equal((await request(path,'PATCH',move)).status,409);
  assert.equal((await request(path,'PATCH',{action:'cancel',version:2})).status,200);
  assert.equal((await request(path+'.ics')).status,409);
  assert.equal((await (await request(path)).json()).history.length,3);
});

test('同一排期的两个编辑者只有一人成功',async t=>{
  const request = await fixture(t);
  const schedule=await (await request('/api/admin/schedule')).json();
  const statuses=await Promise.all([30,60].map(async gap=>(await request('/api/admin/schedule','PUT',{...schedule,gap})).status));
  assert.deepEqual(statuses.sort(),[200,409]);
});

test('独立线程同时写入同一个 SQLite 文件，只有一个成功',async ()=>{
  assert.deepEqual(await race(8),{requests:8,created:1,conflicts:7,rows:1});
});

test('独立线程争用不同时间，同一天不能突破 60 分钟接待预算',async ()=>{
  assert.deepEqual(await race(8,true),{requests:8,created:2,conflicts:6,rows:2});
});
