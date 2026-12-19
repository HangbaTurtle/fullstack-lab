import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../server.mjs'
import {prioritize} from '../public/logic.js'

const today='2026-12-19'
const deal={id:'d',title:'报价',stage:'proposal',dueDate:today,amount:5}
const task={dealId:'d',id:'a',title:'确认范围',dueDate:today,done:false,createdAt:'2026-12-10T00:00:00Z'}
const next=(d,t)=>prioritize([d],t,today)[0]

test('同日优先具体任务，多任务先建先做，同一时刻按 ID，输入顺序不改变建议',()=>{
  const later={...task,id:'0',createdAt:'2026-12-11T00:00:00Z'}
  const same={...task,id:'b'}
  for(const tasks of [[later,same,task],[same,task,later],[task,later,same]]){
    const row=next(deal,tasks)
    assert.equal(row.task.id,'a')
    assert.equal(row.reason,'今天到期')
    assert.equal(row.next,'确认范围')
  }
})

test('商机到期更早时采用阶段建议，完成和无日期任务不能挤掉更早日期',()=>{
  for (const [stage,text] of Object.entries({lead:'联系客户，确认需求范围',qualified:'对齐预算和交付时间',proposal:'确认报价反馈'})){
    const row=next({...deal,stage},[{...task,dueDate:'2026-12-20'},{...task,dueDate:'2026-12-15',done:true},{...task,dueDate:''}])
    assert.deepEqual([row.task,row.next,row.rank],[null,text,0])
  }
})

test('未排期任务保留标题，补计划排在今天之后、未来之前，平价按商机 ID',()=>{
  const deals=['z','b','a','f'].map(id=>({...deal,id,dueDate:({z:today,f:'2026-12-20'})[id]||''}))
  const rows=prioritize(deals,[{...task,dealId:'a',dueDate:''}],today)
  assert.deepEqual(rows.map(r=>r.deal.id),['z','a','b','f'])
  assert.deepEqual([rows[1].reason,rows[1].next,rows[2].task],['缺少计划',task.title,null])
  assert.deepEqual(prioritize([],[],today),[])
})

test('跨年和闰日按日历算逾期，成交与失单退出，重新打开恢复原任务',()=>{
  for(const [date,now,n] of [['2026-12-31','2027-01-01',1],['2028-02-28','2028-03-01',2]]){
    const pending={...task,dueDate:date}
    const open={...deal,dueDate:''}
    for(const stage of ['won','lost']) assert.deepEqual(prioritize([{...open,stage}],[pending],now),[])
    const [row]=prioritize([open],[pending],now)
    assert.deepEqual([row.day,row.reason,row.next],[-n,'逾期 '+n+' 天',task.title])
    assert.equal(pending.done,false)
  }
})

// Use the real HTTP handler and a per-test in-memory database.
async function fixture(t){
  const server=createApp({filename:':memory:'})
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const api=async(method='GET',path='state',body,status=200)=>{
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    const result=await res.json()
    assert.equal(res.status,status,result.error)
    return result
  }
  const state=await api('POST','deals',{title:'演示报价',newCompanyName:'虚构客户甲',stage:'proposal',dueDate:today},201)
  const id=state.deals.find(d=>d.title==='演示报价').id
  const db=await api('POST','tasks',{dealId:id,title:'核对交付日',dueDate:'2026-12-18'},201)
  const suggestion=s=>prioritize(s.deals,s.tasks,today).find(r=>r.deal.id===id)
  return {db,id,api,suggestion,tid:suggestion(db).task.id}
}

test('任务完成后旧窗口不能删除或重开，失败不写动态，重新读取后建议退回商机',async t=>{
  const {db,api,suggestion,tid}=await fixture(t)
  assert.equal(suggestion(db).reason,'逾期 1 天')
  const path='tasks/'+tid
  const saved=await api('PATCH',path,{version:1,done:true})
  await api('DELETE',path,{version:1},409)
  await api('PATCH',path,{version:1,done:false},409)
  const latest=await api()
  assert.deepEqual(latest,saved)
  assert.equal(latest.events.length,db.events.length+1)
  assert.equal(suggestion(latest).next,'确认报价反馈')
  const reopened=await api('PATCH',path,{version:2,done:false})
  assert.equal(suggestion(reopened).task.id,tid)
})

test('成交后拒绝旧版删除和改价，重新打开后恢复待办，删除后迟到请求返回 404',async t=>{
  const {id,tid,api,suggestion}=await fixture(t)
  const path='deals/'+id
  const won=await api('PATCH',path,{version:1,stage:'won'})
  await api('DELETE',path,{version:1},409)
  await api('PATCH',path,{version:1,amount:100},409)
  assert.deepEqual(await api(),won)
  assert.equal(suggestion(won),undefined)
  assert.equal(won.tasks.find(x=>x.id===tid).done,false)
  const open=await api('PATCH',path,{version:2,stage:'qualified'})
  assert.equal(suggestion(open).next,'核对交付日')
  const removed=await api('DELETE',path,{version:3})
  await api('PATCH',path,{version:3,stage:'lead'},404)
  await api('PATCH','tasks/'+tid,{version:1,done:true},404)
  assert.deepEqual(await api(),removed)
  assert.equal(suggestion(removed),undefined)
})
