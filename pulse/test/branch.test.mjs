import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {templates,question} from '../public/templates.js'
import {validateForm,validateAnswers,visibleIds} from '../public/schema.js'
import {summarize,compare,toCsv} from '../api/analytics.mjs'
import {createStore} from '../api/store.mjs'
import {createApp} from '../server.mjs'

const sample=()=>structuredClone(templates.find(t=>t.title==='交付回访 · 低分追问'))
const body=(answers,version=1)=>({answers,version,token:randomUUID()})
const batch=[{q1:1,q2:'加载慢',q3:0},{q1:2,q3:8},{q1:3,q3:10}]
const rows=answers=>answers.map((a,i)=>({answers:a,id:'r'+i,createdAt:1}))
const edition=(content,answers=batch)=>({content,stats:summarize(content,rows(answers))})

test('草稿和发布都拒绝自引用、后向引用、非评分来源和非法阈值',()=>{
  for(const rule of [null,{}, {source:'q1',below:'3'},{source:'q1',below:1},{source:'q1',below:6},
    {source:'q1',below:2.5},{source:'q2',below:3},{source:'q3',below:3},{source:'q0',below:3},
    {source:'q1',below:3,unexpected:true}]){
    const c=sample()
    c.questions[1].showIf=rule
    for(const strict of [false,true])assert.throws(()=>validateForm(c,strict),/显示条件/)
  }
  const c=sample()
  c.questions[0].type='nps'
  assert.throws(()=>validateForm(c),/显示条件/)
  const reversed=sample()
  reversed.questions.reverse()
  assert.throws(()=>validateForm(reversed),/显示条件/)
})

test('低分才必填，等于阈值或跳过前题时隐藏，拒收多余字段包括空值',()=>{
  const c=sample()
  c.questions[0].required=false
  c.questions[1].required=true
  assert.throws(()=>validateAnswers(c,{q1:2,q3:0}),/请回答第 2 题/)
  for(const a of [{q1:3,q3:0},{q1:5,q3:0},{q3:0}]){
    assert.deepEqual(validateAnswers(c,a),a)
    for(const q2 of ['遗留文本','',null]) assert.throws(()=>validateAnswers(c,{...a,q2}),/未展示/)
  }
  assert.deepEqual(validateAnswers(c,batch[0]),batch[0])
})

test('嵌套条件逐级生效，隐藏的中间评分无法触发下游追问，前置题改写暂停所有相关差值',()=>{
  const c=sample()
  c.questions.splice(1,0,{...question('q4','rating','响应速度'),showIf:{source:'q1',below:3}})
  c.questions[2].showIf.source='q4'
  assert.deepEqual([...visibleIds(c.questions,{q1:5,q4:1})],['q1','q3'])
  assert.deepEqual([...visibleIds(c.questions,{q1:1,q4:1})],['q1','q4','q2','q3'])
  const other=structuredClone(c)
  other.questions[0].prompt='交付速度满意吗？'
  const diff=compare(edition(c,[]),edition(other,[]))
  assert.deepEqual(diff.map(d=>d.fields),[['prompt'],['source'],['source'],undefined])
})

test('三份答卷中两人可答、一人作答，隐藏不稀释比例，未展示与未答分别导出',()=>{
  const c=sample(),stats=edition(c).stats,m=stats.metrics[1]
  assert.deepEqual([stats.answered,stats.opportunities,stats.answerRate],[7,8,87.5])
  assert.deepEqual([m.n,m.eligible,m.skipped,m.hidden,m.rate],[1,2,1,1,50])
  assert.equal(stats.metrics[2].nps,0)
  const csv=toCsv({content:c,version:1},rows(batch))
  assert.deepEqual(csv.trim().split('\r\n').map(r=>r.split(',').at(-1)),['"第 2 题显示状态"','"已作答"','"未作答"','"未展示"'])
  const stale=rows([{q1:5,q2:'应排除',q3:0}])
  assert.ok(!toCsv({content:c,version:1},stale).includes('应排除'))
  assert.equal(summarize(c,stale).metrics[1].n,0)
})

test('同口径文本按可答人数比较，无人触发时作答率和差值均为空',()=>{
  const a=edition(sample()),b=edition(sample(),[batch[0],batch[2]])
  assert.deepEqual(compare(a,b)[1].details[0],{label:'作答率',old:50,current:100,delta:50,unit:'%'})
  const none=edition(sample(),[batch[2]])
  assert.equal(none.stats.metrics[1].rate,null)
  assert.equal(compare(a,none)[1].details[0].delta,null)
  assert.equal(edition(sample(),[]).stats.answerRate,null)
  assert.equal(edition(sample(),[batch[1]]).stats.metrics[1].rate,0)
})

test('从无分支版本升级、再改阈值、重启后历史口径与 CSV 保持原样',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pulse-history-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const options={dbPath:join(dir,'history.sqlite'),seed:false}
  let db=createStore(options)
  t.after(()=>db.shutdown())
  const plain=sample()
  delete plain.questions[1].showIf
  const {id,rev,slug}=db.create(plain)
  let s=db.publish(id,{rev})
  db.submit(slug,body({q1:5,q2:'原版可回答',q3:0}))
  const csv1=db.csv(id,1).data
  assert.doesNotMatch(csv1,/显示状态/)
  s=db.publish(id,{rev:s.rev,content:sample()})
  for(const a of batch)db.submit(slug,body(a,2))
  const csv2=db.csv(id,2).data
  const c=sample()
  c.questions[1].showIf.below=4
  s=db.publish(id,{rev:s.rev,content:c})
  assert.equal(s.active,3)
  db.submit(slug,body(batch[2],3))
  db.shutdown()
  db=createStore(options)
  assert.equal(db.csv(id,1).data,csv1)
  assert.equal(db.csv(id,2).data,csv2)
  assert.deepEqual([1,2,3].map(version=>db.results(id,{version}).stats.metrics[1].eligible),[1,2,1])
  for(const version of [2,3]){
    const q=db.results(id,{version,baseline:version-1}).comparison.questions[1]
    assert.equal(q.state,'changed')
    assert.deepEqual(q.fields,['showIf'])
    assert.ok(!('details' in q))
  }
})

test('HTTP 从已发快照推导可见题，拒收隐藏答案，发布后允许旧令牌原样重试',async t=>{
  const app=createApp({dbPath:':memory:',seed:false})
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>new Promise(resolve=>app.close(resolve)))
  const origin='http://127.0.0.1:'+app.address().port
  async function call(path,method='GET',payload,status=200){
    const res=await fetch(origin+path,{method,headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(payload)})
    const result=await res.json()
    assert.equal(res.status,status,result.error)
    return result
  }
  const c=sample()
  c.questions[1].required=true
  const draft=await call('/api/surveys','POST',{content:c},201)
  const url='/api/surveys/'+draft.id,link='/api/public/'+draft.slug
  const v1=await call(url+'/publish','POST',{rev:draft.rev})
  c.questions[1].showIf.below=4
  const edited=await call(url,'PATCH',{rev:v1.rev,content:c})
  assert.equal((await call(link)).content.questions[1].showIf.below,3)
  const old=body(batch[2])
  await call(link,'POST',{...body({...batch[2],q2:'不应存储'}),visible:['q1','q2','q3']},400)
  await call(link,'POST',body(batch[1]),400)
  const first=await call(link,'POST',old,201)
  await call(url+'/publish','POST',{rev:edited.rev})
  await call(link,'POST',body(batch[2]),409)
  assert.deepEqual(await call(link,'POST',old),{id:first.id,duplicate:true})
  await call(link,'POST',body(batch[2],2),400)
  await call(link,'POST',body({...batch[2],q2:'新阈值'},2),201)
  assert.equal((await call(url+'/results?version=1')).stats.metrics[1].eligible,0)
  assert.equal((await call(url+'/results?version=2')).stats.metrics[1].eligible,1)
  assert.equal((await call(url)).count,2)
})
