import test from 'node:test'
import assert from 'node:assert/strict'
import {templates} from '../public/templates.js'
import {summarize} from '../api/analytics.mjs'

// Exercise real event handlers. This adapter does not measure browser layout.
const sample=()=>structuredClone(templates.find(t=>t.title==='交付回访 · 低分追问'))
const nodes=new Map()
const groups=new Map()
function get(selector){
  if(!nodes.has(selector))nodes.set(selector,{
    innerHTML:'',textContent:'',style:{},dataset:{},classList:{toggle(){}},
    focus(){},scrollIntoView(){},querySelector:get,querySelectorAll:s=>groups.get(s)||[]
  })
  return nodes.get(selector)
}
globalThis.document={querySelector:get,querySelectorAll:s=>groups.get(s)||[]}
globalThis.window={scrollTo(){}}
const {respond}=await import('../public/respond.js')
const {editor}=await import('../public/editor.js')
const {reports}=await import('../public/reports.js')
const root=get('#root')
function fill(t,content=sample()){
  const posted=[]
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch=async(url,request)=>{
    posted.push(JSON.parse(request.body))
    return Response.json({id:'example'})
  }
  respond({content,slug:'demo',version:2})
  return {
    input:value=>get('form').oninput({target:{name:'answer',value:String(value)}}),
    next:()=>get('form').onsubmit({preventDefault(){}}),
    back:()=>get('#back').onclick(),
    panel:()=>get('#panel').innerHTML,posted
  }
}

test('低分追问回退改为高分后，路径缩短、上一题绕过隐藏题、提交无残留',async t=>{
  const p=fill(t)
  p.input(2)
  assert.equal(get('#progress').textContent,'1 / 3')
  await p.next()
  assert.match(p.panel(),/哪一点最需要改进/)
  p.input('应在改分时清除')
  await p.next()
  p.back();p.back()
  p.input(3)
  assert.equal(get('#progress').textContent,'1 / 2')
  await p.next()
  assert.match(p.panel(),/2 \/ 2/)
  p.back()
  assert.match(p.panel(),/本次交付满意吗/)
  p.input(1)
  await p.next()
  assert.doesNotMatch(p.panel(),/应在改分时清除/)
  p.back();p.input(5);await p.next()
  await p.next()
  assert.match(get('.error').textContent,/请回答第 2 题/)
  p.input(0);await p.next()
  assert.deepEqual(p.posted.map(r=>r.answers),[{q1:5,q3:0}])
  assert.equal(p.posted[0].version,2)
})

test('跳过选填的前置评分时清除旧追问，保留后续无关答案',async t=>{
  const c=sample()
  c.questions[0].required=false
  const p=fill(t,c)
  p.input(1);await p.next();p.input('旧回答');await p.next()
  p.input(9);p.back();p.back()
  get('#skip').onclick()
  assert.match(p.panel(),/2 \/ 2/)
  await p.next()
  assert.deepEqual(p.posted[0].answers,{q3:9})
})

test('末尾是必填条件题时，评分即时切换下一题和提交按钮，不允许漏答',async t=>{
  const c=sample()
  c.questions.pop()
  c.questions[1].required=true
  const p=fill(t,c)
  p.input(5)
  assert.equal(get('#next').textContent,'提交答卷')
  p.input(2)
  assert.equal(get('#next').textContent,'下一题')
  await p.next();await p.next()
  assert.equal(p.posted.length,0)
  assert.match(get('.error').textContent,/请回答/)
  p.input('速度');await p.next()
  assert.deepEqual(p.posted[0].answers,{q1:2,q2:'速度'})
})

test('编辑器禁止移动到来源前、删除或改型被引用题，解除条件后才允许移动',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const buttons=[0,1,2].map(current=>({dataset:{current}}))
  groups.set('[data-current]',buttons)
  const survey={id:'demo',status:'draft',content:sample()}
  const state=editor(survey,()=>true)
  const click=dataset=>get('.paper').onclick({target:{closest:()=>({dataset})}})
  buttons[0].onclick()
  click({type:'text'})
  assert.match(get('#notice').textContent,/解除/)
  click({act:'delete'})
  assert.equal(state.isDirty(),false)
  buttons[1].onclick()
  assert.match(root.innerHTML,/branch-limit/)
  click({act:'up'})
  assert.match(get('#notice').textContent,/排在/)
  assert.equal(state.isDirty(),false)
  const choose=(id,value)=>get('.paper').onchange({target:{id,value}})
  choose('branch-limit','4')
  assert.equal(state.isDirty(),true)
  choose('branch-source','')
  assert.doesNotMatch(root.innerHTML,/branch-limit/)
  click({act:'up'})
  assert.match(root.innerHTML,/class="lighticon">1<\/span><h2>编辑问题/)
})

test('报表显示可答分母，明细将未展示与展示后未答分开',async t=>{
  const content=sample()
  const rows=[{q1:1,q2:'偏慢',q3:8},{q1:2,q3:0},{q1:5,q3:9}].map(answers=>({answers,createdAt:0}))
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  globalThis.fetch=async()=>Response.json({version:1,content,rows,stats:summarize(content,rows),pageSize:10,page:1,publishedAt:0})
  const control={dataset:{tab:'details'}}
  groups.set('[data-tab]',[control])
  await reports({id:'s',active:1,versions:[{version:1,count:3}],status:'open',count:3},()=>true)
  assert.match(root.innerHTML,/1 \/ 2 人作答（50%）/)
  assert.match(root.innerHTML,/87.5%/)
  control.onclick()
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(root.innerHTML,/<td>未展示<\/td>/)
  assert.match(root.innerHTML,/<td>未作答<\/td>/)
})
