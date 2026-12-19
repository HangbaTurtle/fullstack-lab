import { count, pct, local, date, deviceColor, donut, drawTrend, channelReport } from './charts.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shapes = {
  home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  links:'M9.5 14.5l5-5M7.6 9.5 5.4 11.7a4.8 4.8 0 0 0 6.8 6.8l2.2-2.2M9.6 7.7l2.2-2.2a4.8 4.8 0 1 1 6.8 6.8l-2.2 2.2',
  groups:'M12 3v5m-8 5v-3h16v3M1.5 15h5v5h-5zM17.5 15h5v5h-5zM9.5 15h5v5h-5zM12 10v3',
  logs:'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', plus:'M5 12h14M12 5v14',
  copy:'M8 8h12v13H8zM4 16V3h11', refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  close:'M6 6l12 12M6 18 18 6', edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  search:'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  pause:'M8 5v14M16 5v14', play:'M6 4l13 8L6 20z', trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  bolt:'M14 3 5 14h6l-1 7 9-11h-6z', target:'M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l9-9m-5 0h5v5',
  book:'M3 4h7a2 2 0 0 1 2 2v14a3 3 0 0 0-3-3H3zM21 4h-7a2 2 0 0 0-2 2v14a3 3 0 0 1 3-3h6z',
  cube:'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  clock:'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l3 2',
  user:'M12 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8M4 21a8 7 0 1 1 16 0',
  userlinks:'M4 3h16v18H4zM8 8h8M8 12h8M8 16h5',
  click:'M5 4l5 16 3-7 7-3zM14 14l6 6',
  history:'M2 6v6h6M2 12a10 10 0 1 1 3 7M12 7v5l3 2'
};
const icon = (name,size=17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="${shapes[name]}"/></svg>`;
const action = (name,id,title,symbol=name) => `<button type="button" class="square bare" title="${title}" aria-label="${title}" data-action="${name}" data-id="${id}">${icon(symbol)}</button>`;
const blank = (title,body) => `<div class="blank">${icon('links',26)}<b>${title}</b><span>${body}</span></div>`;
const tabs = {home:'访问概览',links:'全部短链',groups:'渠道对比',logs:'访问记录'};
const getView = () => Object.hasOwn(tabs,location.hash.slice(1)) ? location.hash.slice(1) : 'home';
const state = {view:getView(),days:7,scope:'all',excludeBots:false,link:null,page:1,term:'',status:'all',data:null};
const fullUrl = l => location.origin+'/s/'+l.code;
const findLink = id => state.data?.links.find(l => l.id===Number(id));
const status = l => l.expiresAt && l.expiresAt <= Date.now() ? '已过期' : l.active ? '生效中' : '已暂停';
const pill = l => `<span class="pill" data-state="${status(l)}">${status(l)}</span>`;
const titleOf = l => esc(l.title)+(l.channel? ' · '+esc(l.channel) : '');
const dialog = $('#modal');
let timer, requestId=0, chosenCampaign='';
function toast(text) {
  $('#toast').textContent=text;
  $('#toast').hidden=false; clearTimeout(timer);
  timer=setTimeout(()=>$('#toast').hidden=true,3000);
}
async function api(path,method='GET',body) {
  const res=await fetch(path,method==='GET'?{}:{method,headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const result=await res.json();
  if(!res.ok) throw Object.assign(new Error(result.error || '请求失败'),{status:res.status});
  return result;
}

$('#tabs').innerHTML=Object.entries(tabs).map(([key,title])=>`<a href="#${key}">${icon(key,18)}${title}</a>`).join('');
$('#csv').innerHTML=icon('export')+'<span>导出 CSV</span>';
$('#create').innerHTML=icon('plus')+'新建短链';
$('[data-action=refresh]').innerHTML=icon('refresh');

const observer = new ResizeObserver(entries => {
  for(const {target} of entries) if(target.isConnected && state.data) drawTrend(target,state.data);
});
const params = () => new URLSearchParams({days:state.days,scope:state.scope,excludeBots:state.excludeBots?1:0,...(state.link ? {link:state.link}:{})});

function go(view,link=null) {
  state.link=link;
  state.page=1;
  if (location.hash!=='#'+view) history.pushState({},'', '#'+view);
  state.view=view;
  window.scrollTo(0,0);
  return refresh();
}
window.addEventListener('hashchange',()=>{
  state.view=getView();state.link=null;state.page=1;
  refresh();
});
document.addEventListener('visibilitychange',()=> {
  if(!document.hidden && !dialog.open && !['INPUT','SELECT'].includes(document.activeElement.tagName)) refresh();
});
async function refresh() {
  const id=++requestId;
  const {view,page}=state;
  const query=params();
  $('#excludeBots').checked=state.excludeBots;
  $('#scope').value=state.scope;
  $('#csv').removeAttribute('href');
  $('#csv').setAttribute('aria-disabled','true');
  $('#view').inert=true;
  $('#title').textContent=tabs[view];
  document.title=tabs[view]+' · Orbit';
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('current',a.hash==='#'+view));
  document.querySelectorAll('[data-days]').forEach(b=>{
    b.classList.toggle('active',Number(b.dataset.days)===state.days);
    b.setAttribute('aria-pressed',String(Number(b.dataset.days)===state.days));
  });
  $('#view').setAttribute('aria-busy','true');
  try {
    const [data,log]=await Promise.all([
      api('/api/summary?'+query),
      view==='logs'?api('/api/visits?'+query+'&page='+page):null
    ]);
    if(id!==requestId) return;
    state.data=data;
    observer.disconnect();
    $('#caption').innerHTML=`${date(data.start).slice(5,10).replace('-','/')} – ${date(data.now).slice(5,10).replace('-','/')} · 北京时间 <span>${data.scope==='live'?'仅实测访问':'含 '+count(data.demoTotal)+' 次演示访问'}</span>`;
    $('#scopebar').innerHTML=state.link ? `<div class="focusbar">${icon('links')}<b>${titleOf(findLink(state.link))}</b> /s/${findLink(state.link).code} <button class="bare small" data-action="clear">全部短链 ${icon('close',14)}</button></div>`:'';
    $('#view').innerHTML=view==='home'?overview(data):view==='links'?listPage():view==='groups'?groups(data):logs(log);
    if($('#trend')) observer.observe($('#trend'));
    if(view==='links') renderRows();
    if(view==='groups' && chosenCampaign) {
      const card=document.getElementById('group-'+chosenCampaign);
      if(card) card.scrollIntoView({block:'nearest'});
      chosenCampaign='';
    }
    $('#csv').href='/api/visits.csv?'+query;
    $('#csv').removeAttribute('aria-disabled');
  } catch (err) {
    if(id!==requestId) return;
    $('#caption').textContent='数据未更新 · 已暂停导出';
    if(err.status===404 && state.link){
      $('#scopebar').innerHTML='';
      $('#view').innerHTML=`<section class="panel">${blank('短链已不存在','当前筛选无法导出，请重新选择范围。')}<div class="center"><button data-action="clear">查看全部短链</button></div></section>`;
      return;
    }
    $('#scopebar').innerHTML='';
    $('#view').innerHTML=`<section class="panel">${blank('数据加载失败',esc(err.message))}<div class="center"><button data-action="refresh">重试</button></div></section>`;
  } finally {
    if(id===requestId){
      $('#view').removeAttribute('aria-busy');
      $('#view').inert=false;
    }
  }
}

function overview(d) {
  const {devices,total,priorTotal,sources}=d;
  const delta=total-priorTotal;
  const top=devices[0];
  const best=d.links.slice().sort((a,b)=>b.hits-a.hits).slice(0,5);
  const trendTitle = state.days===1?'与昨日全天相比':'与此前 '+state.days+' 天相比';
  return `<div class="grid">
    <section class="panel graph">
      <div class="row"><h2>访问次数</h2><div class="legend flex"><span>本期</span><span>上期</span></div></div>
      <div class="score flex"><strong>${count(total)}</strong>${priorTotal ? `<b class="delta ${delta<0?'negative':''}">${delta>0?'+':delta<0?'−':''}${pct(Math.abs(delta),priorTotal)}</b>`:''}<small>${trendTitle} · 上期 ${count(priorTotal)} 次</small></div>
      <div id="trend" tabindex="0" role="group" aria-label="访问趋势，左右键逐项查看，Home 到首项，End 到最新，Esc 隐藏"></div>
    </section>
    <section class="panel device">
      <div class="row"><h2>设备分布</h2><span class="muted">按请求分组</span></div>
      <div class="device-content">
        <div class="ring">${donut(devices,total)}<div><b>${top?pct(top.count,total):'—'}</b><small>${top?esc(top.label):'暂无访问'}</small></div></div>
        <div class="key">${devices.map(item=>`<div class="row"><span><i style="background:${deviceColor(item.label)}"></i>${esc(item.label)}</span><b>${count(item.count)}</b><small>${pct(item.count,total)}</small></div>`).join('')}</div>
      </div>
    </section>
    <section class="panel ranking">
      <div class="row"><h2>${state.link?'短链详情':'热门短链'}</h2><button class="bare small accent" data-action="${state.link?'logDetail':'all'}">${state.link?'查看访问记录':'管理全部短链'}</button></div>
      ${state.link?detail(findLink(state.link)):best.length?`<div class="ranks">${best.map(l=>`<div class="rank">${identity(l)}<div class="rankbar"><i style="width:${pct(l.hits,best[0].hits)}"></i></div><b>${count(l.hits)}</b>${action('copy',l.id,'复制短链')}</div>`).join('')}</div>`:
        blank('还没有短链','点击右上角的新建短链开始记录')}
    </section>
    <section class="panel sources">
      <div class="row"><h2>访问来源</h2><span class="muted">按来源域名</span></div>
      ${sources.length?`<div class="sourcesList">${sources.slice(0,6).map(s=>`<div class="source"><i style="width:${pct(s.count,sources[0].count)}"></i><span>${esc(s.label)}</span><b>${count(s.count)}</b></div>`).join('')}</div>`:
        blank('暂无来源','当前范围内没有访问记录')}
    </section>
  </div>`;
}
function identity(l) {
  const symbol=l.campaign?'groups':l.code==='ui-kit'?'cube':l.code==='notes'?'book':'links';
  return `<button type="button" class="item bare" data-action="detail" data-id="${l.id}" title="查看 ${titleOf(l)} 的访问数据">
    <span class="tile t${l.id%6}">${icon(symbol,18)}</span><span class="who"><strong>${titleOf(l)}</strong><small>/s/${l.code}</small></span></button>`;
}
function detail(l) {
  return `<div class="detail">${identity(l)}<div class="wrap">${esc(l.url)}</div>
    <div class="flex">${pill(l)}<span>${l.expiresAt?'失效于 '+date(l.expiresAt):'长期有效'}</span></div>
    <div class="flex"><button data-action="copy" data-id="${l.id}">${icon('copy')}复制短链</button>
    <button data-action="edit" data-id="${l.id}">${icon('edit')}编辑</button></div></div>`;
}
function listPage() {
  return `<section class="panel list">
    <div class="row listFilters">
      <label class="search">${icon('search')}<input type="search" id="search" value="${esc(state.term)}" placeholder="搜索标题、短码、渠道或目标地址" aria-label="搜索短链"></label>
      <select id="status" aria-label="按状态筛选">${['all','生效中','已暂停','已过期'].map(s=>`<option value="${s}" ${s===state.status?'selected':''}>${s==='all'?'全部状态':s}</option>`).join('')}</select>
    </div>
    <div id="rows"></div>
  </section>`;
}
function renderRows() {
  const q=state.term.toLowerCase().trim();
  const rows=state.data.links.filter(l=> (state.status==='all'||state.status===status(l)) &&
    [l.title,l.code,l.url,l.channel||'',l.campaign||''].some(v=>v.toLowerCase().includes(q)));
  $('#rows').innerHTML=rows.length?`<div class="linkRow headings"><span>短链 · ${rows.length} 条</span><span>目标地址</span><span>状态</span><span>本期访问</span><span>操作</span></div>`+
    rows.map(l=>`<div class="linkRow">
      ${identity(l)}
      <div class="destination"><span title="${esc(l.url)}">${esc(l.url)}</span><small>${l.sample?'示例短链 · ':''}${l.expiresAt?date(l.expiresAt)+' 失效':'长期有效'}</small></div>
      <div>${pill(l)}</div>
      <button class="bare number" data-action="detail" data-id="${l.id}" title="查看访问趋势">${count(l.hits)}</button>
      <div class="tableActions">${action('copy',l.id,'复制短链')}${action('edit',l.id,'编辑短链')}${action('switch',l.id,l.active?'暂停短链':'启用短链',l.active?'pause':'play')}${l.campaign?action('locate',l.id,'渠道对比','groups'):action('trash',l.id,'删除短链')}</div>
    </div>`).join(''):blank('未找到短链','修改筛选条件，或新建一条短链');
}
function groups(d) {
  const byCampaign=Map.groupBy(d.links.filter(l=>l.campaign), l=>l.campaign);
  const blocks=[...byCampaign.entries()].map(([name,links])=>{
    const n=links.reduce((sum,l)=>sum+l.hits,0);
    const demos=links.reduce((sum,l)=>sum+l.demoHits,0);
    const sort=links.sort((a,b)=>b.hits-a.hits||a.id-b.id);
    return `<section class="panel group" id="group-${name}">
      <div class="row"><h2>${esc(links[0].title)} <small>${name}</small></h2>
      <div class="flex groupTools"><button class="small" data-action="report" data-id="${links[0].id}">${icon('logs',15)}生成简报</button><button class="small" data-action="copyGroup" data-id="${links[0].id}">${icon('copy',15)}复制整组</button>${action('trashGroup',links[0].id,'删除整组','trash')}</div></div>
      <div class="url wrap">目标站点 · ${esc(new URL(links[0].url).host)} · 完整地址可在编辑时核对</div>
      <p class="groupTotal">共 <b>${count(n)}</b> 次访问${demos?'，其中 '+count(demos)+' 次为演示':''} · ${links.length} 个渠道</p>
      ${sort.map((l,i)=>`<div class="channel">
        <button class="bare who" data-action="detail" data-id="${l.id}"><b>${esc(l.channel)}</b><small>/s/${l.code}</small></button>
        <div class="rankbar"><i style="width:${pct(l.hits,n)};background:${['#5545db','#28af97','#eea34d','#7b9be1'][i%4]}"></i></div>
        <b>${count(l.hits)}</b><span>${pct(l.hits,n)}</span><div>${pill(l)}</div>
        <div class="tableActions">${action('copy',l.id,'复制渠道短链')}${action('edit',l.id,'修改有效期')}</div>
      </div>`).join('')}
    </section>`;
  });
  return `<section class="panel lab row">
    <div class="flex"><span class="tile">${icon('groups',24)}</span><div><h2>一份作品，多种渠道</h2><p>为同一目标分配不同短链，按入口统计点击占比。转发后仍计入原入口。</p></div></div>
    <button class="primary" data-action="group">${icon('plus')}创建渠道组</button>
  </section>`+(blocks.join('')||blank('暂无渠道组','创建后可在这里比较不同入口的访问次数'));
}
function logs(log) {
  const pages=Math.max(1,Math.ceil(log.total/log.size));
  return `<section class="panel list">
    <div class="row logTop"><h2>${count(log.total)} 次访问</h2>
      <select id="pick" aria-label="按短链筛选"><option value="">全部短链</option>${state.data.links.map(l=>`<option value="${l.id}" ${state.link===l.id?'selected':''}>${titleOf(l)} /s/${l.code}</option>`).join('')}</select>
    </div>
    ${log.entries.length ? `<div class="log headings"><span>访问时间</span><span>短链</span><span>来源</span><span>设备</span><span>类型</span></div>`+
    log.entries.map(e=>`<div class="log"><time>${local(e.at).slice(5).replace('T',' ')}:${new Date(e.at).toISOString().slice(17,19)}</time>
      <button class="bare plain" data-action="detail" data-id="${e.id}">/s/${e.code}</button><span title="${esc(e.source)}">${esc(e.source)}</span><span>${esc(e.device)}</span><span class="${e.demo?'muted':'real'}">${e.demo?'演示':'实测'}</span></div>`).join(''):blank('暂无访问记录','复制短链并在新标签页打开，再刷新数据')}
    <div class="row page"><button class="small" data-action="prev" ${log.page<2?'disabled':''}>上一页</button>
      ${log.page} / ${pages}<button class="small" data-action="next" ${log.page>=pages?'disabled':''}>下一页</button></div>
  </section>`;
}

function modal(title,content,submitText,onSubmit,danger=false) {
  dialog.innerHTML=`<form id="change">
    <div class="row"><h2 id="dialogTitle">${title}</h2>${action('close',0,'关闭')}</div>
    <div class="fields">${content}</div><div role="alert" class="error"></div>
    <div class="flex formTail"><button type="button" data-action="close">取消</button>
      <button class="${danger?'danger':'primary'}" type="submit">${submitText}</button></div></form>`;
  const form=$('#change');
  form.onsubmit=async e=>{
    e.preventDefault();
    const submit=form.querySelector('[type=submit]');
    if(submit.disabled)return;
    submit.disabled=true;
    dialog.querySelector('.error').textContent='';
    try {
      const complete=await onSubmit(Object.fromEntries(new FormData(form)));
      if (dialog.contains(form)) dialog.close();
      if(complete) await complete();
    } catch(err) {
      form.querySelector('.error').textContent=err.message;
    } finally {submit.disabled=false;}
  };
  dialog.showModal();
}

function editor(l,group=false) {
  const fixed=l?.campaign?'readonly':'';
  const title=l?'编辑短链':group?'创建渠道组':'新建短链';
  modal(title,`
    ${fixed?`<p>渠道组的目标和短码已锁定。当前渠道为「${esc(l.channel)}」。</p>`:''}
    <label>目标地址 <input type="url" required maxlength="2048" name="url" value="${esc(l?.url)}" placeholder="https://example.com/portfolio" ${fixed}></label>
    <label>标题 <input name="title" maxlength="90" placeholder="留空使用网站域名" value="${esc(l?.title)}" ${fixed}></label>
    <label>${group?'组名前缀':'自定义短码'}
      <div class="prefix"><span>${esc(location.host)}/s/</span><input name="code" maxlength="${group?44:48}" minlength="2" value="${esc(l?.code)}" placeholder="${group?'my-work':'留空自动生成'}" ${group||l?'required':''} ${fixed}></div>
      <small>使用英文字母、数字、短横线和下划线，自动转为小写。${l&&!fixed?'修改后旧短码将失效。':''}</small>
    </label>
    ${group?`<label>渠道名称 <input name="channels" required value="简历, 技术社区, 个人主页" maxlength="210">
       <small>用逗号分隔 2 至 8 个渠道，后缀依次为 -1、-2 等。</small></label><div id="codes"></div>`:''}
    <label>失效时间（北京时间）<input name="expires" type="datetime-local" value="${l?.expiresAt?local(l.expiresAt):''}"><small>不填则长期有效。</small></label>
    ${l? `<label class="flex inline"><input type="checkbox" name="active" ${l.active?'checked':''}>启用短链</label>`:''}
  `,l?'保存修改':group?'生成渠道短链':'创建短链',async f=>{
    const expiresAt=f.expires ? l?.expiresAt && local(l.expiresAt)===f.expires ? l.expiresAt : Date.parse(f.expires+':00+08:00') : null;
    const data={url:f.url.trim(),title:f.title.trim(),expiresAt};
    if(group) {
      const result=await api('/api/campaigns','POST',{...data,prefix:f.code.trim(),channels:f.channels.split(/[,，]/).map(s=>s.trim())});
      chosenCampaign=result[0].campaign;
      return ()=>{toast('已创建 '+result.length+' 条渠道短链');return go('groups');};
    }
    const result=await api(l?'/api/links/'+l.id:'/api/links',l?'PATCH':'POST',
      {...data,code:f.code.trim(),active:l?!!f.active:true,version:l?.version});
    if(l)return ()=>{toast('修改已保存');return refresh();};
    state.term='';state.status='all';
    return async ()=>{
      await go('links');
      copyDialog('短链创建成功',fullUrl(result));
    };
  });
  if(group) {
    const update=()=>{
      const {code,channels}=$('#change').elements;
      $('#codes').innerHTML=channels.value.split(/[,，]/).slice(0,8).map((item,i)=>
        `<div class="row"><span>${esc(item.trim())}</span><code>/s/${esc(code.value.toLowerCase().trim()||'my-work')}-${i+1}</code></div>`).join('');
    };
    $('#change').oninput=update;update();
  }
}

function removal(l,group=false) {
  const snapshot = state.data.links.filter(x=>x.campaign===l.campaign).sort((a,b)=>a.id-b.id).map(row=>row.id+':'+row.version).join(',');
  const label=group?'整组 '+l.campaign:'短链 /s/'+l.code;
  modal('删除确认',`<p>将永久删除${esc(label)}及对应的访问记录，删除后无法找回。</p>`,'确认删除',async()=>{
    await api(group?'/api/campaigns/'+l.campaign:'/api/links/'+l.id,'DELETE',group?{snapshot}:{version:l.version});
    return ()=>{toast('已删除');return refresh();};
  },true);
}

function copyDialog(title,text,renderReport) {
  dialog.innerHTML=`<div class="row"><h2 id="dialogTitle">${title}</h2>${action('close',0,'关闭')}</div>
    ${renderReport?'<p class="muted">默认按创建顺序显示入口编号。下方内容会原样复制，仍含统计时间和次数。</p><label class="bot-filter"><input type="checkbox" id="showNames">包含标题和渠道名称</label>':''}
    <textarea id="clip" rows="${text.includes('\n')?7:2}" readonly aria-label="可复制的内容">${esc(text)}</textarea>
    <div class="flex formTail"><button type="button" data-action="close">完成</button><button class="primary" id="copyNow">${icon('copy')}复制</button></div>`;
  dialog.showModal();
  $('#clip').select();
  if(renderReport)$('#showNames').onchange=e=>{
    text=renderReport(!e.target.checked);
    $('#clip').value=text;
    $('#copyNow').textContent='复制';
  };
  $('#copyNow').onclick=async()=>{
    try {await navigator.clipboard.writeText(text);$('#copyNow').textContent='已复制';}
    catch {$('#clip').select();$('#copyNow').textContent='请手动复制';}
  };
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text);toast('已复制到剪贴板'); }
  catch {copyDialog('请复制以下内容',text);}
}

document.addEventListener('click',async e=>{
  const tab=e.target.closest('nav a,.brand');
  if(tab && !e.metaKey && !e.ctrlKey) {e.preventDefault();return go(tab.hash.slice(1));}
  const b=e.target.closest('button');
  if(!b || b.disabled) return;
  if(b.dataset.days) {state.days=Number(b.dataset.days);state.page=1;return refresh();}
  const l=findLink(b.dataset.id);
  try {
    switch(b.dataset.action) {
      case 'refresh':return refresh();
      case 'new':return editor(null);
      case 'group':return editor(null,true);
      case 'edit':return editor(l);
      case 'detail':return go('home',l.id);
      case 'logDetail':return go('logs',state.link);
      case 'all':return go('links');
      case 'clear':return go(state.view);
      case 'copy':return copy(fullUrl(l));
      case 'report':{
        const snapshot=state.data;
        const render=redact=>channelReport(snapshot,l.campaign,{redact});
        return copyDialog('渠道简报',render(true),render);
      }
      case 'copyGroup':return copy(state.data.links.filter(x=>x.campaign===l.campaign).sort((a,b)=>a.id-b.id)
        .map(x=>x.channel+'  '+fullUrl(x)).join('\n'));
      case 'locate':chosenCampaign=l.campaign;return go('groups');
      case 'prev':state.page--;return refresh();
      case 'next':state.page++;return refresh();
      case 'switch':
        if(!l.active && status(l)==='已过期') return editor(l);
        b.disabled=true;
        await api('/api/links/'+l.id,'PATCH',{active:!l.active,version:l.version});
        toast(l.active?'短链已暂停':'短链已启用');
        return refresh();
      case 'trash':return removal(l);
      case 'trashGroup':return removal(l,true);
      case 'close':return dialog.close();
    }
  } catch(err) {toast(err.message);await refresh();}
});
document.addEventListener('input',e=>{
  if(e.target.id==='search'){state.term=e.target.value;renderRows();}
});
document.addEventListener('change',e=>{
  if(e.target.id==='excludeBots'){state.excludeBots=e.target.checked;state.page=1;return refresh();}
  if(e.target.id==='scope'){state.scope=e.target.value;state.page=1;return refresh();}
  if(e.target.id==='status'){state.status=e.target.value;renderRows();}
  if(e.target.id==='pick') return go('logs',Number(e.target.value)||null);
});
refresh();
