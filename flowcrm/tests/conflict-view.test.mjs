import test from 'node:test'
import assert from 'node:assert/strict'
import {makeSeed} from '../public/seed.js'

// Run the actual change listener. Replacing the sheet destroys its old alert and textarea.
let instance=0
async function open(t,status,offline=false){
  const db=makeSeed(), current=structuredClone(db)
  if(status===404){
    current.deals=current.deals.filter(d=>d.id!=='d0')
    current.tasks=current.tasks.filter(x=>x.dealId!=='d0')
  }else{
    Object.assign(current.deals.find(d=>d.id==='d0'),{version:2,stage:'won'})
  }
  const calls=[],listeners={},nodes=new Map()
  const node=key=>{
    if(!nodes.has(key))nodes.set(key,{
      open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false},
      querySelector(s){return s==='[role=alert]'?this.alert:this.note},
      get innerHTML(){return this.html},
      set innerHTML(value){
        if(this.alert)this.alert.isConnected=false
        this.html=value; this.alert={isConnected:true,textContent:''}; this.note={value:''}
      }
    })
    return nodes.get(key)
  }
  const before={fetch:globalThis.fetch,document:globalThis.document}
  t.after(()=>{globalThis.fetch=before.fetch;if(before.document)globalThis.document=before.document;else delete globalThis.document})
  t.mock.timers.enable({apis:['setTimeout']})
  globalThis.document={querySelector:node,addEventListener:(k,f)=>listeners[k]=f,body:{classList:{remove(){}}}}
  globalThis.fetch=async(path,{method,body})=>{
    calls.push([method,path,body&&JSON.parse(body)])
    if(method==='PATCH')return Response.json({error:status===404?'记录已删除':'记录已被修改'},{status})
    if(offline&&calls.length>1)throw new Error('连接中断')
    return Response.json(calls.length===1?db:current)
  }
  await import('../public/app.js?case='+status+'-'+(++instance))
  const click=(act,id)=>listeners.click({target:{closest:()=>({dataset:{act,id}})}})
  click('go','focus');click('detail','d0')
  const sheet=node('#sheet')
  sheet.note.value='待确认的草稿'
  const change=()=>listeners.change({target:{id:'stage',value:'proposal'}})
  return {change,calls,sheet,content:node('#content'),toast:node('#toast')}
}

test('409 刷新后在新详情内显示提示，保留跟进草稿，已成交商机退出优先队列',async t=>{
  const {change,calls,sheet,content}=await open(t,409)
  await change()
  assert.deepEqual(calls.map(c=>c[0]),['GET','PATCH','GET'])
  assert.equal(calls[1][2].version,1)
  assert.doesNotMatch(content.innerHTML,/旅行路线定制小程序/)
  assert.match(sheet.innerHTML,/class="won"/)
  assert.equal(sheet.note.value,'待确认的草稿')
  assert.match(sheet.alert.textContent,/记录已被修改.*已刷新/)
})

test('409 后刷新断网时保留草稿并提示旧快照，不自动重放写入，解除忙状态',async t=>{
  const {change,calls,sheet,content}=await open(t,409,true)
  await change()
  assert.match(sheet.alert.textContent,/记录已被修改.*刷新失败/)
  assert.match(content.innerHTML,/旅行路线定制小程序/)
  assert.equal(sheet.note.value,'待确认的草稿')
  assert.equal(calls.length,3)
  await change()
  assert.deepEqual(calls.map(c=>c[0]),['GET','PATCH','GET','PATCH','GET'])
})

test('404 刷新后清理失效跟进项，关闭已删除详情并向用户提示',async t=>{
  const {change,calls,sheet,content,toast}=await open(t,404)
  sheet.note.value=''
  await change()
  assert.deepEqual(calls.map(c=>c[0]),['GET','PATCH','GET'])
  assert.doesNotMatch(content.innerHTML,/旅行路线定制小程序/)
  assert.equal(sheet.open,false)
  assert.match(toast.textContent,/记录已删除.*已刷新/)
})

test('已删除商机仍有未交草稿时允许复制，移除失效写入口',async t=>{
  const {change,sheet,content}=await open(t,404)
  await change()
  assert.doesNotMatch(content.innerHTML,/旅行路线定制小程序/)
  assert.equal(sheet.open,true)
  assert.match(sheet.innerHTML,/复制/)
  assert.equal(sheet.note.value,'待确认的草稿')
  assert.doesNotMatch(sheet.innerHTML,/id="stage"|id="note"/)
})
