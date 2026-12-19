import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Worker} from 'node:worker_threads'
import {DatabaseSync} from 'node:sqlite'
import {openStore} from '../lib/store.mjs'
import {makeServer} from '../server.mjs'
import {MIN} from '../lib/calendar.mjs'
import {asIcs} from '../lib/ical.mjs'

const now=Date.parse('2026-03-02T00:00:00Z')
const start=now+60*MIN
const guest={name:'演示',email:'demo@example.org',note:'咨询',service:'design',start,zone:'America/New_York'}
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'slotly-idem-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return join(dir,'test.sqlite')
}
function memory(t,instant=now){
  const s=openStore(':memory:',()=>instant)
  t.after(s.close)
  return s
}

test('纽约回拨的两个 01:30 可独立预约，按北京时间累计预算，ICS 保留不同瞬间',t=>{
  const s=memory(t,Date.parse('2026-11-01T00:00Z'))
  s.updateSchedule({...s.schedule(),daily:60,overrides:{'2026-11-01':[['13:00','16:00']]}})
  const times=zone=>s.available('design',zone).slots.filter(x=>x.date==='2026-11-01')
  const fold=times(guest.zone).filter(x=>x.time==='01:30')
  assert.deepEqual(fold.map(x=>x.start),['05:30','06:30'].map(h=>Date.parse('2026-11-01T'+h+'Z')))
  assert.deepEqual(times('Asia/Shanghai').filter(x=>fold.some(y=>y.start===x.start)).map(x=>x.time),['13:30','14:30'])
  const items=fold.map(x=>s.create({...guest,start:x.start,requestId:randomUUID()}))
  assert.notEqual(items[0].id,items[1].id)
  assert.match(asIcs(items[0]),/DTSTART:20261101T053000Z/)
  assert.match(asIcs(items[1]),/DTSTART:20261101T063000Z/)
  assert.equal(times('Asia/Shanghai').length,0)
  s.change(items[0].token,{action:'cancel',version:1})
  assert.deepEqual(times(guest.zone).filter(x=>x.time==='01:30'),[fold[0]])
})

test('纽约春季跳过 02 点；加德满都的 45 分钟偏移不改变可约时刻',t=>{
  const s=memory(t,Date.parse('2026-03-08T00:00Z'))
  s.updateSchedule({...s.schedule(),overrides:{'2026-03-08':[['14:00','16:00']]}})
  const slots=zone=>s.available('design',zone).slots.slice(0,4)
  const ny=slots(guest.zone),np=slots('Asia/Kathmandu')
  assert.deepEqual(ny.map(x=>x.time),['01:00','01:30','03:00','03:30'])
  assert.deepEqual(np.map(x=>x.time),['11:45','12:15','12:45','13:15'])
  assert.deepEqual(ny.map(x=>x.start),np.map(x=>x.start))
  s.create({...guest,start:ny[1].start})
  assert.throws(()=>s.create({...guest,start:np[1].start,zone:'Asia/Kathmandu'}),{status:409})
})

test('12 路 HTTP 同键提交仅创建一次，返回相同管理链接，不向列表暴露请求键',async t=>{
  const s=memory(t)
  const server=makeServer(s)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin='http://127.0.0.1:'+server.address().port
  const send=data=>fetch(origin+'/api/bookings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const data={...guest,requestId:randomUUID()}
  const responses=await Promise.all(Array.from({length:12},()=>send(data)))
  assert.deepEqual(responses.map(r=>r.status).sort(),[...Array(11).fill(200),201])
  const items=await Promise.all(responses.map(r=>r.json()))
  assert.equal(new Set(items.map(b=>b.token)).size,1)
  assert.equal(new Set(items.map(b=>b.id)).size,1)
  assert.ok(items.every(x=>x.history.length===1))
  assert.equal(items.filter(x=>x.replayed).length,11)
  const listing=await (await fetch(origin+'/api/admin/bookings')).json()
  assert.equal(listing.bookings.length,1)
  assert.ok(!JSON.stringify([listing,items]).includes(data.requestId))
  for(const variant of [{...data,start:start+60*MIN},{...data,requestId:randomUUID()},{...guest}]){
    const res=await send(variant)
    assert.equal(res.status,409)
    assert.ok(!(await res.text()).includes(items[0].token))
  }
})

test('重启、改期、取消后重试都读取当前状态，不复活旧预约或重复记账',t=>{
  const file=temp(t),data={...guest,requestId:randomUUID()}
  const first=openStore(file,()=>now)
  let row
  try {row=first.create(data)} finally {first.close()}
  const s=openStore(file,()=>now)
  t.after(s.close)
  assert.equal(s.create({...data,name:' 演示 '}).token,row.token)
  const moved=s.change(row.token,{action:'move',version:1,start:start+60*MIN,zone:'Asia/Tokyo'})
  assert.deepEqual(s.create(data),{...moved,replayed:true})
  const cancelled=s.change(row.token,{action:'cancel',version:2})
  assert.deepEqual(s.create(data),{...cancelled,replayed:true})
  assert.equal(s.list().length,1)
  const fresh=s.create({...data,requestId:randomUUID()})
  assert.notEqual(fresh.id,row.id)
  assert.equal(s.details(row.token).history.length,3)
})

test('同键异内容拒绝；非法键及失败写入不占用重试键',t=>{
  const s=memory(t)
  for(const requestId of [null,'',42,'short',{},'a'.repeat(200)]){
    assert.throws(()=>s.create({...guest,requestId}),{status:400})
  }
  const data={...guest,requestId:randomUUID()}
  assert.throws(()=>s.create({...data,start:start+1}),{status:409})
  const row=s.create(data)
  for(const change of [{note:'变化'},{email:'x@example.org'},{name:'其他人'},{zone:'UTC'},{start:start+90*MIN},{service:'studio'}]){
    assert.throws(()=>s.create({...data,...change}),{status:409})
  }
  assert.deepEqual(s.details(row.token),row)
  assert.equal(s.list().length,1)
})

test('八个 SQLite 独立连接同时重试同一请求，只有一份预约和一条历史',async t=>{
  const file=temp(t),s=openStore(file,()=>now),gate=new Int32Array(new SharedArrayBuffer(4))
  const data={...guest,requestId:randomUUID()}
  const workers=[]
  try{
    const results=await Promise.all(Array.from({length:8},()=>new Promise((resolve,reject)=>{
      const worker=new Worker(`
        const {workerData:d,parentPort:p}=require('node:worker_threads')
        import(d.module).then(({openStore})=>{
          const s=openStore(d.file,()=>d.now)
          const gate=new Int32Array(d.buffer)
          try {
            if(Atomics.add(gate,0,1)===7) Atomics.notify(gate,0)
            while(Atomics.load(gate,0)<8){
              const count=Atomics.load(gate,0)
              if(count<8 && Atomics.wait(gate,0,count,10000)==='timed-out')throw Error('gate timeout')
            }
            const row=s.create(d.data)
            p.postMessage({id:row.id,replayed:!!row.replayed})
          } finally {s.close()}
        })
      `,{eval:true,workerData:{file,now,data,buffer:gate.buffer,module:new URL('../lib/store.mjs',import.meta.url).href}})
      workers.push(worker)
      worker.once('message',resolve)
      worker.once('error',reject)
      worker.once('exit',code=>reject(new Error('worker exited before reporting: '+code)))
    })))
    assert.equal(new Set(results.map(x=>x.id)).size,1)
    assert.equal(results.filter(x=>x.replayed).length,7)
    assert.equal(s.list().length,1)
    assert.equal(s.details(s.list()[0].token).history.length,1)
    const db=new DatabaseSync(file,{readOnly:true})
    try {
      const stored=db.prepare('SELECT * FROM booking_requests').all()
      assert.equal(stored.length,1)
      assert.ok(!JSON.stringify(stored).includes(data.requestId))
    } finally {db.close()}
  }finally{await Promise.all(workers.map(w=>w.terminate()));s.close()}
})

test('模拟旧库升级和请求映射写入失败，原预约保留，失败事务不留下占位或历史',t=>{
  const file=temp(t)
  const first=openStore(file,()=>now)
  let existing
  try{existing=first.create(guest)}finally{first.close()}
  // Only this synthetic database is changed. Reproduce the old schema without the new table.
  const old=new DatabaseSync(file)
  try{old.exec('DROP TABLE booking_requests')}finally{old.close()}
  const s=openStore(file,()=>now)
  t.after(s.close)
  assert.deepEqual(s.details(existing.token),existing)
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  db.exec("CREATE TRIGGER fail_mapping BEFORE INSERT ON booking_requests BEGIN SELECT RAISE(ABORT,'test_rollback'); END")
  const data={...guest,start:start+90*MIN,requestId:randomUUID()}
  assert.throws(()=>s.create(data),/test_rollback/)
  assert.equal(s.list().length,1)
  assert.equal(db.prepare('SELECT count(*) n FROM history').get().n,1)
  db.exec('DROP TRIGGER fail_mapping')
  const made=s.create(data)
  assert.equal(s.create(data).id,made.id)
  assert.equal(s.list().length,2)
})
