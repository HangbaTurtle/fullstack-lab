import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { makeServer } from '../slotly/server.mjs'
import { openStore } from '../slotly/lib/store.mjs'
import { createApp } from '../flowcrm/server.mjs'
import { readAppointments } from '../flowcrm/api/slotly.mjs'

async function run(t, server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const port=server.address().port
  const call=async (url,body,method=body?'POST':'GET',expected=200)=>{
    const r=await fetch('http://127.0.0.1:'+port+'/api/'+url,{
      method,headers:{'content-type':'application/json'},body:JSON.stringify(body)
    })
    const data=await r.json()
    assert.equal(r.status,expected,data.error||url)
    return data
  }
  return {port,call}
}
async function setup(t) {
  const store = openStore()
  const server = makeServer(store)
  server.once('close', store.close)
  const {port,call:slot} = await run(t,server)
  const {call:crm} = await run(t,createApp({filename:':memory:',appointments:()=>readAppointments(port)}))
  const {slots} = await slot('availability?service=design&zone=Asia/Shanghai')
  const book = (i=0)=>slot('bookings',{service:'design',start:slots[i].start,zone:'Asia/Shanghai',name:'顾微',email:'gu@example.com',note:'私密沟通纪要'},'POST',201)
  return {slot,crm,slots,book}
}
test('预约到商机：八次并行重试只产生一次业务写入，访客凭证和备注不进入 CRM',async t=>{
  const {crm,book}=await setup(t)
  const before=await crm('state'), b=await book()
  const pending=await crm('appointments')
  assert.equal(pending.length,1)
  assert.ok(!JSON.stringify(pending).includes(b.token))
  const data=await Promise.all(Array.from({length:8},()=>crm('appointments',{id:b.id})))
  assert.equal(new Set(data.map(x=>x.dealId)).size,1)
  const after=await crm('state')
  for(const key of ['companies','deals','tasks'])assert.equal(after[key].length,before[key].length+1)
  assert.equal(after.tasks[0].dealId,data[0].dealId)
  assert.equal(after.deals[0].source,'Slotly 预约')
  assert.equal(after.companies[0].email,'gu@example.com')
  assert.ok(!JSON.stringify(after).includes(b.token))
  assert.ok(!JSON.stringify(after).includes('私密沟通纪要'))
  assert.equal((await crm('appointments'))[0].state,'已同步')
})
test('改期只更新关联任务；取消会谈不会撤销成交或覆盖人工设置的日期',async t=>{
  const {crm,slot,slots,book}=await setup(t)
  const b=await book()
  const {dealId}=await crm('appointments',{id:b.id})
  await crm('deals/'+dealId,{stage:'won',version:1,dueDate:'2033-12-18'},'PATCH')
  const path='bookings/'+b.token
  const later=slots.find(s=>s.date!==slots[0].date)
  await slot(path,{action:'move',version:1,start:later.start,zone:'Asia/Shanghai'},'PATCH')
  assert.equal((await crm('appointments'))[0].state,'更新')
  const {state}=await crm('appointments',{id:b.id})
  assert.equal(state.tasks[0].dueDate,later.date)
  assert.equal(state.deals[0].dueDate,'2033-12-18')
  await slot(path,{action:'cancel',version:2},'PATCH')
  const cancelled=await crm('appointments',{id:b.id})
  assert.ok(cancelled.state.tasks.every(x=>x.dealId!==dealId))
  assert.equal(cancelled.state.deals[0].stage,'won')
  assert.deepEqual(cancelled,await crm('appointments',{id:b.id}))
})
test('未导入就取消的记录不建单，未知预约不能伪造',async t=>{
  const {crm,slot,book}=await setup(t)
  const before=await crm('state'),b=await book()
  await slot('bookings/'+b.token,{action:'cancel',version:1},'PATCH')
  await crm('appointments',{id:b.id},'POST',409)
  await crm('appointments',{id:'xyz'},'POST',404)
  assert.deepEqual(before,await crm('state'))
})
test('同一邮箱的不同预约共用客户，但每个预约独立建单',async t=>{
  const {crm,book,slots}=await setup(t)
  const a=await book(), b=await book(slots.findIndex(x=>x.date!==slots[0].date))
  const x=await crm('appointments',{id:a.id})
  const y=await crm('appointments',{id:b.id})
  assert.notEqual(x.dealId,y.dealId)
  assert.equal(x.state.deals[0].companyId,y.state.deals[0].companyId)
})
