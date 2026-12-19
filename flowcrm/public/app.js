import {stages, openDeal, summarize, prioritize, asCSV, delta, localDay} from './logic.js'
import {esc, icon, emblem, money, initials, btn, small, opts} from './view.js'

const $ = selector=>document.querySelector(selector)
const nav=$('#nav'), content=$('#content'), header=$('#header'), editor=$('#editor'), sheet=$('#sheet')
const routes={board:['销售管道','board'],customers:['客户档案','user'],tasks:['跟进任务','tasks'],report:['业绩分析','chart'],focus:['优先跟进','focus']}
const rules={all:'全部商机',open:'推进中',late:'已逾期',won:'已成交',lost:'已失单'}
const sorter={default:'默认排序',date:'到期时间',price:'金额从高到低',recent:'最近更新'}
let db, page='board', view='board', rule='all', sort='default', term='', owner='', taskMode='todo', includeLost=false
let detail='', activeCompany='', busy=false, timeout
const company=id=>db.companies.find(c=>c.id===id)
const deal=id=>db.deals.find(d=>d.id===id)
const matches=(...strings)=>strings.some(v=>String(v||'').toLowerCase().includes(term.trim().toLowerCase()))
const options=(obj,x)=>opts(Object.entries(obj),x)
const late=d=>openDeal(d)&&delta(d.dueDate)<0
const dateText=s=>s?Number(s.substring(5,7))+'月'+Number(s.slice(-2))+'日':'未定'
const stageTag=d=>`<span class="tag ${d.stage}"><i></i>${stages[d.stage]}</span>`
const formatTime=s=>new Date(s).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
function toast(s){
  const bar=$('#toast'); bar.hidden=false; bar.textContent=s; clearTimeout(timeout)
  timeout=setTimeout(()=>bar.hidden=true,3100)
}
async function request(path='state',method='GET',values){
  const res=await fetch('/api/'+path,{method,body:JSON.stringify(values),headers:{'Content-Type':'application/json'}})
  const result=await res.json()
  if(!res.ok) throw Object.assign(new Error(result.error||'操作失败'),{status:res.status})
  return result
}
async function write(path,method,body,message,after){
  if (busy) return
  busy=true
  try {
    db=await request(path,method,body)
    if(editor.open) editor.close()
    after?.()
    draw()
    if(sheet.open) drawSheet()
    toast(message)
  } catch(e){
    let msg=e.message
    if(e.status===409 || e.status===404){
      // Refresh only the snapshot. Never retry a stale write with the new version.
      const latest=await request().catch(()=>null)
      if(latest){
        db=latest
        draw()
        if(sheet.open) refreshSheet()
        msg+=editor.open?'。已刷新列表，请先复制未保存的内容，再关闭编辑框核对最新记录。':'。已刷新列表。'
      }else{
        msg+='。刷新失败，当前仍是旧数据。请先复制草稿，连接恢复后刷新页面。'
      }
    }
    // Rendering replaces the alert element inside the sheet.
    const err=editor.open?editor.querySelector('[role=alert]'):sheet.open?sheet.querySelector('[role=alert]'):null
    if(err?.isConnected)err.textContent=msg
    else toast(msg)
  } finally {busy=false}
}
const narrow=globalThis.matchMedia?.('(max-width:1020px)')
function menu(open,restore=true){
  document.body.classList.toggle('menu',open)
  $('main').inert=open
  $('#header .mobile').setAttribute('aria-expanded',String(open))
  if(open) (nav.querySelector('.active')||nav.querySelector('button')).focus()
  else if(restore) $('#header .mobile').focus()
}
narrow?.addEventListener('change',()=>{if($('main').inert) menu(false,false)})
function go(p,filter='all'){
  page=p; term=''; owner=''; rule=filter; sort='default'
  if($('main').inert) menu(false,false)
  if(sheet.open)sheet.close()
  draw()
  if(narrow?.matches) $('#header .mobile').focus()
}
function draw(){
  const urgent=prioritize(db.deals,db.tasks).filter(x=>x.rank<=0).length
  nav.innerHTML=`<div class="brand"><img src="./mark.svg" width="32" alt="">Flow<span>CRM</span></div>
    <div class="worklabel">工作空间</div>
    ${Object.entries(routes).map(([id,[name,ic]])=>`<button data-act="go" data-id="${id}" class="${id===page?'active':''}">${icon(ic,19)}${name}${id==='focus'&&urgent?`<b>${urgent}</b>`:''}</button>`).join('')}
    <div class="worklabel">快捷视图</div>
    ${['open','late','won','lost'].map(k=>`<button data-act="shortcut" data-id="${k}" class="shortcut ${page==='board'&&rule===k?'here':''}"><i class="${k}"></i>${rules[k]}</button>`).join('')}
    <div class="spacer"></div>
    ${btn('appointments','导入预约','calendar')}
    ${btn('reset','重置示例数据','reset','','subtle')}
    <div class="profile">${initials('林舟')}<div><strong>林舟的工作室</strong><small>本地工作区</small></div></div>`
  const add=({board:['deal','新建商机'],customers:['company','新建客户'],tasks:['task','新建任务'],focus:['deal','新建商机']})[page]
  header.innerHTML=`<div class="breadcrumb"><button class="ico mobile" data-act="menu" aria-controls="nav" aria-expanded="false" aria-label="切换导航">${icon('menu')}</button><span>工作空间</span>${icon('next',14)}<strong>${routes[page][0]}</strong></div>
    <div class="actions">
    ${page==='report'?'':`<label class="search">${icon('search',17)}<input id="search" type="search" aria-label="搜索" placeholder="${page==='tasks'?'搜索任务':'搜索客户或商机'}" value="${esc(term)}"><kbd>Ctrl K</kbd></label>`}
    ${add?btn(add[0],add[1],'add','','primary'):btn('export','导出商机','export','','primary')}
    </div>`
  render()
}
function rows(){
  let filtered=db.deals.filter(d=>matches(d.title,d.owner,d.source,company(d.companyId).name,company(d.companyId).contact))
  if(owner)filtered=filtered.filter(d=>d.owner===owner)
  if(rule!=='all') filtered=filtered.filter(d=>rule==='open'?openDeal(d):rule==='late'?late(d):d.stage===rule)
  else if(view==='board'&&!includeLost&&!term)filtered=filtered.filter(d=>d.stage!=='lost')
  const order={date:(a,b)=>(a.dueDate||'z').localeCompare(b.dueDate||'z'),price:(a,b)=>b.amount-a.amount,recent:(a,b)=>b.updatedAt.localeCompare(a.updatedAt)}
  return order[sort]?filtered.sort(order[sort]):filtered
}
const empty=msg=>`<div class="empty">${icon('grid',30)}<b>${esc(msg)}</b></div>`
function render(){
  const old=$('.scrollboard')?.scrollLeft||0
  content.innerHTML=({board:boardPage,customers:customersPage,tasks:tasksPage,report:reportPage,focus:focusPage})[page]()
  if($('.scrollboard'))$('.scrollboard').scrollLeft=old
}
function boardPage(){
  const data=rows(), summary=summarize(data)
  const stagesShown=rule==='lost'||rule==='won'?[rule]:Object.keys(stages).filter(k=>!(k==='lost'&&!includeLost&&!term)&&!(k==='won'&&['open','late'].includes(rule)))
  const selectors=`<div class="segments">${btn('view','看板','board','board',view==='board'?'chosen':'')}${btn('view','列表','list','list',view==='list'?'chosen':'')}</div>
    <div class="spacer"></div>
    <label class="selector">${icon('user',16)}<select id="owner" aria-label="负责人">${opts([['','全部成员'],...[...new Set(db.deals.map(d=>d.owner).filter(Boolean))].map(x=>[x,x])],owner)}</select></label>
    <label class="selector">${icon('filter',16)}<select id="rule" aria-label="阶段筛选">${options(rules,rule)}</select></label>
    <label class="selector">${icon('sort',16)}<select id="sort" aria-label="排序">${options(sorter,sort)}</select></label>
    ${small('export','导出当前视图 CSV','export','','outline')}`
  return `<div class="titlebar"><div><h1>销售管道</h1><div class="subtitle">当前视图共 ${data.length} 笔商机<span>·</span>推进中 <b>${money(summary.amount)}</b><span>·</span>已成交 <b>${money(summary.wonAmount)}</b></div></div>
    ${view==='board'&&rule==='all'&&!term?`<label class="check"><input type="checkbox" id="lost" ${includeLost?'checked':''}>显示已失单</label>`:''}</div>
    <div class="tools">${selectors}</div>
    ${view==='list'?table(data):`<div class="scrollboard" role="region" tabindex="0" aria-label="商机看板，可用左右方向键滚动"><div class="columns">
      ${stagesShown.map(k=>{
        const group=data.filter(d=>d.stage===k)
        return `<section class="column ${k}" data-stage="${k}">
          <div class="colheading"><span class="tag ${k}"><i></i>${stages[k]}</span><span class="count">${group.length}</span><div class="spacer"></div>${small('deal','添加'+stages[k],'add',k)}</div>
          <div class="colsum">${money(group.reduce((s,d)=>s+Math.round(d.amount*100),0)/100)}</div>
          ${group.map(card).join('')}
          ${btn('deal','添加商机','add',k,'addcard')}
        </section>`
      }).join('')}
    </div></div>`}`
}
function card(d){
  const c=company(d.companyId), notes=db.notes.filter(n=>n.dealId===d.id).length
  const due=delta(d.dueDate), dueLabel=due===0?'今天':due===1?'明天':dateText(d.dueDate)
  return `<button class="card" data-act="detail" draggable="true" data-id="${d.id}">
    <span class="row org">${emblem(c)}<span class="ellipsis">${esc(c.name)}</span><span class="spacer"></span>${initials(d.owner)}</span>
    <strong>${esc(d.title)}</strong><b>${money(d.amount)}</b>
    <span class="row meta"><span class="row ${late(d)?'danger':openDeal(d)&&due===0?'accent':''}">${icon(openDeal(d)?'calendar':d.stage==='won'?'check':'close',14)}
      ${openDeal(d)?dueLabel+(due<0?' 逾期':''):stages[d.stage]}</span>
      <span class="spacer"></span>${notes?icon('comment',14)+' '+notes:''}
    </span></button>`
}
function table(data){
  if(!data.length)return empty('没有符合条件的商机')
  return `<div class="tablebox"><table><thead><tr>${['商机','客户','阶段','金额','负责人','跟进日期'].map(s=>'<th>'+s+'</th>').join('')}</tr></thead>
  <tbody>${data.map(d=>`<tr><td>${btn('detail',d.title,'',d.id,'textlink')}</td><td>${esc(company(d.companyId).name)}</td><td>${stageTag(d)}</td><td>${money(d.amount)}</td><td>${esc(d.owner||'未分配')}</td><td class="${late(d)?'danger':''}">${d.dueDate||'—'}</td></tr>`).join('')}</tbody></table></div>`
}
function customersPage(){
  const clients=db.companies.filter(c=>matches(c.name,c.email,c.contact,c.phone,c.industry,...db.deals.filter(d=>d.companyId===c.id).map(d=>d.title)))
  return `<div class="titlebar"><h1>客户档案</h1><span>${clients.length} 位客户</span></div><div class="clients">${clients.map(c=>{
    const owned=db.deals.filter(d=>d.companyId===c.id)
    return `<button class="client" data-act="client" data-id="${c.id}"><span class="row">${emblem(c)}<strong>${esc(c.name)}</strong></span>
    <span>${esc(c.industry||'未填行业')} · ${esc(c.contact||'待补联系人')}</span><span>${esc(c.email||c.phone||'暂无联系方式')}</span>
    <span class="row meta">${owned.length} 笔商机<span class="spacer"></span>成交 ${money(summarize(owned).wonAmount)}</span></button>`
  }).join('')||empty('没有符合条件的客户')}</div>`
}
function taskRow(t,compact=false){
  const d=deal(t.dealId)
  return `<div class="taskrow row"><label class="row"><input type="checkbox" data-task="${t.id}" ${t.done?'checked':''}><span class="${t.done?'done':''}">${esc(t.title)}</span></label>
    ${compact?'':btn('detail',d.title,'',d.id,'textlink')}<span class="spacer"></span>
    <span class="${!t.done&&delta(t.dueDate)<0?'danger':''}">${t.dueDate||'未定'}</span>
    ${small('editTask','编辑任务','edit',t.id)}${small('deleteTask','删除任务','del',t.id)}</div>`
}
function tasksPage(){
  const tasks=db.tasks.filter(t=>(taskMode==='all'||t.done===(taskMode==='done'))&&matches(t.title,deal(t.dealId).title)).sort((a,b)=>delta(a.dueDate)-delta(b.dueDate))
  return `<div class="titlebar"><h1>跟进任务</h1><div class="segments">${[['todo','待办'],['done','已完成'],['all','全部']].map(([k,v])=>btn('taskMode',v,'',k,k===taskMode?'chosen':'')).join('')}</div></div>
    <div class="panel">${tasks.map(t=>taskRow(t)).join('')||empty('当前没有任务')}</div>`
}
function focusPage(){
  const queue=prioritize(db.deals,db.tasks).filter(x=>matches(x.next,x.deal.title,company(x.deal.companyId).name))
  return `<h1>优先跟进</h1><p>先处理逾期和今天到期的商机，再补齐没有计划的商机。同日按商机金额降序排列。一笔商机同日有多项待办时，先显示最早创建的一项。</p>
    <div class="panel">${queue.map(({deal:d,next,reason,day,task})=>`<div class="queue row">
      ${emblem(company(d.companyId))}<div><strong>${esc(d.title)}</strong><small>${esc(company(d.companyId).name)} · ${money(d.amount)}</small></div>
      <div class="why"><strong>${esc(next)}</strong><small>${task?'跟进任务':'商机阶段建议'} · <span class="${day<0?'danger':''}">${reason}</span></small></div>
      <div class="spacer"></div>${btn('detail','查看详情','',d.id,'outline')}</div>`).join('')||empty('没有需要推进的商机')}</div>`
}
function reportPage(){
  const m=summarize(db.deals)
  const stats=[['推进中金额',money(m.amount),m.open+' 笔商机'],['成交金额',money(m.wonAmount),m.wins+' 笔成交'],['成交率',m.rate,'已成交 / 已结束的 '+m.closed+' 笔商机']]
  const chart=(title,labels,key,metric)=> {
    const sums=labels.map(([id])=>metric(db.deals.filter(d=>d[key]===id)))
    return `<section class="panel chart"><h2>${title}</h2>${labels.map(([id,s],i)=>`<div><div class="row">${esc(s)}<span class="spacer"></span><b>${money(sums[i])}</b></div><div class="bar ${key==='stage'?id:''}"><i style="width:${sums[i]/Math.max(1,...sums)*100}%"></i></div></div>`).join('')}</section>`
  }
  return `<h1>业绩分析</h1><p>按当前商机阶段统计，金额单位为人民币元。</p>
    <div class="stats">${stats.map(([s,v,n])=>`<section class="panel">${s}<strong>${v}</strong><small>${n}</small></section>`).join('')}</div>
    <div class="charts">${chart('各阶段商机金额',Object.entries(stages),'stage',a=>a.reduce((n,d)=>n+Math.round(d.amount*100),0)/100)}
    ${chart('各渠道成交金额',[...new Set(db.deals.map(d=>d.source))].map(s=>[s,s||'未填']),'source',a=>summarize(a).wonAmount)}</div>`
}

const field=(label,html,full=false)=>`<label class="${full?'wide':''}"><span>${label}</span>${html}</label>`
const input=(label,k,v='',attrs='',full=false)=>field(label,`<input name="${k}" value="${esc(v)}" ${attrs}>`,full)
const select=(label,k,items,val,full=false)=>field(label,`<select name="${k}" required>${opts(items,val)}</select>`,full)
function refreshSheet(){
  const draft=sheet.querySelector('textarea')?.value
  if(detail && !deal(detail) && draft){
    sheet.innerHTML=`<div class="inside"><h2>商机已删除</h2><p role="alert"></p>
      <label>请在关闭前复制未保存的跟进记录<textarea readonly></textarea></label>
      ${btn('closeSheet','关闭详情','','','outline')}</div>`
  }else{
    drawSheet()
  }
  if(draft && sheet.open)sheet.querySelector('textarea').value=draft
}
function drawSheet(){
  const d=deal(detail),c=company(activeCompany)
  if(!d&&!c){sheet.close();return}
  const head=`<div class="row sheethead">${small('closeSheet','关闭详情','close')}${d?'商机详情':'客户详情'}<span class="spacer"></span>
    ${btn(d?'editDeal':'editCompany','编辑','edit',d?.id||c.id,'outline')}
    ${small(d?'deleteDeal':'deleteCompany','删除记录','del',d?.id||c.id)}</div>`
  if(c){
    const deals=db.deals.filter(x=>x.companyId===c.id)
    sheet.innerHTML=head+`<div class="inside"><div class="row">${emblem(c)}<h2>${esc(c.name)}</h2></div>
      <dl>${[['行业',c.industry],['联系人',c.contact],['邮箱',c.email],['电话',c.phone]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v||'—')}</dd>`).join('')}</dl>
      <div class="row"><h3>关联商机</h3><span class="spacer"></span>${btn('deal','新建商机','add','','outline')}</div>
      ${deals.map(item=>`<div class="row taskrow">${btn('detail',item.title,'',item.id,'textlink')}<span class="spacer"></span>${money(item.amount)}${stageTag(item)}</div>`).join('')||'<p>还没有关联商机</p>'}
      <p role="alert"></p></div>`
  }else{
    const org=company(d.companyId),tasks=db.tasks.filter(t=>t.dealId===d.id)
    const history=[...db.notes,...db.events].filter(h=>h.dealId===d.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
    sheet.innerHTML=head+`<div class="inside"><button class="row org" data-act="client" data-id="${org.id}">${emblem(org)}${esc(org.name)}${icon('next',14)}</button>
      <h2>${esc(d.title)}</h2><div class="row"><strong class="cash">${money(d.amount)}</strong><div class="spacer"></div>
      <select id="stage" aria-label="变更商机阶段" class="${d.stage}">${options(stages,d.stage)}</select></div>
      <dl><dt>负责人</dt><dd>${esc(d.owner||'待分配')}</dd><dt>跟进日期</dt><dd class="${late(d)?'danger':''}">${d.dueDate||'未定'}</dd><dt>来源</dt><dd>${esc(d.source||'—')}</dd><dt>联系人</dt><dd>${esc([org.contact,org.phone||org.email].filter(Boolean).join(' · ')||'—')}</dd></dl>
      <div class="row"><h3>跟进任务</h3><span class="spacer"></span>${btn('task','添加任务','add','','outline')}</div>
      ${tasks.map(t=>taskRow(t,true)).join('')||'<p>暂无任务</p>'}
      <h3>跟进记录</h3><form id="note"><textarea name="body" placeholder="记录沟通结果或下一步安排…" required maxlength="5000" aria-label="跟进记录"></textarea>
      <div class="right"><button class="primary">保存记录</button></div></form><p role="alert"></p>
      ${history.map(h=>`<article><small>${formatTime(h.createdAt)} · ${db.notes.includes(h)?'笔记':'动态'}</small><div>${esc(h.body)}</div></article>`).join('')}</div>`
  }
  if(!sheet.open) sheet.showModal()
}
function edit(kind,id='',step=''){
  const record=db[kind].find(r=>r.id===id)||{}
  let fields='',name=''
  if(kind==='deals'){
    name='商机'
    const choices=db.companies.map(c=>[c.id,c.name])
    fields=input('商机名称','title',record.title,'required maxlength="160" placeholder="例如，品牌官网改版"',true)
      +field('关联客户',`<select name="companyId" ${choices.length?'required':''}>${opts([['','选择已有客户'],...choices,['+','＋ 新建客户']],record.companyId||activeCompany||(choices.length?'':'+'))}</select>`,true)
      +`<label class="wide" id="newCustomer" ${choices.length?'hidden':''}>新客户名称<input name="newName" maxlength="100" placeholder="输入客户名称" ${choices.length?'':'required'}></label>`
      +input('金额（元）','amount',record.amount??0,'type="number" min="0" step="0.01" required')
      +select('商机阶段','stage',Object.entries(stages),record.stage||step||'lead')
      +input('负责人','owner',record.owner??'林舟','maxlength="100"')
      +input('跟进日期','dueDate',record.dueDate,'type="date"')
      +input('商机来源','source',record.source,'maxlength="100" placeholder="例如，客户转介绍"',true)
  }else if(kind==='companies'){
    name='客户'
    fields=input('客户名称','name',record.name,'required maxlength="100"',true)
      +input('联系人','contact',record.contact,'maxlength="100"')+input('电话','phone',record.phone,'type="tel" maxlength="64"')
      +input('邮箱','email',record.email,'type="email" maxlength="254"',true)+input('行业','industry',record.industry,'maxlength="100"')
      +input('标识颜色','color',record.color||'#4f55e9','type="color"')
  }else{
    if(!db.deals.length)return toast('请先新建一笔商机')
    name='任务'
    fields=input('任务内容','title',record.title,'required maxlength="240"',true)
      +select('关联商机','dealId',db.deals.map(d=>[d.id,d.title]),record.dealId||detail,true)
      +input('到期日期','dueDate',record.dueDate??localDay(),'type="date"',true)
  }
  const title=(id?'编辑':'新建')+name
  editor.innerHTML=`<form id="record"><div class="row"><h2>${title}</h2><div class="spacer"></div>${small('cancel','关闭编辑','close')}</div>
    <div class="formgrid">${fields}</div><p role="alert"></p><div class="right">${btn('cancel','取消','','','outline')}<button class="primary">保存${name}</button></div></form>`
  const form=$('#record')
  if(kind==='deals')form.elements.companyId.onchange=()=>{
    const show=form.elements.companyId.value==='+'
    $('#newCustomer').hidden=!show; form.elements.newName.required=show
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(busy)return
    const values=Object.fromEntries(new FormData(form))
    if(id)values.version=record.version
    if(kind==='deals'){
      if(values.companyId==='+'){
        values.newCompanyName=values.newName
        delete values.companyId
      }
      delete values.newName
      values.amount=Number(values.amount)
    }
    await write(kind+(id?'/'+id:''),id?'PATCH':'POST',values,name+'已保存',()=>{
      if(!id&&kind==='deals'){
        term=''; owner='';rule='all'
        if(values.stage==='lost')includeLost=true
        detail=db.deals[0].id; activeCompany='';drawSheet()
      }
    })
  }
  editor.showModal()
  form.querySelector('input')?.focus()
}
function confirmAction(prompt,description,action){
  editor.innerHTML=`<form id="confirm"><h2>${esc(prompt)}</h2><p>${esc(description)}</p><p role="alert"></p>
  <div class="right">${btn('cancel','取消','','','outline')}<button class="dangerfill">确认操作</button></div></form>`
  $('#confirm').onsubmit=e=>{e.preventDefault();action()}
  editor.showModal()
}
function remove(kind,id){
  const x=db[kind].find(item=>item.id===id)
  confirmAction('确认删除“'+(x.title||x.name)+'”？',kind==='deals'?'这笔商机及其任务、笔记和动态将一同删除。':'此操作无法撤销。',()=>
    write(kind+'/'+id,'DELETE',{version:x.version},'已删除'))
}
function move(id,stage){
  const d=deal(id)
  if(!d||d.stage===stage)return
  return write('deals/'+id,'PATCH',{version:d.version,stage},'阶段已更新为'+stages[stage])
}
function download(){
  const data=page==='board'?rows():db.deals
  const text=asCSV([['商机','客户','阶段','金额（元）','负责人','跟进日期','来源'],...data.map(d=>[d.title,company(d.companyId).name,stages[d.stage],d.amount,d.owner,d.dueDate,d.source])])
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8;'}))
  a.download='FlowCRM-'+localDay()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
async function appointments(){
  editor.innerHTML=`<div class="row"><h2>从 Slotly 导入预约</h2><div class="spacer"></div>${small('cancel','关闭','close')}</div>
  <p>选择一条预约，创建或更新客户的商机和会谈任务。改期与取消后，在这里手动更新。均为北京时间。</p>
  <div id="schedule">读取本机预约中…</div><p role="alert"></p>`
  editor.showModal()
  const target=$('#schedule')
  try {
    const slots=await request('appointments')
    target.innerHTML=slots.map(b=>`<div class="queue row">
    <div><strong>${esc(b.name)} · ${esc(b.title)}</strong><small>${esc(b.at)} · ${b.status==='cancelled'?'已取消':'已确认'}</small></div>
    <span class="spacer"></span>${b.state==='已取消'?'':b.state==='已同步'?btn('linked','查看商机','',b.dealId,'outline'):btn('syncBooking',b.state,'',b.id,'primary')}</div>`).join('')||'<p>暂无预约。请先在 Slotly 选择时间并提交一条测试预约。</p>'
  }catch(e){target.textContent=e.message}
}
async function syncBooking(id){
  busy=true
  try{
    const result=await request('appointments','POST',{id})
    db=result.state
    editor.close();draw();actions.detail(result.dealId)
  }catch(e){editor.querySelector('[role=alert]').textContent=e.message}
  finally{busy=false}
}
const actions={
  appointments,syncBooking,
  linked:async id=>{editor.close();db=await request();draw();actions.detail(id)},
  menu:()=>menu(!$('main').inert),
  go,shortcut:id=>go('board',id),
  view:id=>{view=id;render()},taskMode:id=>{taskMode=id;render()},
  detail:id=>{detail=id;activeCompany='';drawSheet();sheet.scrollTop=0},
  client:id=>{detail='';activeCompany=id;drawSheet();sheet.scrollTop=0},
  closeSheet:()=>sheet.close(),cancel:()=>editor.close(),
  deal:k=>edit('deals','',k),company:()=>edit('companies'),task:()=>edit('tasks'),
  editCompany:id=>edit('companies',id),editDeal:id=>edit('deals',id),editTask:id=>edit('tasks',id),
  deleteCompany:id=>remove('companies',id),deleteDeal:id=>remove('deals',id),deleteTask:id=>remove('tasks',id),
  reset:()=>confirmAction('重置工作区？','本地添加的全部记录将被删除，恢复为虚构的工作室示例数据。',()=>write('reset','POST',{},'已恢复示例数据',()=>go('board'))),
  export:download
}
sheet.onclose=()=>{detail='';activeCompany=''}
document.addEventListener('click',e=>{
  const btn=e.target.closest('button[data-act]')
  if(btn&&!busy&&$('main').inert&&btn.dataset.act!=='menu') menu(false)
  if(btn&&!busy) actions[btn.dataset.act]?.(btn.dataset.id||'')
  if([sheet,editor].includes(e.target)){
    const r=e.target.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()
  }
})
document.addEventListener('keydown',e=>{
  if($('main').inert){
    if(e.key==='Escape'){e.preventDefault();menu(false)}
    if(e.key==='Tab'){
      const first=nav.querySelector('button'), last=$('#mask')
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
    }
    return
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&$('#search')&&!editor.open&&!sheet.open){e.preventDefault();$('#search').select()}
})
document.addEventListener('input',e=>{if(e.target.id==='search'){term=e.target.value;render()}})
document.addEventListener('change',async e=>{
  const {id,value,checked,dataset}=e.target
  if(id==='stage'){await move(detail,value); if(deal(detail))e.target.value=deal(detail).stage;return}
  if(dataset.task){
    const t=db.tasks.find(item=>item.id===dataset.task)
    await write('tasks/'+t.id,'PATCH',{version:t.version,done:checked},checked?'任务已完成':'已恢复任务')
    if(e.target.isConnected)e.target.checked=t.done
    return
  }
  if(id==='lost')includeLost=checked
  else if(id==='sort')sort=value
  else if(id==='rule'){rule=value;draw();return}
  else if(id==='owner')owner=value
  else return
  render()
})
sheet.addEventListener('submit',event=>{
  event.preventDefault()
  const body=new FormData(event.target).get('body')
  write('notes','POST',{body,dealId:detail},'已保存跟进记录')
})
let dragId=''
content.ondragstart=e=>{
  const card=e.target.closest('.card')
  if(!card)return
  dragId=card.dataset.id;e.dataTransfer.setData('text/plain',dragId);e.dataTransfer.effectAllowed='move'
  card.classList.add('dragging')
}
function clearDrop(){content.querySelectorAll('.drop').forEach(el=>el.classList.remove('drop'))}
content.ondragover=e=>{
  const col=e.target.closest('.column')
  if(!col||!dragId)return
  e.preventDefault();clearDrop();col.classList.add('drop')
}
content.ondrop=e=>{
  e.preventDefault()
  const col=e.target.closest('.column')
  if(col&&dragId)move(dragId,col.dataset.stage)
  clearDrop()
}
content.ondragend=()=>{dragId='';clearDrop();$('.dragging')?.classList.remove('dragging')}
try{db=await request();draw()}catch(e){content.textContent='加载工作区失败。请确认本地服务器已启动后刷新。'+e.message}
