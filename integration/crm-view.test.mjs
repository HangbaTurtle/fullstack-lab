import test from 'node:test'
import assert from 'node:assert/strict'
import {makeSeed} from '../flowcrm/public/seed.js'

// Check template composition independently of browser layout or a physical pointer.
test('CRM 页面、详情、搜索与数据汇总共享服务端快照',async t=>{
  const db=makeSeed()
  const nodes=new Map(), events={}
  function element(){
    return {innerHTML:'',textContent:'',open:false,addEventListener(){},showModal(){this.open=true},close(){this.open=false}}
  }
  function querySelector(s) {
    if(!nodes.has(s))nodes.set(s,element())
    return nodes.get(s)
  }
  const oldFetch=globalThis.fetch
  t.after(()=>{delete globalThis.document;globalThis.fetch=oldFetch})
  globalThis.document={querySelector,addEventListener:(e,f)=>events[e]=f,body:{classList:{remove(){}}}}
  globalThis.fetch=async path=>{
    assert.equal(path,'/api/state')
    return {ok:true,json:async()=>db}
  }
  await import('../flowcrm/public/app.js')
  const click=(act,id)=>events.click({target:{closest:()=>({dataset:{act,id}})}})
  const show=s=>querySelector(s||'#content').innerHTML
  assert.ok(show().includes('旅行路线定制小程序'))
  assert.ok(!show().includes('赛事报名系统'))
  click('view','list')
  assert.ok(show().includes('赛事报名系统'))
  events.input({target:{id:'search',value:'野渡'}})
  assert.ok(!show().includes('赛事报名系统'))
  click('detail','d0')
  assert.ok(show('#sheet').includes('确认首版要覆盖的城市'))
  click('go','focus');assert.ok(show().includes('今天到期'))
  click('go','report');assert.ok(show().includes('75%'))
  click('go','tasks');assert.ok(show().includes('确认首版要覆盖的城市'))
  click('go','customers');assert.ok(show().includes('林稚'))
  click('client','c1');assert.ok(show('#sheet').includes('品牌作品集网站'))
})
