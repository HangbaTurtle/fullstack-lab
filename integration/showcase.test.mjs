import test from 'node:test'
import {defaultSchedule,getService,listFree,HOST,MIN} from '../slotly/lib/calendar.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

// Exercise the actual presentation controller with only the DOM hooks it consumes.
// These are template/controller tests. They do not measure rendering or layout.
function open(local=false) {
  const nodes=new Map()
  function querySelector(s){
    if(!nodes.has(s))nodes.set(s,{innerHTML:'',children:Array.from({length:5},()=>({focus(){}})),focus(){}})
    return nodes.get(s)
  }
  const document={querySelector,documentElement:{style:{setProperty(){}}}}
  const location=local?{hostname:'127.0.0.1',port:'4172'}:{hostname:'demo.example',port:''}
  runInNewContext(readFileSync(new URL('../showcase/main.js',import.meta.url),'utf8'),{document,location})
  return {
    sync:action=>querySelector('#pair').onclick({target:{closest(){return {dataset:{action}}}}}),
    progress:()=>querySelector('#progress').textContent,
    message:()=>querySelector('#message').textContent,
    hint:()=>querySelector('#hint').textContent,
    again:()=>querySelector('#again').onclick(),
    html:(s='#stage')=>querySelector(s).innerHTML,
    click:(n,project=false)=>querySelector(project?'#pick':'#stage').onclick({
      target:{closest(){return {dataset:{[project?'p':'k']:String(n)}}}}
    }),
    reset:()=>querySelector('#restart').onclick()
  }
}
test('联动演示保持手动同步、重复导入、改期和取消的边界',()=>{
  const s=open(), pair=()=>s.html('#pair')
  assert.match(pair(),/等待导入/)
  s.sync('sync')
  const first=pair()
  s.sync('sync')
  assert.equal(first,pair())
  assert.match(s.hint(),/没有重复创建/)
  s.sync('move')
  assert.match(pair(),/周四 10:30/)
  assert.match(pair(),/周二 14:00 会谈/)
  s.sync('sync')
  assert.match(pair(),/周四 10:30 会谈/)
  s.sync('win')
  s.sync('cancel')
  assert.match(pair(),/已成交 · 周四 10:30 会谈/)
  s.sync('sync')
  assert.match(pair(),/已成交 · 无待办会谈/)
  s.again()
  assert.match(pair(),/等待导入/)
  s.sync('sync');s.sync('cancel');s.sync('sync')
  assert.match(pair(),/跟进中 · 无待办会谈/)
})
test('线上不显示失效的本机入口，套件中五个入口映射到独立服务',()=>{
  const demo=open(),local=open(true)
  for(const p of [0,1,2,3,4]){
    demo.click(p,true);local.click(p,true)
    assert.ok(!demo.html('#caseInfo').includes('127.0.0.1'))
    assert.ok(local.html('#caseInfo').includes('127.0.0.1:'+(4173+p)))
  }
})
test('看板移动后成交额同步，重置恢复初始数据',()=>{
  const s=open()
  assert.match(s.html(),/36,000/)
  s.click(1);assert.match(s.html(),/48,600/)
  s.reset();assert.ok(!s.html().includes('48,600'))
})
test('留白占用时间，展示页逐个起点与 Slotly 真实排程结果一致',()=>{
  const s=open();s.click(1,true)
  const now=Date.parse('2026-12-21T09:00:00+08:00')
  const start=now+300*MIN
  for(const gap of [0,15,30]){
    const actual=listFree({...defaultSchedule(),gap},getService('design'),now,HOST,
      [{start,until:start+(30+gap)*MIN}]).slots
      .filter(x=>x.date==='2026-12-21' && x.time>='14:00' && x.time<='15:00').map(x=>x.time)
    assert.deepEqual(actual,gap===0?['14:30','15:00']:['15:00'])
    s.click(gap)
    const shown=[...s.html().matchAll(/<span>([0-9:]+)<\/span><b class="free">可预约/g)].map(m=>m[1])
    assert.deepEqual(shown,actual)
  }
})
test('新增答卷不影响历史版本',()=>{
  const s=open();s.click(2,true)
  s.click(0);const old=s.html()
  s.click(1);s.click(7);assert.match(s.html(),/4.20/)
  s.click(0);assert.equal(s.html(),old)
})
test('模拟点击只改变选中的渠道，恢复旧简历不会覆盖当前版',()=>{
  const s=open();s.click(3,true);s.click(0)
  assert.match(s.html(),/总计　13 次/);assert.match(s.html(),/技术社区　7/)
  s.click(4,true);s.click(0);assert.match(s.html(),/前端开发/)
  s.click(2);s.click(1);assert.match(s.html(),/全栈开发/);assert.match(s.html(),/已保存旧版副本/)
})

const scripts=[
  ['flowcrm',[1,1],/36,000/,/48,600/],
  ['slotly',[0,30],/15:00/,/14:30/],
  ['pulse',[7,0],/3\.17/,/4\.20/],
  ['orbit',[2,2],/14 次/,/3 次/],
  ['folio',[0,2,1],/全栈开发/,/恢复为副本/]
]
scripts.forEach(([id,steps,result,intermediate],index)=>{
  test(id+' 的现场任务逐步指引、完成和重置',()=>{
    const s=open()
    s.click(index,true)
    assert.ok(s.html('#details').includes('node --test --test-name-pattern='+id+' integration/showcase.test.mjs'))
    const first=s.message(), original=s.html()
    steps.forEach((key,i)=>{
      assert.equal(s.progress(),'第 '+(i+1)+' / '+steps.length+' 步')
      s.click(key)
      if(!i) assert.match(s.message(),intermediate)
    })
    assert.equal(s.progress(),'已完成 '+steps.length+' 步')
    assert.match(s.message(),result)
    s.reset()
    assert.equal(s.message(),first)
    assert.equal(s.html(),original)
  })
})
test('偏离指定操作不误报成功，切换项目从头开始，已选中选项不推进',()=>{
  const s=open()
  s.click(0);s.click(1);s.click(1)
  assert.equal(s.progress(),'自由探索')
  s.click(1,true);s.click(15)
  assert.equal(s.progress(),'第 1 / 2 步')
  s.click(0,true)
  assert.equal(s.progress(),'第 1 / 2 步')
  assert.match(s.html(),/36,000/)
})
