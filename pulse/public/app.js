import { $, $$, root, api, esc, icon, ib, format, artwork, badge, labels, header, dialog, confirmAction, share, toast } from './ui.js';
import { templates } from './templates.js';
import { editor } from './editor.js';
import { reports } from './reports.js';
import { respond } from './respond.js';

let filter='all', search='', layout='grid';
let viewed='', routeNumber=0, isDirty=()=>false, saveKey=null;
function newSurvey() {
  const box=dialog('新建问卷',`<div class="new-grid">
    ${templates.map((t,i)=>`<button class="template" data-t="${i}">${i?artwork(t.palette):`<div class="blank">${icon('plus',28)}</div>`}
      <strong>${esc(t.title || '空白问卷')}</strong></button>`).join('')}
    </div><p class="small muted">可随时更改标题、主题和题型。模板只复制问题，不含示例答卷。</p>
    <p id="createErr" class="error" role="alert"></p>`,'',true);
  const cards=$$('[data-t]',box);
  cards.forEach(btn=>btn.onclick = async()=>{
    cards.forEach(c=>c.disabled=true);
    try {
      const t=templates[btn.dataset.t];
      const data=await api('/api/surveys','POST',{content:t});
      if(!box.contains(btn) || !box.open) return;
      box.close();
      location.hash='#/edit/'+data.id;
    } catch(err) {
      $('#createErr').textContent=err.message;
      cards.forEach(c=>c.disabled=false);
    }
  });
}
const name = s => esc(s.title || '未命名问卷');
function card(s) {
  const url=s.active?'#/reports/'+s.id:'#/edit/'+s.id;
  return `<article class="survey" data-id="${s.id}">
    <a tabindex="-1" href="${url}" class="cover" aria-hidden="true">${artwork(s.palette)}</a>
    <div class="chipline">${badge(s)}${s.dirty?'<span class="flag">有草稿</span>':''}</div>
    <div class="cardhead">
      <h2 class="ellipsis"><a href="${url}" title="${name(s)}">${name(s)}</a></h2>
      <p class="small muted meta">${s.example?'<span>示例</span> · ':''}${s.questionCount} 道题 · ${format(s.updatedAt)} 更新</p>
    </div>
    <div class="cardfoot">
      ${s.active?`<a href="#/reports/${s.id}" class="report-link" aria-label="查看数据，${s.count} 份答卷">${icon('bars')}<b>${s.count}</b> 份答卷</a>`:'<span class="muted small">尚未发布</span>'}
      <div class="actions">
        <a class="icon" title="编辑问卷" aria-label="编辑问卷" href="#/edit/${s.id}">${icon('pen')}</a>
        ${s.status==='open'?ib('link','分享问卷','data-action="share"'):''}
        ${ib('more','更多操作','data-action="more" aria-expanded="false"')}
      </div>
    </div>
  </article>`;
}

function renderHome(items) {
  document.title='问卷工作台 · Pulse';
  const stats={all:items.length,open:0,draft:0,closed:0};
  let total=0;
  items.forEach(s=>{stats[s.status]++;total+=s.count;});
  root.innerHTML=header('',`<button class="btn bare" id="help">${icon('help')}使用指南</button>
    <div class="divide"></div><span class="local">${icon('db',16)}本地工作区</span>`)+`
    <main class="wrap home">
      <section class="headline"><div><h1>问卷工作台</h1><p class="muted">共 ${items.length} 份问卷，已收集 ${total} 份答卷</p></div>
        <button class="btn primary" id="create">${icon('plus',19)}新建问卷</button>
      </section>
      <section class="toolbar">
        <nav class="pills" aria-label="筛选问卷">${Object.entries({all:'全部',open:'回收中',draft:'草稿',closed:'已关闭'})
          .map(([k,v])=>`<button data-filter="${k}" aria-pressed="${filter===k}">${v}<b>${stats[k]}</b></button>`).join('')}</nav>
        <div class="tools"><label class="searchbox">${icon('search')}<input id="search" type="search" placeholder="搜索问卷" aria-label="搜索问卷" value="${esc(search)}"></label>
          <div class="views">${['grid','list'].map(k=>ib(k,k==='grid'?'网格视图':'列表视图',`data-view="${k}" aria-pressed="${layout===k}"`)).join('')}</div>
        </div>
      </section>
      <section id="surveys" aria-label="问卷列表"></section>
    </main>`;
  $('#help').onclick=()=>dialog('如何使用 Pulse？',`
    <h3>从模板开始</h3><p>新建一份问卷，在编辑器里选择题型、拖动排序并预览。保存草稿只更新编辑稿，点击发布后答题页才会更新。</p>
    <h3>分享和填写</h3><p>点击链接图标，在本机新标签页填写。预览不会入库。问卷菜单里可以停止回收，答卷会保留。</p>
    <h3>比较发版前后</h3><p>打开「产品体验追踪」并选择「版本对比」。系统会标记已改题、已删题与新增题，只计算同口径指标。</p>
    <p class="small muted">标有「示例」的问卷可能含模拟答卷。当前为单用户本机工作区，所有数据保存在本机 SQLite 数据库。</p>`);
  $('#create').onclick=newSurvey;
  const outline=$('#surveys');
  function draw() {
    const list=items.filter(s=>(filter==='all'||s.status===filter) &&
      (s.title||'未命名问卷').toLowerCase().includes(search.trim().toLowerCase()));
    outline.className = 'cards '+layout;
    outline.innerHTML=list.length ? list.map(card).join('') :
      `<div class="empty">${icon('card',36)}<h2>${items.length?'没有符合条件的问卷':'创建第一份问卷'}</h2>
      <button class="btn" id="clear">${items.length?'清除筛选':'新建问卷'}</button></div>`;
    if ($('#clear')) $('#clear').onclick=()=>{
      if (!items.length) return newSurvey();
      filter='all';search='';renderHome(items);
    };
  }
  draw();
  $('#search').oninput=e=>{search=e.target.value;draw();};
  for (const key of ['view','filter']) {
    const group=$$('button[data-'+key+']');
    group.forEach(btn=>btn.onclick=()=>{
      group.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
      if (key==='view') layout=btn.dataset.view;
      else filter=btn.dataset.filter;
      draw();
    });
  }
  outline.onclick=e=>{
    const btn=e.target.closest('[data-action]');
    if (!btn) return;
    const article=btn.closest('[data-id]');
    const s=items.find(x=>x.id===article.dataset.id);
    if (btn.dataset.action==='share') return share(s);
    if (btn.dataset.action==='more') {
      const existing=btn.getAttribute('aria-expanded')==='true';
      closeMenu();
      if (existing) return;
      const option = (key,iconName,label,danger=false) => `<button data-action="${key}" class="${danger?'red':''}">${icon(iconName,16)}${label}</button>`;
      article.insertAdjacentHTML('beforeend',`<div class="popup">
        ${s.active?`<a href="#/reports/${s.id}">${icon('bars',16)}查看数据</a>`:''}
        ${option('preview','eye','预览编辑稿')}
        ${option('duplicate','clone','复制为新问卷')}
        ${s.status==='open'?option('close','close','停止回收'):s.status==='closed'?option('reopen','open',s.dirty?'检查并重新发布':'重新开放'):''}
        ${s.count===0?option('delete','remove','删除问卷',true):''}
      </div>`);
      btn.setAttribute('aria-expanded','true');
      if(e.detail===0) article.querySelector('.popup > :first-child')?.focus();
      return;
    }
    closeMenu(true);
    const base='/api/surveys/'+s.id;
    const mutate=async(op)=>{
      await api(base+(op==='delete'?'':'/'+op),op==='delete'?'DELETE':'POST',{rev:s.rev});
      toast('操作已完成');
      await navigate();
    };
    switch(btn.dataset.action) {
      case 'preview': location.hash='#/preview/'+s.id;break;
      case 'duplicate':
        confirmAction('复制问卷','复制编辑稿为独立草稿，原有答卷留在当前问卷中。','创建副本',async()=>{
          const {content}=await api(base);
          content.title=(content.title||'未命名问卷').slice(0,74)+'（副本）';
          const copy=await api('/api/surveys','POST',{content});
          filter='all';search='';location.hash='#/edit/'+copy.id;
        });
        break;
      case 'close':confirmAction('停止回收？','链接将停止接收新回答，已收集的数据仍可查看。','停止回收',()=>mutate('close'),true);break;
      case 'reopen':
        if (s.dirty) location.hash='#/edit/'+s.id;
        else confirmAction('重新开放问卷？','将恢复原链接并继续收集当前版本的答卷。','重新开放',()=>mutate('publish'));
        break;
      case 'delete':confirmAction('删除这份问卷？','没有答卷的问卷可删除。删除操作无法撤销。','删除',()=>mutate('delete'),true);break;
    }
  };
}
function closeMenu(restore=false) {
  const button=$('[data-action="more"][aria-expanded="true"]');
  if(!button) return;
  $('.popup')?.remove();
  button.setAttribute('aria-expanded','false');
  if(restore) button.focus();
}
document.addEventListener('focusin',e=>{
  if(!e.target.closest('.popup,[data-action="more"][aria-expanded="true"]')) closeMenu();
});
document.addEventListener('click',e=>{if(!e.target.closest('[data-action="more"]'))closeMenu();});
window.addEventListener('keydown',e=>{
  if (e.key==='Escape')closeMenu(true);
  if (saveKey && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s' && !$('#modal').open) {
    e.preventDefault();saveKey();
  }
});
window.addEventListener('beforeunload',e=>{if(isDirty()){e.preventDefault();e.returnValue=true;}});
async function navigate() {
  if (isDirty() && !window.confirm('编辑稿尚未保存，确定离开吗？')) {
    history.replaceState(null,'',viewed);
    return;
  }
  const seq=++routeNumber;
  viewed=location.href;
  isDirty=()=>false;
  saveKey=null;
  if ($('#modal').open) $('#modal').close();
  window.scrollTo(0,0);
  root.innerHTML='<p class="loading">正在加载…</p>';
  const active=()=>seq===routeNumber;
  const slug=location.pathname.split('/s/')[1];
  try {
    if (slug) {
      const data=await api('/api/public/'+slug);
      if(active()) respond({...data,slug});
      return;
    }
    const [,view,id]=location.hash.split('/');
    if (!view) {
      const items=await api('/api/surveys');
      if(active())renderHome(items);
      return;
    }
    if(!/^[\w-]+$/.test(id || '')) throw new Error('地址无效');
    const survey=await api('/api/surveys/'+id);
    if(!active())return;
    if(view==='edit') {
      const state=editor(survey, active);
      isDirty=state.isDirty;
      saveKey=state.saveKey;
    } else if (view==='reports' && survey.active) {
      await reports(survey,active);
    } else if (view==='preview') {
      respond({content:survey.content,exit:()=>location.hash='#/'});
    } else throw new Error('页面不存在或问卷尚未发布。');
  } catch(err) {
    if(!active())return;
    root.innerHTML=`<main class="empty failure">${icon('card',40)}<h2>${esc(err.message)}</h2>
      ${slug?'':`<a href="#/" class="btn">回到工作台</a>`}<button id="retry" class="btn primary">重新加载</button></main>`;
    $('#retry').onclick=navigate;
  }
}
window.addEventListener('hashchange',navigate);
navigate();
