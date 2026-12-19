import { $, $$, root, api, esc, icon, ib, badge, header, artwork, palette, uid, toast, dialog, confirmAction, share } from './ui.js';
import { TYPES, choice, PALETTES, validateForm } from './schema.js';
import { question } from './templates.js';
import { respond, answerControls } from './respond.js';

function formFields(form) {
  return `<div class="section-title"><span class="lighticon">${icon('tune')}</span><h2>问卷设置</h2></div>
    <label class="field">问卷标题<input data-field="title" maxlength="80" placeholder="为问卷取个名字" value="${esc(form.title)}"></label>
    <label class="field">问卷简介<textarea data-field="description" rows="3" maxlength="360" placeholder="介绍调研目的和预计耗时">${esc(form.description)}</textarea></label>
    <div class="field">主题色<div class="swatches">${Object.entries(PALETTES).map(([k,p])=>`
      <button class="swatch" data-palette="${k}" aria-label="${p[0]}" title="${p[0]}" aria-pressed="${k===form.palette}" style="background:${p[1]}">${k===form.palette?icon('check'):''}</button>`).join('')}</div></div>
    <label class="field">提交后显示<textarea data-field="thanks" maxlength="200" rows="2" placeholder="谢谢你的回答！">${esc(form.thanks)}</textarea></label>`;
}
function questionFields(q,i,questions) {
  const count=questions.length;
  const sources=questions.slice(0,i).map((item,n)=>({item,n})).filter(({item})=>item.type==='rating');
  return `<div class="pair qtitle">
      <div class="section-title"><span class="lighticon">${i+1}</span><h2>编辑问题</h2></div>
      <div class="actions">
        ${ib('up','上移',`data-act="up" ${i===0?'disabled':''}`)}
        ${ib('down','下移',`data-act="down" ${i+1===count?'disabled':''}`)}
        ${ib('clone','复制此题',`data-act="clone" ${count>=30?'disabled':''}`)}
        ${ib('remove','删除此题','data-act="delete"')}
      </div>
    </div>
    <div class="types">${Object.keys(TYPES).map(type=>`<button data-type="${type}" aria-pressed="${type===q.type}">${icon(type)}${TYPES[type]}</button>`).join('')}</div>
    <label class="field">题目<textarea data-field="prompt" rows="2" maxlength="160" placeholder="想向受访者了解什么？">${esc(q.prompt)}</textarea></label>
    <label class="field">题目说明<input data-field="hint" maxlength="200" value="${esc(q.hint)}" placeholder="选填，例如「可多选」"></label>
    ${choice(q.type)?`<div class="field">答案选项
      ${q.options.map((value,n)=>`<div class="option-edit">
        <span class="muted">${icon(q.type,17)}</span>
        <input maxlength="60" aria-label="选项 ${n+1}" data-option="${n}" value="${esc(value)}" placeholder="选项 ${n+1}">
        ${ib('up','选项上移',`data-rise="${n}" ${n===0?'disabled':''}`)}
        ${ib('remove','删除选项',`data-drop="${n}" ${q.options.length<=2?'disabled':''}`)}
      </div>`).join('')}
      <button class="btn bare accent add-option" data-act="option" ${q.options.length>=12?'disabled':''}>${icon('plus',16)}添加选项</button></div>`:
      `<div class="note">${q.type==='rating'?'1 至 5 星。统计每个分值的分布和平均评分。':q.type==='nps'?'0 至 10 分。9 至 10 分为推荐者，7 至 8 分为中立者，0 至 6 分为贬损者。':'每份回答最多输入 2,000 个字符。'}</div>`}
    ${sources.length?`<label class="field">显示条件<select id="branch-source">
      <option value="">始终显示</option>
      ${sources.map(({item,n})=>`<option value="${item.id}" ${q.showIf?.source===item.id?'selected':''}>第 ${n+1} 题 · ${esc(item.prompt||'未命名评分')}</option>`).join('')}
    </select></label>
    ${q.showIf?`<label class="field">前题评分低于<select id="branch-limit">
      ${[2,3,4,5].map(n=>`<option value="${n}" ${n===q.showIf.below?'selected':''}>${n} 星</option>`).join('')}
    </select></label><p class="note">前题未答或达到阈值时跳过本题。必填要求只在本题显示时生效。</p>`:''}`:''}
    <label class="required"><input type="checkbox" data-field="required" ${q.required?'checked':''}><span></span>本题必填</label>`;
}

export function editor(survey,active) {
  let s=survey, form=structuredClone(s.content), current=-1, preview=false, saving=false, dragFrom=null;
  const endpoint='/api/surveys/'+s.id;
  const dirty=()=>JSON.stringify(s.content)!==JSON.stringify(form);
  const saveKey=()=>{if (!preview && dirty() && !saving) save();};
  function labelState() {
    const unsaved=dirty();
    $('#save').disabled=!unsaved || saving;
    $('#publish').disabled=saving || (!unsaved && s.status==='open' && !s.dirty);
    $('#saved').textContent=saving?'正在保存…':unsaved?'未保存':s.dirty?'有未发布的更改':'已保存';
    $('#saved').classList.toggle('accent',unsaved);
    $('#title').textContent=form.title.trim()||'未命名问卷';
    const item=$('.outline-item[aria-pressed="true"] .q-label');
    if (item) item.textContent=form.questions[current]?.prompt.trim()||'未命名问题';
  }
  function live() {
    const q=form.questions[current];
    const mini=$('#mini');
    mini.style.cssText=palette(form.palette);
    mini.innerHTML=`<div class="mini-cover">${artwork(form.palette)}</div>
      <div class="mini-content"><p class="tiny-intro ellipsis">${esc(form.title||'未命名问卷')}</p>
      ${q?`<h3>${esc(q.prompt||'未命名问题')}${q.required?' <span class="asterisk">*</span>':''}</h3>
        <p class="muted small">${esc(q.hint)}</p>
        <div class="mini-controls" inert>${answerControls(q,null,true)}</div>`:
      `<p class="lead">${esc(form.description||'问卷简介将显示在这里。')}</p>
       <div class="fake-btn">共 ${form.questions.length} 题</div><div class="mini-end"><small>提交后</small>
       <p>${esc(form.thanks||'谢谢你的回答！')}</p></div>`}</div>`;
  }
  function draw() {
    document.title=(form.title||'未命名问卷')+' · 编辑 · Pulse';
    preview=false;
    const qs=form.questions;
    const q=qs[current];
    root.innerHTML=header('编辑问卷',`<span class="small muted" id="saved"></span>
      ${s.active?`<a class="btn bare js-results" href="#/reports/${s.id}">${icon('bars')}数据</a>`:''}
      <button class="btn" id="preview">${icon('eye')}预览</button>
      <button class="btn" id="save">保存草稿</button>
      <button class="btn primary" id="publish">${s.status==='closed'?'重新发布':s.active?'发布更新':'发布'}</button>`,true)+`
      <main class="editor">
        <nav class="outline" aria-label="题目导航">
          <div class="ed-name"><h2 id="title"></h2><div class="line">${badge(s)}
            ${s.status==='open'?`<button class="small textlink" id="share">${icon('link',15)}分享 V${s.active}</button>`:''}</div></div>
          <div class="questions"><button class="setup" data-current="-1" aria-pressed="${!q}">${icon('tune')}问卷设置</button>
            <div class="hintline">问题 · ${qs.length}</div>
            ${qs.map((item,i)=>`<button class="outline-item" draggable="true" data-current="${i}" aria-pressed="${i===current}">
              <span class="grip">${icon('drag',15)}</span><span class="num">${i+1}</span>
              <span class="q-label ellipsis">${item.showIf?'↳ ':''}${esc(item.prompt||'未命名问题')}</span>${icon(item.type,15)}</button>`).join('')}
          </div>
          <button class="btn add-question" id="add" ${qs.length>=30?'disabled':''}>${icon('plus',17)}添加问题</button>
          <p class="small muted reorder-help">拖动题目可调整顺序</p>
        </nav>
        <div class="editing">
          <section class="paper">${q?questionFields(q,current,qs):formFields(form)}</section>
          ${!q?`<button id="toQuestion" class="btn primary">${qs.length?'编辑第一题':'添加第一题'}</button>`:''}
        </div>
        <aside class="live"><div class="pair"><h3>实时预览</h3><span class="small muted">${q?`第 ${current+1} 题`:'问卷信息'}</span></div>
          <div id="mini"></div>
          <button class="btn bare" id="livePreview">${icon('eye')}试填整份问卷</button></aside>
      </main>`;
    labelState();live();
    $('#save').onclick=saveKey;
    $('#preview').onclick=$('#livePreview').onclick=tryPreview;
    $('#publish').onclick=tryPublish;
    if ($('#share')) $('#share').onclick=()=>share(s);
    $('#add').onclick=showAdd;
    if ($('#toQuestion')) $('#toQuestion').onclick=()=>{if(qs.length){current=0;draw();}else showAdd();};
    $$('[data-current]').forEach(el=>el.onclick=()=>{if(!saving){current=+el.dataset.current;draw();}});
    const selected=$('[data-current][aria-pressed=true]');
    selected?.scrollIntoView({block:'nearest',inline:'nearest'});
    $$('.outline-item').forEach(el=>{
      el.ondragstart=e=>{
        dragFrom=Number(el.dataset.current);
        e.dataTransfer.setData('text/plain',String(dragFrom));
        e.dataTransfer.effectAllowed='move';
      };
      el.ondragend=()=>{dragFrom=null;$$('.target').forEach(x=>x.classList.remove('target'));};
      el.ondragover=e=>{if(dragFrom!==null){e.preventDefault();el.classList.add('target');}};
      el.ondragleave=()=>el.classList.remove('target');
      el.ondrop=e=>{
        e.preventDefault();
        if(dragFrom===null||saving)return;
        move(dragFrom,+el.dataset.current);dragFrom=null;
      };
    });
    const hasChildren=()=>qs.some(item=>item.showIf?.source===q.id);
    const warning='请先解除或更改引用这道评分题的显示条件。';
    $('.paper').onchange=e=>{
      const {id,value}=e.target;
      if(saving || !q)return;
      if(id==='branch-source'){
        if(value)q.showIf={source:value,below:q.showIf?.below??3};
        else delete q.showIf;
        draw();$('#branch-source').focus();
      }else if(id==='branch-limit'){
        q.showIf.below=Number(value);labelState();
      }
    };
    $('.paper').oninput=e=>{
      const target=e.target;
      if (target.dataset.field) {
        (q||form)[target.dataset.field]=target.type==='checkbox'?target.checked:target.value;
      } else if (target.hasAttribute('data-option')) q.options[+target.dataset.option]=target.value;
      labelState();live();
    };
    $('.paper').onclick=e=>{
      const btn=e.target.closest('button');
      if (!btn||saving)return;
      const d=btn.dataset;
      if(d.palette){form.palette=d.palette;draw();return;}
      if(d.type) {
        if(q.type===d.type)return;
        if(hasChildren())return toast(warning);
        const change=()=>{
          const old=choice(q.type);
          q.type=d.type;
          if(choice(q.type) && !old) q.options=['选项一','选项二'];
          if(!choice(q.type)) delete q.options;
          draw();
        };
        if(choice(q.type)&&!choice(d.type))confirmAction('切换题型？','切换后，编辑稿中的选项会清除，已发布的版本不受影响。','切换',change);
        else change();
        return;
      }
      if ('drop' in d) {q.options.splice(+d.drop,1);draw();return;}
      if ('rise' in d) {
        const from=Number(d.rise);q.options.splice(from-1,0,q.options.splice(from,1)[0]);draw();return;
      }
      switch(d.act){
        case 'option':q.options.push('');draw();$('[data-option="'+(q.options.length-1)+'"]').focus();break;
        case 'up':move(current,current-1); break;
        case 'down':move(current,current+1);break;
        case 'clone':qs.splice(current+1,0,{...structuredClone(q),id:uid()});current++;draw();break;
        case 'delete':
          if(hasChildren())return toast(warning);
          confirmAction('删除这道题？','编辑稿会移除此题。已有版本的答卷仍会保留。','删除',()=>{
          qs.splice(current,1);current=Math.min(current,qs.length-1);draw();
        },true);break;
      }
    };
  }
  function showAdd() {
    if (saving||form.questions.length>=30)return;
    const box=dialog('选择题型',`<div class="pick-type">${Object.entries(TYPES).map(([k,label])=>
      `<button class="btn" data-new="${k}">${icon(k)}${label}</button>`).join('')}</div>`);
    $$('[data-new]',box).forEach(btn=>btn.onclick=()=>{
      current=current<0?form.questions.length:current+1;
      form.questions.splice(current,0,question(uid(),btn.dataset.new));
      box.close();draw();$('[data-field="prompt"]').focus();
    });
  }
  function move(from,to) {
    const qs=form.questions;
    if(to<0||to>=qs.length)return;
    const order=qs.slice();
    order.splice(to,0,order.splice(from,1)[0]);
    if(order.some((item,i)=>item.showIf && !order.slice(0,i).some(q=>q.id===item.showIf.source))){
      toast('追问必须排在它引用的评分题之后。');return;
    }
    form.questions=order;
    current=to;draw();
  }
  function valid() {
    try { validateForm(form);return true; }
    catch (err) {
      if(Number.isInteger(err.index)) {current=err.index;draw();}
      toast(err.message);
      return false;
    }
  }
  function tryPreview() {
    if (saving||!valid())return;
    preview=true;
    respond({content:form,exit:()=>{draw();window.scrollTo(0,0);}});
  }
  function tryPublish() {
    if(saving||!valid())return;
    confirmAction('发布问卷？',s.active?
      '将用当前编辑稿更新原链接。内容发生变化时会创建新版本，旧答卷仍按原版本统计。':
      '发布后可在本机分享链接，受访者提交的回答会保存到本地数据库。','确认发布',()=>save(true));
  }
  async function save(publish=false) {
    if (saving)return;
    saving=true;labelState();
    const page=$('.editor');
    page.inert=true;
    try {
      const next=await api(endpoint+(publish?'/publish':''),publish?'POST':'PATCH',{rev:s.rev,content:form});
      if(!active())return;
      s=next;form=structuredClone(s.content);
      saving=false;
      draw();
      if(publish)share(s);
      else toast('草稿已保存');
    } catch(err) {
      if(!active())return;
      saving=false;
      page.inert=false;
      labelState();
      if(err.status===409) {
        confirmAction('草稿已被其他页面更新','为了保留你的修改，可将当前编辑稿另存为独立问卷。原有答卷不会复制。','另存副本',async()=>{
          const copy=await api('/api/surveys','POST',{content:form});
          s.content=form;location.hash='#/edit/'+copy.id;
        });
      } else if(publish)throw err;
      else toast(err.message);
    }
  }
  draw();
  return {isDirty:dirty,saveKey};
}
