import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import {openStore} from '../lib/store.mjs'

// Real controller and storage with a small DOM adapter and an injectable response boundary.
async function page(t){
  const s=openStore(':memory:',()=>Date.parse('2026-11-01T00:00Z'))
  t.after(s.close)
  s.updateSchedule({...s.schedule(),overrides:{'2026-11-01':[['13:00','16:00']]}})
  const handlers={},posts=[],storage=new Map(),location={hash:'#book'}
  const main={
    innerHTML:'',addEventListener:(name,f)=>handlers[name]=f,
    toggleAttribute:(name,v)=>{main[name]=v}
  }
  const toast={},header={addEventListener(){}}
  const nodes={'#main':main,'#dialog':{},'#toast':toast,header}
  const document={querySelector:k=>nodes[k],querySelectorAll:()=>[]}
  const form={id:'book-form',fields:{name:'演示',email:'demo@example.org',note:'待确认'}}
  const submit=()=>handlers.submit({target:form,preventDefault(){}})
  const choose=start=>handlers.click({target:{closest:()=>({dataset:{a:'slot',value:String(start)}})}})
  const zone=value=>handlers.change({target:{id:'zone',value}})
  const controls={}
  async function fetch(url,options){
    if(url.startsWith('/api/availability?')){
      const params=new URL(url,'http://localhost').searchParams
      if(controls.hold)await controls.hold
      return Response.json(s.available(params.get('service'),params.get('zone')))
    }
    assert.equal(url,'/api/bookings')
    const data=JSON.parse(options.body)
    posts.push(data)
    const result=s.create(data)
    if(controls.lose){controls.lose=false;throw Error('response lost')}
    return Response.json(result,{status:result.replayed?200:201})
  }
  const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8')
  await runInNewContext(source,{
    window:{scrollTo(){},addEventListener(){}},document,location,crypto:{randomUUID},
    URLSearchParams,fetch,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    FormData:class {constructor(f){return Object.entries(f.fields)}},
    setTimeout(){},clearTimeout(){}
  })
  assert.match(main.innerHTML,/选择预约时间/)
  return {s,zone,posts,choose,controls,main,toast,submit,location,storage,form}
}

test('时区加载期间拒绝旧按钮；回拨列表标出两个偏移且保留不同的毫秒值',async t=>{
  const p=await page(t)
  let release
  p.controls.hold=new Promise(ok=>{release=ok})
  const old=p.main.innerHTML.match(/data-a="slot" data-value="(\d+)"/)[1]
  const loading=p.zone('America/New_York')
  await p.choose(old)
  assert.doesNotMatch(p.main.innerHTML,/填写预约信息/)
  release()
  await loading
  assert.equal(p.main.inert,false)
  for (const [hour,offset] of [['05','04'],['06','05']]){
    const ms=Date.parse('2026-11-01T'+hour+':30Z')
    assert.ok(p.main.innerHTML.includes('data-value="'+ms+'">01:30<small>UTC-'+offset+':00</small>'))
  }
})

test('落库后响应丢失，原表单重试找回同一链接；双击不并发，浏览器存储不含请求键',async t=>{
  const p=await page(t)
  await p.zone('America/New_York')
  await p.choose(Date.parse('2026-11-01T06:30Z'))
  p.controls.lose=true
  await Promise.all([p.submit(),p.submit()])
  assert.equal(p.posts.length,1)
  assert.equal(p.s.list().length,1)
  assert.match(p.toast.textContent,/未确认预约结果/)
  assert.equal(p.location.hash,'#book')
  await p.submit()
  assert.equal(p.posts.length,2)
  assert.ok(p.posts[0].requestId)
  assert.deepEqual(p.posts[0],p.posts[1])
  const [row]=p.s.list()
  assert.equal(p.location.hash,'#booking/'+row.token)
  assert.equal(p.s.details(row.token).history.length,1)
  assert.deepEqual(JSON.parse(p.storage.get('slotly.v1')),[row.token])
  assert.match(p.toast.textContent,/已找回原预约/)
})
