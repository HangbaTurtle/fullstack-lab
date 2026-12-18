'use strict'
const $ = s=>document.querySelector(s)
const projects=[
  {
    id:'flowcrm',name:'FlowCRM',title:'客户与商机管理',color:'#5252dd',bg:'#e4e5fc',source:'Twenty',repo:'twentyhq/twenty',
    path:'M4 4h16l-3 4H4zm0 6h12l-3 4H4zm0 6h8l-4 5H4z',
    theme:'管理系统',question:'两个人同时更新报价，谁的修改该保留？',
    detail:'把客户、商机和任务关联起来。在看板上更新阶段，列表、动态和成交金额随之改变。',
    idea:'同一笔商机可以出现在多个视图里。如果每个视图各存一份，拖动卡片后统计数字就可能过时。看板与列表都从同一份服务端快照计算。',
    choice:'写入时附带版本号。旧页面提交时，服务端拒绝过期修改并返回冲突，界面重新取回最新数据。单机版每次返回整份快照，数据量上升后需要改成增量更新。',
    learn:'两个标签页打开同一笔报价。在第一页改金额并保存，再从第二页改阶段。检查冲突提示，再刷新确认新金额保留。',
    file:'flowcrm/api/database.mjs',line:'在同一个事务中检查版本、更新商机和写入动态。'
  },
  {
    id:'slotly',name:'Slotly',title:'跨时区预约',color:'#b84f28',bg:'#ffe4d2',source:'Cal.diy',repo:'calcom/cal.diy',
    path:'M6 2h2v4h8V2h2v4h3v15H3V6h3zm-1 9v8h14v-8zm3 2h4v4H8z',
    theme:'时间与并发',question:'两场会谈没有重叠，为什么依然不能预约？',
    detail:'把会后的整理时间计入占用区间。访客选时间，主理人维护每周排期和特殊日期。',
    idea:'把会面本身和实际占用区间分开。访客看到 30 分钟的会谈，日历可能还要预留 15 分钟写纪要。',
    choice:'前端根据可约区间展示时间，最终提交时在数据库事务中再次检查。这里用半开区间表示占用，恰好从上一段结束时刻开始可以通过。',
    learn:'选择同一天、同一时段，在两个页面尽快提交预约。第二次应得到冲突反馈。随后改期，确认旧时段可以再次选择。',
    file:'slotly/lib/calendar.mjs',line:'对照主理人的当地日期、绝对时间和访客看到的时刻。'
  },
  {
    id:'pulse',name:'Pulse',title:'问卷与版本分析',color:'#11795d',bg:'#d3f1e5',source:'Formbricks',repo:'formbricks/formbricks',
    path:'M2 11h4l3-8 5 14 3-8 2 2h3v3h-5l-3 8-5-13-2 5H2z',
    theme:'数据建模',question:'问卷改了题目，旧回答还能直接做对比吗？',
    detail:'通过独立的发布版本保留原有题目和回答。分析时同时检查题意与样本量。',
    idea:'当发布者改变了题意，同一个问题标识不再足以说明两个版本测量的是同一件事。历史回答必须能还原提交时的问卷。',
    choice:'草稿可编辑，发布时生成快照。一次答卷只指向一个版本。这样会用掉更多空间，但旧版统计不受新选项污染。',
    learn:'先提交一次评分，复制或编辑题目后再次发布。对比两版报表，确认旧回答留在旧版本，再判断是否仍可比较。',
    file:'pulse/api/analytics.mjs',line:'追踪题目匹配和分版统计，特别留意空样本与题意变化。'
  },
  {
    id:'orbit',name:'Orbit',title:'短链与渠道分析',color:'#1665ba',bg:'#d6ebff',source:'Dub',repo:'dubinc/dub.link',
    path:'M10 3C2 5 1 16 7 20c6 4 14 0 14-8 0-4-3-8-7-9v3a6 6 0 1 1-4 0zm7 0h5v5h-5z',
    theme:'流量归因',question:'同一个作品集，哪个分享渠道带来了点击？',
    detail:'为同一目标批量生成短链，通过独立短码识别渠道，比较实际点击和样例流量。',
    idea:'多个渠道指向同一个落地页。把渠道绑定到短码，来源头缺失时依然能知道访客使用了哪个入口。',
    choice:'请求通过有效性检查后记录一次事件，再进行 302 跳转。点击次数会受重复访问影响，不能用它代替独立访客数或成交数。',
    learn:'为同一地址生成三个渠道短链，用其中一条访问两次。切换到实测统计并核对差值，再暂停链接，确认不再跳转。',
    file:'orbit/lib/store.mjs',line:'阅读批量创建事务以及按渠道分组的聚合查询。'
  },
  {
    id:'folio',name:'Folio',title:'简历编辑与排版',color:'#8545a8',bg:'#f2e1fa',source:'Reactive Resume',repo:'reactive-resume/reactive-resume',
    path:'M5 2h10l5 5v15H5zm9 2v5h5zm-6 7v2h9v-2zm0 5v2h7v-2z',
    theme:'编辑器',question:'为新岗位调整简历，怎样保住上次投递的版本？',
    detail:'从结构化简历生成预览，比较内容变化，把需要恢复的旧版保存为新副本。',
    idea:'一份简历有两类变化。改字体属于样式，改项目成果属于内容。将它们拆开，才能在切换模板时复用内容。',
    choice:'自动保存按顺序进行，避免较早的请求覆盖新文字。历史版本恢复为副本，便于同时维护多份求职材料。浏览器打印决定最终分页。',
    learn:'为两个方向分别写一句项目介绍，保存后比较历史变化。恢复旧版为副本，再检查两份内容是否独立。',
    file:'folio/public/sync.js',line:'从输入事件追踪到保存请求，观察上一次保存未结束时的新编辑。'
  }
]
const local=['127.0.0.1','localhost'].includes(location.hostname)&&location.port==='4172'
let selected=0, model={}
const logo=p=>`<span class="logo" style="background:${p.color}"><svg viewBox="0 0 24 24" fill="white" fill-rule="evenodd" aria-hidden="true"><path d="${p.path}"/></svg></span>`
const sourceLink=p=>`<a href="https://github.com/${p.repo}" target="_blank" rel="noopener noreferrer">${p.source}</a>`
const selectButton=(n,label,active=false)=>`<button class="small ${active?'on':''}" data-k="${n}" aria-pressed="${active}">${label}</button>`
const amount=n=>'¥'+n.toLocaleString('zh-CN')
function showProject(i){
  selected=i
  const p=projects[i]
  document.documentElement.style.setProperty('--color',p.color)
  document.documentElement.style.setProperty('--tint',p.bg)
  $('#pick').innerHTML=projects.map((x,j)=>`<button data-p="${j}" aria-pressed="${i===j}">${logo(x)}<span><b>${x.name}</b><small>${x.title}</small></span><i></i></button>`).join('')
  $('#caseInfo').innerHTML=`<div><h2>${p.name} <span>/</span> ${p.title}</h2><p>${p.detail}</p></div>
    <div class="cta">${local?`<a class="primary" href="http://127.0.0.1:${4173+i}/" target="_blank" rel="noopener">启动完整应用</a>`:'<a class="primary" href="#notes">查看设计笔记</a>'}</div>`
  $('#noteTitle').textContent=p.theme+'  /  '+p.name
  $('#details').innerHTML=`<h3>${p.question}</h3><div class="notesGrid"><article><h4>借鉴自 ${sourceLink(p)}</h4><p>${p.idea}</p></article>
    <article><h4>本地版的取舍</h4><p>${p.choice}</p></article><article><h4>完整应用实验</h4><p>${p.learn}</p></article></div>
    <div class="code"><code>${p.file}</code><span>${p.line}</span></div>`
  reset()
}
function reset(){
  model={stages:[0,1,2],buffer:15,version:1,votes:[3,5,4,4],traffic:[6,4,2],edited:true,saved:false}
  render()
}
function flow(){
  const data=[['野渡旅行','路线定制小程序',28000,'#168066'],['松间设计','品牌作品集',12600,'#cc5e3d'],['像素岛','产品仪表盘',36000,'#5354c7']]
  const total=data.reduce((sum,x,i)=>sum+(model.stages[i]===2?x[2]:0),0)
  const stages=['已沟通','已报价','已成交']
  const cards=stages.map((title,s)=>`<div class="lane"><div class="laneHead"><i style="background:${['#dc9427','#8a61dc','#2a9b75'][s]}"></i>${title}<span>${model.stages.filter(x=>x===s).length}</span></div>
    ${data.map(([name,desc,n,c],i)=>model.stages[i]===s?`<div class="deal"><div><b style="color:${c}">${name.slice(0,1)}</b>${name}</div><strong>${desc}</strong><em>${amount(n)}</em>
    <button class="small" data-k="${i}">${['发送报价','确认成交','重新跟进'][s]}</button></div>`:'').join('')}</div>`).join('')
  return ['销售管道',`<b>成交金额　${amount(total)}</b>`,`<div class="lanes">${cards}</div>`,'点击卡片上的操作，观察商机阶段与成交金额同步变化。']
}
function time(){
  const t=model.buffer
  const choices=[0,15,30]
  return ['日程缓冲',`<div class="toggle">${choices.map(n=>selectButton(n,n+' 分钟',t===n)).join('')}</div>`,
    `<div class="timegrid"><h4>下午 · 30 分钟会谈</h4>
    ${['14:00','14:15','14:30','14:45','15:00'].map((time,i)=>`<div><span>${time}</span><b class="${i<2?'taken':(i-2)*15<t?'pause':'free'}">${i<2?'设计评审':(i-2)*15<t?'会后缓冲':'可预约'}</b></div>`).join('')}</div>`,
    '更改会后缓冲长度，看看下一位访客最早几点能预约。']
}
function pulse(){
  const votes=model.version===0?[4,3,3,4,3,2]:model.votes
  return ['版本对比',`<div class="toggle">${[1,2].map((n,i)=>selectButton(i,'版本 '+n,model.version===i)).join('')}</div>`,
    `<div class="survey"><h4>这次使用体验，你打几分？</h4><div class="stars">${[1,2,3,4,5].map(n=>`<button data-k="${n+2}" ${model.version===0?'disabled':''}>${n}</button>`).join('')}</div><div class="between"><span>答卷 ${votes.length} 份</span><strong>${(votes.reduce((a,b)=>a+b,0)/votes.length).toFixed(2)} / 5</strong></div>
    <div class="track"><div style="width:${votes.reduce((a,b)=>a+b,0)/votes.length*20}%"></div></div></div>`,
    model.version===0?'第一版已封存。切回第二版，提交一次评分。':'点选分数提交一份示例答卷。切换版本，检查旧数据是否变化。']
}
function orbit(){
  const counts=model.traffic, max=Math.max(...counts)
  return ['作品集点击',`<b>总计　${counts.reduce((sum,n)=>sum+n,0)} 次</b>`,
    `<div class="metrics">${['技术社区','个人网站','简历链接'].map((x,i)=>`<div><div class="between"><h4>${x}　${counts[i]}</h4><button data-k="${i}" class="small">模拟点击</button></div><div class="track"><div style="width:${counts[i]/max*100}%"></div></div></div>`).join('')}</div>`,
    '给不同渠道增加一次点击。这里只模拟计数，完整应用会真实跳转。']
}
function folio(){
  return ['简历历史',`<div class="toggle">${selectButton(0,'旧版本',!model.edited)}${selectButton(1,'当前版',model.edited)}</div>`,
   `<div class="paper"><h4>林青　<span>${model.edited?'全栈开发':'前端开发'}</span></h4><strong>预约系统 · 项目经历</strong>
    <p>${model.edited?'针对同一时段被多次预约的问题，把冲突检查与写入放在同一事务，补充两个访客并发预约的回归测试。':'搭建日历组件，完成预约时段选择和访客信息表单。'}</p>
    <button class="small" data-k="2" ${model.saved?'disabled':''}>${model.saved?'已保存旧版副本':'将旧版恢复为副本'}</button></div>`,
    model.saved?'已保留当前版和一个旧版副本。两份内容可以分别维护。':'在两个版本间切换，看看同一段经历如何突出不同能力。']
}
function render(){
  const [title,tools,body,message]=[flow,time,pulse,orbit,folio][selected]()
  const p=projects[selected]
  $('#stage').innerHTML=`<div class="window"><div class="winhead"><div>${logo(p)}<strong>${p.name}</strong><span>/</span>${title}</div>${tools}</div>${body}</div>`
  $('#message').textContent=message
}
$('#pick').onclick=e=>{const b=e.target.closest('[data-p]');if(b){const i=Number(b.dataset.p);showProject(i);$('#pick').children[i].focus({preventScroll:true})}}
$('#stage').onclick=e=>{
  const b=e.target.closest('[data-k]');if(!b)return
  const k=Number(b.dataset.k)
  if(selected===0)model.stages[k]=(model.stages[k]+1)%3
  if(selected===1)model.buffer=k
  if(selected===2){if(k<2)model.version=k;else if(model.version===1)model.votes.push(k-2)}
  if(selected===3)model.traffic[k]++
  if(selected===4){if(k<2)model.edited=k===1;else model.saved=true}
  render()
  $('#stage button[data-k="'+k+'"]')?.focus({preventScroll:true})
}
$('#restart').onclick=reset
$('#openRef').onclick=()=>$('#refs').showModal()
$('#closeRef').onclick=()=>$('#refs').close()
$('#links').innerHTML=projects.map(p=>`<div class="between"><b>${p.name}</b>${sourceLink(p)}</div>`).join('')
showProject(0)
 
// A small in-memory replay. Real HTTP and database behavior is tested separately.
const meetings=['','周二 14:00','周四 10:30','已取消']
let appointment=1, imported=0, won=false
function syncPanel() {
  const changed=imported!==appointment
  const syncTitle=!imported?'导入预约':changed?'同步变更':'重复导入'
  const next=!imported?'sync':changed?'sync':appointment===1?'move':!won?'win':appointment!==3?'cancel':''
  const act=(key,label,allowed)=>`<button class="small ${key===next?'on':''}" data-action="${key}" ${allowed?'':'disabled'}>${label}</button>`
  $('#pair').innerHTML=`
    <article><div>${logo(projects[1])}<b>Slotly</b><small>预约 v${appointment}</small></div>
    <p>林舟 · 产品设计咨询</p><strong>${meetings[appointment]}</strong>
    <div>${act('move','改到周四',imported===1&&appointment===1)}${act('cancel','取消会谈',appointment<3&&imported>0)}</div></article>
    <article><div>${logo(projects[0])}<b>FlowCRM</b><small>${!imported?'等待导入':'已导入 v'+imported}</small></div>
    <p>${imported?'1 位客户 · 1 笔商机':'暂时没有关联商机'}</p>
    <strong>${imported?(won?'已成交':'跟进中')+' · '+(imported===3?'无待办会谈':meetings[imported]+' 会谈'):'等待同步'}</strong>
    <div>${act('sync',syncTitle,true)}${act('win','确认成交',imported>0&&!won&&imported!==3)}</div></article>`
  return next
}
const prompts={sync:'点击右侧按钮，将最新预约同步到 CRM。',move:'试试重复导入，或把会谈改到周四。',win:'会谈时间已更新。现在可以确认成交。',cancel:'商机已成交。取消会谈后再同步，观察商机和待办。'}
function restartPair(){
  appointment=1;imported=0;won=false
  $('#hint').textContent=prompts[syncPanel()]
}
$('#again').onclick=restartPair
$('#pair').onclick=e=>{
  const button=e.target.closest('[data-action]')
  if(!button||button.disabled)return
  const action=button.dataset.action
  const retry=action==='sync'&&appointment===imported
  if(action==='sync')imported=appointment
  if(action==='win')won=true
  if(action==='move')appointment=2
  if(action==='cancel')appointment=3
  const next=syncPanel()
  $('#hint').textContent=retry?'同一预约版本已处理，没有重复创建客户、商机或任务。':
    imported===3?'会谈待办已移除，商机仍为「'+(won?'已成交':'跟进中')+'」。日程变更不会替销售人员改变成交状态。':prompts[next]
  $(next?'#pair [data-action="'+next+'"]':'#again')?.focus({preventScroll:true})
}
restartPair()
