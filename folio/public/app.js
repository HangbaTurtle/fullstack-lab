import {blank,sample,newItem,newSection,validate,KINDS,DEFAULT_STYLE,LIMIT} from './model.js';
import {plainResume,compare} from './review.js';
import {SaveQueue} from './sync.js';
import {compose,rescale} from './paper.js';
import {h,when,button,tool,content,styling,timeline,library,review,matching} from './view.js';
import {icon} from './icons.js';

const $=selector=>document.querySelector(selector);
const $$=selector=>[...document.querySelectorAll(selector)];
const modal=$('#dialog'), body=$('#body'), viewport=$('#viewport');
const mobile=matchMedia('(max-width: 830px)');
const base='/api/resumes';
const draftKey='folio.working.v1';
const storage={
  raw(key){try{return sessionStorage.getItem(key);}catch{return null;}},
  get(key){try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}},
  set(key,value){try{sessionStorage.setItem(key,JSON.stringify(value));}catch{}},
  remove(key){try{sessionStorage.removeItem(key);}catch{}}
};
const queue=new SaveQueue(async(id,version,doc)=>{
  validate(doc);
  const path=base+'/'+id;
  try {return await request(path,'PUT',{version,document:doc});}
  catch(error) {
    // A lost response can follow a successful commit. Never replay the PUT blindly.
    if(error.status && error.status<500) throw error;
    const current=await request(path).catch(err=>{
      if(err.status===404) throw err;
      throw error;
    });
    if(current.id===id && current.version===version+1 &&
       JSON.stringify(current.document)===JSON.stringify(doc)) return current;
    if(current.version!==version) throw Object.assign(new Error('保存结果与当前版本不一致'),{status:409});
    throw error;
  }
},syncStatus);
const state={
  panel:'content',expanded:new Set(['identity']),terms:'',
  undo:[],redo:[],inputKey:null,inputTime:0,zoom:0,scale:1,
  preview:false,rows:[],loading:false,blocked:false,layoutError:false
};
const doc=()=>queue.row.document;
let toastTimer, frame, screenGeneration=0, inspected=null;
const captions={content:'简历内容',style:'版式设计',library:'我的简历',history:'历史版本',inspect:'简历检查'};
$$('i[data-icon]').forEach(i=>{i.innerHTML=icon(i.dataset.icon);});

async function request(url,method='GET',data) {
  let res;
  try {
    res=await fetch(url,{method,...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
  } catch {throw new Error('本地服务未连接，请检查启动窗口');}
  const result=await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error||'请求失败'),{status:res.status});
  return result;
}

function toast(message) {
  const el=$('#toast');
  el.textContent=message;
  el.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{el.hidden=true;},3200);
}
function warn(error) {
  const message=error.message||'操作未完成';
  if (modal.open) $('#modal-warning').textContent=message;
  else toast(message);
}

function syncStatus() {
  const status=$('#save-state');
  const banner=$('#alert');
  const failure=queue.failure;
  const row=queue.row;
  if(queue.dirty) storage.set(draftKey,{id:row.id,version:row.version,document:doc()});
  else storage.remove(draftKey);
  status.disabled=!row.id;
  status.className=failure?'error':'';
  const caption=!row.id?'暂无简历':failure?'保存失败':queue.flight?'保存中':queue.dirty?'待保存':'已保存';
  status.innerHTML=icon(failure?'alert':'saved')+'<span>'+caption+'</span>';
  status.setAttribute('aria-label',caption+'，点击立即保存');
  status.title=caption+(row.id?' · 本机 SQLite · v'+row.version:'');
  $('#title').textContent=doc()?.title || '我的简历';
  banner.hidden=!failure;
  if(failure) {
    banner.innerHTML=`<span>${h(failure.message)}。未保存的编辑仍在当前窗口。</span>`+
      (queue.conflict?button('fork','保留为副本','','primary')+button('reload','放弃本地改动'):
      button('save','重试'))+button('backup','导出 JSON');
  }
  $$('[data-act=undo]').forEach(b=>b.disabled=!state.undo.length);
  $$('[data-act=redo]').forEach(b=>b.disabled=!state.redo.length);
  $$('[data-act=print],[data-act=rename]').forEach(b=>b.disabled=!row.id);
  $$('[data-panel]').forEach(b=>b.disabled=!row.id && b.dataset.panel!=='library');
}

function paint() {
  cancelAnimationFrame(frame);
  if(!doc()) {
    $('#pages').innerHTML='<div class="blank-canvas">'+icon('paper')+'<h2>写一份新的简历</h2>'+button('new','新建简历','plus','primary')+'</div>';
    $('#count').textContent='0 页';
    return;
  }
  try {
    const count=compose(doc());
    $('#count').textContent=count+' 页';
    state.scale=rescale(state.zoom)||state.scale;
    state.layoutError=false;
  } catch(e) {
    $('#measure').replaceChildren();
    $('#pages').textContent=e.message;
    state.layoutError=true;
    toast('请调整内容后再导出');
  }
}
function schedulePaint() {
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(paint);
}
function setPreview(on) {
  state.preview=on;
  document.body.classList.toggle('preview-only',on);
  $('#switch').innerHTML=icon(on?'edit':'eye')+(on?'编辑':'预览');
  const control=$('[data-act=focus]');
  control.innerHTML=icon(on?'shrink':'expand');
  control.setAttribute('aria-label',on?'退出预览':'仅预览');
  state.scale=rescale(state.zoom)||state.scale;
}
new ResizeObserver(()=>{state.scale=rescale(state.zoom)||state.scale;}).observe(viewport);
mobile.addEventListener('change',()=>setPreview(false));

function display(row,announce=false,recovery=null) {
  if (row) validate(row.document);
  queue.bind(row||{id:null,version:0,document:null});
  state.expanded=new Set(['identity']);
  state.undo=[];state.redo=[];state.inputKey=null;
  state.terms='';state.zoom=0;
  storage.set('folio.selected',row?.id);
  if(recovery) {
    if(recovery==='stale') queue.failure=Object.assign(new Error('旧稿与当前版本不一致'),{status:409});
    queue.touch();
  } else syncStatus();
  viewport.scrollTo(0,0);
  setPreview(false);
  paint();
  showPanel(row?'content':'library');
  if(announce) toast('已打开 '+row.document.title);
}

function parseDraft(raw) {
  const draft=JSON.parse(raw);
  if(typeof draft?.id!=='string' || !/^[a-f0-9-]{36}$/.test(draft.id) ||
     !Number.isSafeInteger(draft.version) || draft.version<1) throw new Error('暂存信息不完整');
  validate(draft.document);
  return draft;
}
async function boot(restore=true) {
  const raw=restore ? storage.raw(draftKey) : null;
  let draft;
  if(raw!==null) {
    try {draft=parseDraft(raw);}
    catch {throw new Error('暂存内容无法自动载入，请先下载原文并检查格式或字数');}
  }
  const list=await request(base);
  const last=draft?.id||storage.get('folio.selected');
  const id=list.some(x=>x.id===last)?last:list[0]?.id;
  const row=id?await request(base+'/'+id):null;
  if(draft && (draft.id!==row?.id || JSON.stringify(draft.document)!==JSON.stringify(row.document))) {
    const stale=draft.id!==row?.id || draft.version!==row.version;
    display(draft,false,stale?'stale':'resume');
    toast('恢复了当前标签页的未保存内容');
    return;
  }
  display(row);
}

// Do not run clean-state cleanup before a successful load or an explicit discard.
async function initialize(restore=true) {
  try {
    await critical(()=>boot(restore));
    state.blocked=false;
  } catch(error) {
    state.blocked=true;
    const raw=storage.raw(draftKey);
    const status=$('#save-state');
    status.disabled=true;
    status.innerHTML='载入失败';
    $('#title').textContent='尚未打开简历';
    body.innerHTML='<p>'+h(error.message)+'</p>'+button('retryBoot','重新载入','','primary');
    if(raw!==null) {
      body.innerHTML+='<p class="tip">当前标签页仍有暂存内容。请先下载到私人目录，文件可能含个人信息和隐藏模块。</p>'+
        button('rescue','下载暂存内容','download')+button('discardDraft','放弃暂存并载入本机版');
    }
  }
}

function panelHead() {
  let action='';
  if(state.panel==='content') action=button('collapse',state.expanded.size?'全部折叠':'全部展开','','text');
  if(state.panel==='style') action=button('default','恢复默认','','text');
  if(state.panel==='library' && doc()) action=button('duplicate','复制当前','copy','text');
  if(state.panel==='history') action=button('history','刷新','','text');
  $('#head').innerHTML='<h2>'+captions[state.panel]+'</h2>'+action;
}
async function showPanel(name,keepScroll=false) {
  const stamp=++screenGeneration;
  const top=keepScroll?body.scrollTop:0;
  state.panel=name;
  $$('[data-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===name)));
  panelHead();
  try {
    if(name==='content') body.innerHTML=content(doc(),state.expanded);
    if(name==='style') body.innerHTML=styling(doc());
    if(name==='inspect') body.innerHTML=review(doc(),state.terms);
    if (name==='library'||name==='history') {
      body.textContent='读取中…';
      if(queue.dirty) await queue.flush();
      if(stamp!==screenGeneration) return;
      const rows=await request(name==='library'?base:base+'/'+queue.row.id+'/history');
      if(stamp!==screenGeneration) return;
      if(name==='library') {
        state.rows=rows;
        body.innerHTML=library(rows,queue.row.id);
      } else body.innerHTML=timeline(rows,queue.row);
    }
    body.scrollTop=top;
  } catch(err) {
    if(stamp===screenGeneration) body.innerHTML='<p>'+h(err.message)+'</p>'+button('refresh','重新读取');
  }
}
function toBlock(key,field=null) {
  const [idx,index]=key.split('-');
  state.expanded.add(idx);
  setPreview(false);
  showPanel('content');
  const row=index===undefined?$('#block-'+idx):$('#item-'+idx+'-'+index);
  if(row) {
    const input=field?row.querySelector('[data-field="'+field+'"]'):row.querySelector('input,textarea');
    row.scrollIntoView({block:'nearest'});
    if(field && input) input.scrollIntoView({block:'center'});
    input?.focus({preventScroll:true});
  }
}

function snapshot(key) {
  const now=Date.now();
  if(!key || state.inputKey!==key || now-state.inputTime>850) {
    state.undo.push(structuredClone(doc()));
    if(state.undo.length>60) state.undo.shift();
  }
  state.inputTime=now;
  state.inputKey=key;
  state.redo=[];
}
function change(fn,redraw=true,key=null) {
  snapshot(key);
  fn(doc());
  queue.touch();
  schedulePaint();
  if(redraw) showPanel(state.panel,true);
}
function travel(backward) {
  const source=backward?state.undo:state.redo, target=backward?state.redo:state.undo;
  if(!source.length) return;
  const previous=document.activeElement;
  const activePath=previous?.dataset?.field;
  const cursor=previous?.selectionStart;
  target.push(doc());
  queue.row.document=source.pop();
  state.inputKey=null;
  queue.touch();
  schedulePaint();
  showPanel(state.panel,true);
  if(activePath) {
    const field=body.querySelector('[data-field="'+activePath+'"]');
    field?.focus({preventScroll:true});
    if(field && typeof cursor==='number') field.setSelectionRange(cursor,cursor);
  }
}

body.addEventListener('input',event=>{
  const input=event.target;
  if(input.id==='terms') {
    state.terms=input.value;
    $('#matches').innerHTML=matching(doc(),state.terms);
    return;
  }
  const key=input.dataset.field;
  if(!key || state.loading) return;
  const parts=key.split('.');
  const field=parts.pop();
  const obj=parts.reduce((cur,k)=>cur[k],doc());
  const value=input.type==='range'?Number(input.value):input.value;
  if (obj[field]===value) return;
  change(()=>{obj[field]=value;},false,key);
  if(input.type==='range') $('output[data-for='+field+']').textContent=value+input.dataset.unit;
  if(field==='title') $('#block-'+parts[1]+' .block-title span').textContent=value||KINDS[obj.kind][0];
  if(field==='color') $$('.theme').forEach(n=>n.style.setProperty('--pick',value));
});
body.addEventListener('change',event=>{
  if(event.target.type==='color') showPanel('style',true);
});


function openDialog(title,markup,footer='') {
  modal.innerHTML=`<div class="dialog-title"><h2 id="modal-title">${h(title)}</h2>${tool('close','关闭','close')}</div>
    <div class="dialog-body">${markup}</div><p id="modal-warning" role="alert"></p>
    ${footer?`<div class="dialog-actions">${footer}</div>`:''}`;
  if(!modal.open) modal.showModal();
  modal.querySelector('input')?.select();
}
function confirmAction(title,text,action,label,attr='') {
  openDialog(title,'<p>'+h(text)+'</p>',button('close','取消')+button(action,label,'','danger',attr));
}

function fileName(title) {
  const sanitized=title.replace(/[<>:"/\\|?*\r\n]/g,'').trim();
  return sanitized||'Folio';
}
function download(text,name,type) {
  const url=URL.createObjectURL(new Blob([text],{type}));
  const a=document.createElement('a');
  a.download=name;
  a.href=url;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function rescueDraft() {
  const raw=storage.raw(draftKey);
  if(raw===null) return;
  let draft;
  try {draft=parseDraft(raw);}
  catch {download(raw,'Folio-暂存原文.txt','text/plain');return;}
  download(JSON.stringify(draft.document,null,2),'Folio-暂存.json','application/json');
}
function exportJSON(demo=false) {
  if(!doc()) return;
  const copy=structuredClone(doc());
  if(demo) {
    copy.title='Folio 展示稿';
    Object.assign(copy.identity,{name:'示例候选人',phone:'',email:'',city:'',website:''});
    copy.sections=copy.sections.filter(section=>!section.hidden);
  }
  try {validate(copy);}
  catch(error) {
    if(demo) throw error;
    download(JSON.stringify(copy,null,2),'Folio-待修复.txt','text/plain');
    modal.close();
    toast('已导出原文，修复格式或字数后才能导入');
    return;
  }
  download(JSON.stringify(copy,null,2),fileName(copy.title)+'.json','application/json');
  modal.close();
}
function printPDF() {
  modal.close();
  paint();
  if (state.layoutError) return;
  document.title=fileName(doc().title);
  window.print();
}
window.addEventListener('afterprint',()=>{document.title='Folio · 简历工坊';});

async function create(document,skipCurrent=false) {
  validate(document);
  if (!skipCurrent) await queue.flush();
  const row=await request(base,'POST',{document});
  modal.close();
  display(row,true);
}
function duplicate(document,suffix=' · 副本') {
  const copy=structuredClone(document);
  copy.title=copy.title.slice(0,80-suffix.length).toWellFormed()+suffix;
  return copy;
}
function assignTitle() {
  const title=$('#name').value.trim();
  if(!title) throw new Error('请输入简历名称');
  return title;
}
function nameDialog(rename=false) {
  openDialog(rename?'修改简历名称':'新建简历',
    `<label class="field">名称<input id="name" type="text" maxlength="80" autocomplete="off" value="${h(rename?doc().title:'未命名简历')}"></label>`,
    button('close','取消')+button(rename?'renameNow':'newNow',rename?'保存':'创建','','primary'));
}
function options() {
  const actions=(doc()?[
    ['rename','重命名','edit'],['duplicate','创建副本','copy'],['backup','完整备份 JSON（含隐藏模块）','download'],
    ['backupDemo','导出展示稿 JSON','download'],
    ['text','查看可提取的纯文本','file'],['print','打印或另存为 PDF','paper']
  ]:[]).concat([['new','新建简历','plus'],['import','导入 Folio JSON','import'],['help','快捷键与帮助','help']]);
  openDialog('简历操作','<div class="options">'+actions.map(([k,title,symbol])=>button(k,title,symbol,'menu-item')).join('')+'</div>'+
    (doc()?'<p class="tip">展示稿替换标题和姓名，移除联系方式、城市与隐藏模块。请逐项核对岗位、简介和可见经历，正文仍可能含个人信息。</p>':''));
}

function help() {
  openDialog('使用 Folio',`<div class="help">
    <h3>编辑与预览</h3><p>点击右侧简历中的任意模块，左侧会定位到对应条目。标题栏可重命名这份简历。隐藏的模块不会打印，完整备份会保留这些模块。</p>
    <h3>保存与恢复</h3><p>编辑会保存到本机数据库。打开「版本」对比旧稿，恢复时会创建新副本。离开前确认状态为已保存。</p>
    <h3>导出与迁移</h3><p>选择「导出 PDF」后，在浏览器打印窗口选择另存为 PDF、A4、缩放 100%、无边距，关闭页眉页脚并启用背景图形。完整备份包含联系方式和隐藏模块。展示稿仅清理部分字段，分享前仍需审核正文。两种 JSON 均可导入为新简历，不带历史。</p>
    <h3>快捷键</h3><p>Ctrl + S 保存　Ctrl + P 打印<br>Ctrl + Z 撤销　Ctrl + Shift + Z 重做<br>Esc 关闭窗口或退出全屏预览</p>
    <p class="tip">示例简历中的人物、公司与业绩均为虚构。请用真实经历替换。</p></div>`);
}

function swap(arr,i,delta) {
  const to=i+delta;
  if(i<0 || i>=arr.length || to<0 || to>=arr.length) return;
  [arr[i],arr[to]]=[arr[to],arr[i]];
}

async function critical(fn) {
  if(state.loading) return;
  state.loading=true;
  $('#workspace').inert=true;
  try {return await fn();}
  finally {state.loading=false;$('#workspace').inert=false;}
}

$('#json').addEventListener('change',async event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(!file || state.blocked) return;
  try {
    await critical(async()=>{
      if(file.size>LIMIT) throw new Error('文件超过 256 KiB');
      let value;
      try {
        const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        value=JSON.parse(text);
      } catch {throw new Error('无法读取文件，请检查 UTF-8 编码及 JSON 格式');}
      await create(value);
    });
  } catch(e){warn(e);}
});

async function action(act,attrs={}) {
  if(state.loading) return;
  const i=Number(attrs.idx), j=Number(attrs.item), delta=Number(attrs.delta);
  const idx=attrs.idx;
  const section=doc()?.sections[i];
  const attr=`data-idx="${i}" data-item="${j}"`;
  switch(act) {
    case 'close': modal.close();break;
    case 'options': options();break;
    case 'help': help();break;
    case 'refresh': await showPanel(state.panel);break;
    case 'locate': toBlock(attrs.key,attrs.path);break;
    case 'library': case 'history':
      setPreview(false);await showPanel(act);break;
    case 'save':
      await queue.flush();toast('已保存到本机 · v'+queue.row.version);break;
    case 'undo': travel(true);break;
    case 'redo': travel(false);break;
    case 'new': nameDialog();break;
    case 'rename': nameDialog(true);break;
    case 'renameNow': {
      const title=assignTitle();
      modal.close();
      if(title!==doc().title) change(d=>{d.title=title;},state.panel==='library'||state.panel==='history');
      break;
    }
    case 'newNow': await critical(()=>create(blank(assignTitle())));break;
    case 'duplicate': await critical(()=>create(duplicate(doc())));break;
    case 'fork': await critical(()=>create(duplicate(doc(),' · 本地编辑'),true));break;
    case 'example': await critical(()=>create(sample()));break;
    case 'open': await critical(async()=>{
      await queue.flush();
      display(await request(base+'/'+attrs.id));
    });break;
    case 'remove': {
      const row=state.rows.find(x=>x.id===attrs.id);
      confirmAction('删除这份简历？','将永久删除「'+row.title+'」和它的历史版本。','removeNow','确认删除',
        `data-id="${row.id}" data-version="${row.version}"`);
      break;
    }
    case 'removeNow': await critical(async()=>{
      await queue.flush();
      await request(base+'/'+attrs.id,'DELETE',{version:Number(attrs.version)});
      modal.close();
      if(attrs.id===queue.row.id) {
        await boot(false);
      } else await showPanel('library',true);
      toast('简历已删除');
    });break;
    case 'reload':
      confirmAction('放弃本地编辑？','未保存内容将丢失。建议先保留副本或导出 JSON。','reloadNow','载入服务端版本');break;
    case 'reloadNow': await critical(async()=>{
      await boot(false);modal.close();
    });break;
    case 'compare': {
      const currentId=queue.row.id;
      const row=await request(base+'/'+queue.row.id+'/history/'+attrs.version);
      if(currentId!==queue.row.id || state.panel!=='history') break;
      inspected=row;
      const differences=compare(row.document,doc());
      openDialog('版本 v'+row.version+' 与当前稿',
       `<p>${when(row.changed)} · ${h(row.document.title)}</p>
        <ul class="changes">${differences.length?differences.map(line=>'<li>'+h(line)+'</li>').join(''):'<li>两份简历内容相同</li>'}</ul>
        <details><summary>查看旧稿正文</summary><pre>${h(plainResume(row.document))}</pre></details>
        <p class="tip">恢复将新建副本，当前稿与历史记录都会保留。</p>`,
       button('close','关闭')+button('restore','恢复为副本','copy','primary'));
      break;
    }
    case 'restore': await critical(()=>create(duplicate(inspected.document,' · 版本 '+inspected.version)));break;
    case 'import': modal.close();$('#json').click();break;
    case 'backup': exportJSON();break;
    case 'backupDemo': exportJSON(true);break;
    case 'text': openDialog('简历纯文本','<pre>'+h(plainResume(doc())||'暂无正文')+'</pre>');break;
    case 'print':
      if(!plainResume(doc()).trim()) throw new Error('请先填写简历内容');
      printPDF();break;
    case 'fold': {
      if(state.expanded.has(idx)) state.expanded.delete(idx);
      else state.expanded.add(idx);
      showPanel('content',true);
      const node=$('#block-'+idx+' .block-label');
      if(node.getBoundingClientRect().top<body.getBoundingClientRect().top ||
         node.getBoundingClientRect().top>body.getBoundingClientRect().bottom-120)
         node.scrollIntoView({block:'start'});
      break;
    }
    case 'collapse':
      if(state.expanded.size) state.expanded.clear();
      else state.expanded=new Set(['identity',...doc().sections.map((_,n)=>String(n))]);
      showPanel('content');break;
    case 'addSection':
      openDialog('添加模块','<div class="options">'+Object.entries(KINDS).map(([kind,[title]])=>
        button('appendSection',title,kind,'menu-item',`data-kind="${kind}"`)).join('')+'</div>');break;
    case 'appendSection': {
      modal.close();
      const n=doc().sections.length;
      change(d=>d.sections.push(newSection(attrs.kind)),false);
      toBlock(String(n));
      break;
    }
    case 'shift': {
      const a=state.expanded.has(idx),b=state.expanded.has(String(i+delta));
      state.expanded[a?'add':'delete'](String(i+delta));
      state.expanded[b?'add':'delete'](idx);
      change(d=>swap(d.sections,i,delta));
      $('#block-'+(i+delta)+' .block-label').scrollIntoView({block:'nearest'});
      break;
    }
    case 'hide': change(()=>section.hidden=!section.hidden);break;
    case 'eraseSection':
      confirmAction('删除模块？','将移除模块「'+(section.title||KINDS[section.kind][0])+'」中的全部条目。','eraseSectionNow','删除模块',attr);break;
    case 'eraseSectionNow':
      modal.close();
      state.expanded=new Set([...state.expanded].filter(k=>k!==idx).map(k=>Number(k)>i?String(Number(k)-1):k));
      change(d=>d.sections.splice(i,1));break;
    case 'addItem':
      change(()=>section.items.push(newItem()),false);
      toBlock(i+'-'+(section.items.length-1));break;
    case 'eraseItem':
      confirmAction('删除这条经历？','删除后可以通过顶部的撤销按钮找回。','eraseItemNow','删除条目',attr);break;
    case 'eraseItemNow':
      modal.close();
      change(()=>section.items.splice(j,1));break;
    case 'moveItem':
      change(()=>swap(section.items,j,delta));
      $('#item-'+i+'-'+(j+delta)).scrollIntoView({block:'nearest'});break;
    case 'theme': change(d=>d.style.theme=attrs.theme);break;
    case 'swatch': change(d=>d.style.color=attrs.color);break;
    case 'default': change(d=>d.style={...DEFAULT_STYLE});break;
    case 'smaller':case 'bigger':case 'width':case 'fit': {
      state.zoom=act==='fit'?Math.max(.15,Math.min(1,(viewport.clientHeight-35)/1123,(viewport.clientWidth-35)/794)):
        act==='width'?0:Math.min(1.7,Math.max(.2,state.scale+(act==='bigger'?.1:-.1)));
      state.scale=rescale(state.zoom)||state.scale;
      if(act==='fit') viewport.scrollTop=0;
      break;
    }
    case 'focus': case 'toggle':
      setPreview(!state.preview);
      if(state.preview) viewport.focus();
      break;
  }
}

document.addEventListener('click',event=>{
  const target=event.target.closest('button');
  if(state.loading) return;
  if(state.blocked) {
    const act=target?.dataset.act;
    if(act==='rescue') rescueDraft();
    if(act==='retryBoot') initialize();
    if(act==='discardDraft' && window.confirm('载入成功后将清除当前暂存。确认已另存或不再需要？')) initialize(false);
    return;
  }
  if(target?.dataset.panel) {
    setPreview(false);showPanel(target.dataset.panel);return;
  }
  if(target?.dataset.act) {action(target.dataset.act,target.dataset).catch(warn);return;}
  const block=event.target.closest('#pages [data-select]');
  if(block && !window.getSelection()?.toString()) toBlock(block.dataset.select);
});

document.addEventListener('keydown',event=>{
  if(event.isComposing || state.loading) return;
  if(modal.open) {
    if(event.key==='Enter' && event.target.id==='name') {
      event.preventDefault();$('.dialog-actions .primary').click();
    }
    return;
  }
  if(event.key==='Escape' && state.preview) {
    setPreview(false);
    $(mobile.matches?'#switch':'[data-act=focus]').focus();
    return;
  }
  if(!doc() || !(event.ctrlKey||event.metaKey)) return;
  const key=event.key.toLowerCase();
  if(event.target.id==='terms' && ['z','y'].includes(key)) return;
  const act=({s:'save',p:'print',z:event.shiftKey?'redo':'undo',y:'redo'})[key];
  if(act){event.preventDefault();action(act).catch(warn);}
});
window.addEventListener('beforeunload',e=>{
  if(queue.dirty){e.preventDefault();e.returnValue=true;}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && queue.dirty) queue.flush().catch(()=>{});
});

await initialize();
