'use strict'
const $ = s=>document.querySelector(s)
const projects=[
  {
    id:'flowcrm',
    evidence:'https://github.com/twentyhq/twenty/blob/f2ac912a8ba38428d3a5f9302593ad0e8a0966b4/packages/twenty-server/src/modules/opportunity/standard-objects/opportunity.workspace-entity.ts#L28-L36',evidenceLabel:'商机的关联对象',
    name:'FlowCRM',title:'客户与商机管理',color:'#5252dd',bg:'#e4e5fc',source:'Twenty',repo:'twentyhq/twenty',
    path:'M4 4h16l-3 4H4zm0 6h12l-3 4H4zm0 6h8l-4 5H4z',
    theme:'管理系统',question:'两个人同时更新报价，谁的修改该保留？',
    detail:'把客户、商机和任务关联起来。在看板上更新阶段，列表、动态和成交金额随之改变。',
    idea:'Twenty 把任务、备注和时间线分别关联到商机。FlowCRM 让子记录直接引用商机，查找简单，但删除时也会一起清掉。',
    choice:'写入时附带版本号。旧页面提交时，服务端拒绝过期修改并返回冲突，界面重新取回最新数据。单机版每次返回整份快照，数据量上升后需要改成增量更新。',
    learn:'两个标签页打开同一笔报价。在第一页改金额并保存，再从第二页改阶段。检查冲突提示，再刷新确认新金额保留。',
    file:'flowcrm/api/database.mjs',line:'在同一个事务中检查版本、更新商机和写入动态。'
  },
  {
    id:'slotly',
    evidence:'https://github.com/calcom/cal.diy/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/apps/api/v2/src/modules/slots/slots-2024-09-04/services/slots.service.ts#L133-L169',evidenceLabel:'预留时的重叠检查',
    name:'Slotly',title:'跨时区预约',color:'#b84f28',bg:'#ffe4d2',source:'Cal.diy',repo:'calcom/cal.diy',
    path:'M6 2h2v4h8V2h2v4h3v15H3V6h3zm-1 9v8h14v-8zm3 2h4v4H8z',
    theme:'时间与并发',question:'两场会谈没有重叠，为什么依然不能预约？',
    detail:'把会后的整理时间计入占用区间。访客选时间，主理人维护每周排期和特殊日期。',
    idea:'Cal.diy 查询重叠订单后区分席位与轮询分配。Slotly 只有一位主理人，空档和每日接待额度必须同时满足。',
    choice:'前端根据可约区间展示时间，最终提交时在数据库事务中再次检查。这里用半开区间表示占用，恰好从上一段结束时刻开始可以通过。',
    learn:'两个访客抢同一空位，只能有一个成功。再模拟同一表单的响应丢失，原请求标识和相同内容应取回原预约。',
    file:'slotly/lib/calendar.mjs',line:'对照主理人的当地日期、绝对时间和访客看到的时刻。'
  },
  {
    id:'pulse',
    evidence:'https://github.com/formbricks/formbricks/blob/3006cd00f21606cdd2585bb57c6036fe46e2dd5f/apps/web/lib/response/not-shown-answers.ts#L28-L40',evidenceLabel:'未展示答案的清理',
    name:'Pulse',title:'问卷与版本分析',color:'#11795d',bg:'#d3f1e5',source:'Formbricks',repo:'formbricks/formbricks',
    path:'M2 11h4l3-8 5 14 3-8 2 2h3v3h-5l-3 8-5-13-2 5H2z',
    theme:'数据建模',question:'问卷改了题目，旧回答还能直接做对比吗？',
    detail:'通过独立的发布版本保留原有题目和回答。按题目实际可答人数统计作答率，分支规则改变时停止直接比较。',
    idea:'Formbricks 根据未展示记录清理答案。Pulse 根据提交版本重算答题路径，拒收隐藏题的答案。',
    choice:'草稿可编辑，发布时生成快照。一次答卷只指向一个版本。这样会用掉更多空间，但旧版统计不受新选项污染。',
    learn:'先提交一次评分，复制或编辑题目后再次发布。对比两版报表，确认旧回答留在旧版本，再判断是否仍可比较。',
    file:'pulse/api/analytics.mjs',line:'追踪题目匹配和分版统计，特别留意空样本与题意变化。'
  },
  {
    id:'orbit',
    evidence:'https://github.com/dubinc/dub.link/blob/d491d094ff6d0285916338ce9df27a21690df4e8/apps/web/lib/middleware/link.ts#L235-L258',evidenceLabel:'暂停与过期的处理',
    name:'Orbit',title:'短链与渠道分析',color:'#1665ba',bg:'#d6ebff',source:'Dub',repo:'dubinc/dub.link',
    path:'M10 3C2 5 1 16 7 20c6 4 14 0 14-8 0-4-3-8-7-9v3a6 6 0 1 1-4 0zm7 0h5v5h-5z',
    theme:'流量归因',question:'同一个作品集，哪个分享渠道带来了点击？',
    detail:'为同一目标批量生成短链，通过独立短码识别渠道，比较实际点击和样例流量。',
    idea:'Dub 允许过期链接跳到备用地址。Orbit 对已过期链接直接返回 410，便于区分失效请求和有效访问。',
    choice:'普通有效 GET 计一次。HEAD 或带 DNT、GPC 偏好信号的有效请求仍跳转，但不计数。排除机器人只改变查询结果。访问次数不能代表访客数或成交数。',
    learn:'为同一地址生成三个渠道短链，用其中一条访问两次。切换到实测统计并核对差值，再暂停链接，确认不再跳转。',
    file:'orbit/lib/store.mjs',line:'阅读批量创建事务以及按渠道分组的聚合查询。'
  },
  {
    id:'folio',
    evidence:'https://github.com/reactive-resume/reactive-resume/blob/0d44d18061487c6138e8aa2365212b64f58ab83c/packages/api/src/features/resume/service.ts#L515-L537',evidenceLabel:'字段写入与版本递增',
    name:'Folio',title:'简历编辑与排版',color:'#8545a8',bg:'#f2e1fa',source:'Reactive Resume',repo:'reactive-resume/reactive-resume',
    path:'M5 2h10l5 5v15H5zm9 2v5h5zm-6 7v2h9v-2zm0 5v2h7v-2z',
    theme:'编辑器',question:'为新岗位调整简历，怎样保住上次投递的版本？',
    detail:'从结构化简历生成预览，比较内容变化，把需要恢复的旧版保存为新副本。',
    idea:'Reactive Resume 在字段写入时让修订时间严格递增。Folio 用整数版本识别窗口冲突，用本地编辑次数保护尚未保存的文字。',
    choice:'自动保存按顺序进行，避免较早的请求覆盖新文字。历史版本恢复为副本，便于同时维护多份求职材料。浏览器打印决定最终分页。',
    learn:'为两个方向分别写一句项目介绍，保存后比较历史变化。恢复旧版为副本，再检查两份内容是否独立。',
    file:'folio/public/sync.js',line:'从输入事件追踪到保存请求，观察上一次保存未结束时的新编辑。'
  }
]
const local=['127.0.0.1','localhost'].includes(location.hostname)&&location.port==='4172'
// Keys refer to visible controls in the miniature, never to application records.
const scripts=[
  {
    steps:[[1,'把「品牌作品集」确认成交。成交额会增加多少？'],[1,'成交额到了 ¥48,600。让同一笔商机重新跟进。']],
    result:'成交额回到 ¥36,000。只有当前已成交的商机计入总额。',
    talk:'同一笔 12,600 元的报价，成交时加一次，重开后就要扣回。我会再打开两个窗口，演示旧报价如何被版本检查拦住。',
    exercise:'报价冲突时，对金额与负责人逐字段比较。双方修改不同字段时给出合并建议。'
  },
  {
    steps:[[0,'选 0 分钟留白，找出会谈后的第一个可约起点。'],[30,'14:30 可以接下一场。改用 30 分钟留白，最早能选几点？']],
    result:'下一场最早 15:00 开始。留白挡住 14:30，结束边界可以复用。',
    talk:'会谈 14:30 结束，整理材料还要半小时。排程先判断时间，再核对当天额度。完整应用在提交时重查，避免两个人都拿到最后一个空位。',
    exercise:'给交稿日单独设 60 分钟额度。默认每天 180 分钟，留白不扣额度。'
  },
  {
    steps:[[7,'在版本 2 点一次 5 分。四份答卷的均分原来是 4.00。'],[0,'现在是五份，均分 4.20。切到版本 1 核对历史数据。']],
    result:'版本 1 仍有六份，均分 3.17。新评分只进入版本 2。',
    talk:'我先锁定版本，再问哪些人有机会回答这道题。三人交卷，两人符合追问条件，一人作答，追问作答率应为 50%。',
    exercise:'给可比评分题加小样本提醒，区分题意变化、无人作答和样本少于十份。'
  },
  {
    steps:[[2,'点一次「简历链接」的模拟点击，观察总计和另外两行。'],[2,'简历链接已经有 3 次。再点一次，看会和哪个渠道并列。']],
    result:'总计 14 次。个人网站和简历链接各 4 次，技术社区仍是 6 次。',
    talk:'一个人反复打开也会增加次数。完整应用还能区分没有记录的请求与被筛掉的记录。这里的排名只回答哪个入口收到的请求更多。',
    exercise:'在简报中列出全部并列第一的入口。沿用创建序号，零访问时不评第一。'
  },
  {
    steps:[[0,'打开旧版本，看看项目经历强调哪项能力。'],[2,'选择「将旧版恢复为副本」，保留前端方向的文字。'],[1,'切回当前版，检查岗位和副本状态。']],
    result:'当前版仍为全栈开发，前端开发版本已另存。此处只模拟恢复状态。',
    talk:'我想保留投给前端岗位的那份文字，也要继续改全栈版本。恢复操作新建一份简历，原稿和历史都留下。正式展示前还要检查可见正文。',
    exercise:'把投递稿从滚动历史中单独留档。再保存十五次，已投递的内容也不应改变。'
  }
]
let selected=0, model={}, step=0
function guide(){
  const script=scripts[selected], total=script.steps.length
  const complete=step===total
  $('#progress').textContent=step<0?'自由探索':complete?'已完成 '+total+' 步':'第 '+(step+1)+' / '+total+' 步'
  $('#message').textContent=step<0?'已切换到自由探索。选择「重置示例」可从第一步重新演示。':
    complete?script.result:script.steps[step][1]
}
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
  $('#details').innerHTML=`<h3>${p.question}</h3><div class="notesGrid"><article><h4>借鉴自 ${sourceLink(p)}</h4><p>${p.idea}</p><a href="${p.evidence}" target="_blank" rel="noopener noreferrer">读源码 · ${p.evidenceLabel}</a></article>
    <article><h4>本地版的取舍</h4><p>${p.choice}</p></article><article><h4>完整应用实验</h4><p>${p.learn}</p></article></div>
    <div class="code"><code>${p.file}</code><span>${p.line}</span></div>`
  const script=scripts[i]
  $('#details').innerHTML+=`<div class="practice"><div><h4>现场讲解</h4><p>${script.talk}</p></div>
    <div><h4>独立改造 · 待实现</h4><p>${script.exercise}</p>
    <small>在仓库根目录验证本案例</small><code>node --test --test-name-pattern=${p.id} integration/showcase.test.mjs</code></div></div>`
  reset()
}
function reset(){
  step=0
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
  return ['销售管道',`<b>成交金额　${amount(total)}</b>`,`<div class="lanes">${cards}</div>`]
}
function time(){
  const t=model.buffer
  const choices=[0,15,30]
  return ['日程缓冲',`<div class="toggle">${choices.map(n=>selectButton(n,n+' 分钟',t===n)).join('')}</div>`,
    `<div class="timegrid"><h4>每半小时可开始一场 · 会谈 30 分钟</h4>
    ${['14:00','14:15','14:30','14:45','15:00'].map((time,i)=>`<div><span>${time}</span><b class="${i<2?'taken':(i-2)*15<t?'pause':'free'}">${i<2?'设计评审':(i-2)*15<t?'会后缓冲':i%2?'空闲 · 非起点':'可预约'}</b></div>`).join('')}</div>`]
}
function pulse(){
  const votes=model.version===0?[4,3,3,4,3,2]:model.votes
  return ['版本对比',`<div class="toggle">${[1,2].map((n,i)=>selectButton(i,'版本 '+n,model.version===i)).join('')}</div>`,
    `<div class="survey"><h4>这次使用体验，你打几分？</h4><div class="stars">${[1,2,3,4,5].map(n=>`<button data-k="${n+2}" ${model.version===0?'disabled':''}>${n}</button>`).join('')}</div><div class="between"><span>答卷 ${votes.length} 份</span><strong>${(votes.reduce((a,b)=>a+b,0)/votes.length).toFixed(2)} / 5</strong></div>
    <div class="track"><div style="width:${votes.reduce((a,b)=>a+b,0)/votes.length*20}%"></div></div></div>`]
}
function orbit(){
  const counts=model.traffic, max=Math.max(...counts)
  return ['作品集点击',`<b>总计　${counts.reduce((sum,n)=>sum+n,0)} 次</b>`,
    `<div class="metrics">${['技术社区','个人网站','简历链接'].map((x,i)=>`<div><div class="between"><h4>${x}　${counts[i]}</h4><button data-k="${i}" class="small">模拟点击</button></div><div class="track"><div style="width:${counts[i]/max*100}%"></div></div></div>`).join('')}</div>`]
}
function folio(){
  return ['简历历史',`<div class="toggle">${selectButton(0,'旧版本',!model.edited)}${selectButton(1,'当前版',model.edited)}</div>`,
   `<div class="paper"><h4>林青　<span>${model.edited?'全栈开发':'前端开发'}</span></h4><strong>预约系统 · 项目经历</strong>
    <p>${model.edited?'针对同一时段被多次预约的问题，把冲突检查与写入放在同一事务，补充两个访客并发预约的回归测试。':'搭建日历组件，完成预约时段选择和访客信息表单。'}</p>
    <button class="small" data-k="2" ${model.saved?'disabled':''}>${model.saved?'已保存旧版副本':'将旧版恢复为副本'}</button></div>`]
}
function render(){
  const [title,tools,body]=[flow,time,pulse,orbit,folio][selected]()
  const p=projects[selected]
  $('#stage').innerHTML=`<div class="window"><div class="winhead"><div>${logo(p)}<strong>${p.name}</strong><span>/</span>${title}</div>${tools}</div>${body}</div>`
  guide()
}
$('#pick').onclick=e=>{const b=e.target.closest('[data-p]');if(b){const i=Number(b.dataset.p);showProject(i);$('#pick').children[i].focus({preventScroll:true})}}
$('#stage').onclick=e=>{
  const b=e.target.closest('[data-k]');if(!b)return
  const k=Number(b.dataset.k)
  if(b.disabled) return
  const before=JSON.stringify(model)
  if(selected===0)model.stages[k]=(model.stages[k]+1)%3
  if(selected===1)model.buffer=k
  if(selected===2){if(k<2)model.version=k;else if(model.version===1)model.votes.push(k-2)}
  if(selected===3)model.traffic[k]++
  if(selected===4){if(k<2)model.edited=k===1;else model.saved=true}
  if(JSON.stringify(model)!==before && step>=0){
    step=scripts[selected].steps[step]?.[0]===k?step+1:-1
  }
  render()
  const focusKey=selected===4 && k===2?1:k
  $('#stage button[data-k="'+focusKey+'"]')?.focus({preventScroll:true})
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
  const next=changed?'sync':appointment===3?'':appointment===1?'move':!won?'win':'cancel'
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
const prompts={sync:'点击 FlowCRM 卡片中的高亮按钮，同步最新预约。',move:'试试重复导入，或把会谈改到周四。',win:'会谈时间已更新。现在可以确认成交。',cancel:'商机已成交。取消会谈后再同步，观察商机和待办。'}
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
