import { $, $$, root, api, esc, icon, brand, palette, artwork } from './ui.js';
import { choice, validateForm, answerValue, visibleIds } from './schema.js';

export function answerControls(q, value, preview = false) {
  const disabled=preview?'disabled':'';
  if (choice(q.type)) {
    const multi=q.type==='multi';
    return `<div class="options">${q.options.map((label,i)=>{
      const checked=multi?value?.includes(label) : value === label;
      return `<label class="option">
        <input type="${multi?'checkbox':'radio'}" name="answer" ${disabled} value="${i}" ${checked?'checked':''}>
        <span>${esc(label||'空白选项')}</span></label>`;
    }).join('')}</div>`;
  }
  if (q.type==='text') return `<textarea rows="5" maxlength="2000" name="answer" aria-label="你的回答" placeholder="在这里写下你的想法…" ${disabled}>${esc(value)}</textarea>
    <p class="small muted end" id="length">${value?.length || 0} / 2000</p>`;
  const stars=q.type==='rating';
  const scale=stars?[1,2,3,4,5]:Array.from({length:11},(_,i)=>i);
  return `<div class="scale ${stars?'stars':'nps'}">
    ${scale.map(n=>`<label class="score ${stars && value>=n?'lit':''}">
      <input name="answer" type="radio" value="${n}" aria-label="${n} ${stars?'星':'分'}" ${disabled} ${n===value?'checked':''}>
      ${stars?icon('rating',34):n}</label>`).join('')}
    </div><div class="pair small muted"><span>${stars?'很不满意':'完全不会'}</span><span>${stars?'非常满意':'一定会'}</span></div>`;
}

export function respond({ content, slug, version, exit }) {
  const preview=Boolean(exit);
  try { content=validateForm(content); }
  catch(err) {
    if (!preview)throw err;
    root.innerHTML=`<div class="empty failure"><h2>暂时无法预览</h2><p>${esc(err.message)}</p><button class="btn" id="exit">退出预览</button></div>`;
    $('#exit').onclick=exit;
    return;
  }
  const token=crypto.randomUUID();
  const answers={};
  const qs=content.questions;
  function route() {
    const visible=visibleIds(qs,answers);
    for(const id of Object.keys(answers))if(!visible.has(id))delete answers[id];
    return qs.filter(q=>visible.has(q.id));
  }
  let step=0;
  document.title=content.title+' · Pulse';
  root.innerHTML=`<main class="fill" style="${palette(content.palette)}">
    ${preview?`<div class="previewline"><span>预览模式 · 回答不会保存</span><button class="btn" id="exit">退出预览</button></div>`:''}
    <div class="sheet"><div class="answer-cover">${artwork(content.palette)}</div>
      <div id="panel" aria-live="polite"></div>
    </div>
    <div class="made">${brand}</div>
    </main>`;
  if(preview)$('#exit').onclick=exit;
  const panel=$('#panel');
  const focus=()=>{
    $('h1',panel)?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  };
  function thanks() {
    panel.innerHTML=`<div class="thanks"><div class="check">${icon('check',32)}</div>
      <h1 tabindex="-1">${preview?'预览完成':'已提交'}</h1>
      <p>${esc(content.thanks || '感谢你的回答！')}</p>
      ${preview?'<button id="repeat" class="btn">重新预览</button>':''}</div>`;
    if (preview) $('#repeat').onclick=()=>{step=0;Object.keys(answers).forEach(k=>delete answers[k]);draw();};
    focus();
  }
  function draw() {
    const q=qs[step];
    let path=route();
    const position=path.indexOf(q)+1;
    const nextLabel=()=>position===path.length?(preview?'完成预览':'提交答卷'):'下一题';
    panel.innerHTML=`<div class="intro"><strong>${esc(content.title)}</strong><span id="progress">${position} / ${path.length}</span></div>
      <div class="track"><i style="width:${position*100/path.length}%"></i></div>
      ${step===0 && content.description?`<p class="lead">${esc(content.description)}</p>`:''}
      <form><h1 tabindex="-1" id="prompt">${esc(q.prompt)}<small>${q.required?'必填':'选填'}</small></h1>
        ${q.hint?`<p class="lead">${esc(q.hint)}</p>`:''}
        <div id="controls" role="group" aria-labelledby="prompt">${answerControls(q,answers[q.id])}</div>
        <p class="error" role="alert"></p>
        <div class="pair step-actions">
          ${step>0?'<button class="btn" type="button" id="back">上一题</button>':'<span></span>'}
          <div class="actions">
            ${!q.required?'<button class="btn bare" type="button" id="skip">跳过</button>':''}
            <button class="btn primary" type="submit" id="next">${nextLabel()}</button>
          </div>
        </div>
      </form>`;
    const form=$('form',panel);
    if(step>0)$('#back').onclick=()=>{step=qs.indexOf(path[position-2]);draw();};
    const error=$('.error',form);
    form.oninput=e=>{
      const target=e.target;
      if (target.name!=='answer') return;
      error.textContent='';
      if (q.type==='multi') answers[q.id]=$$('input:checked',form).map(el=>q.options[+el.value]);
      if (q.type==='single') answers[q.id]=q.options[+target.value];
      if (q.type==='text') {
        answers[q.id]=target.value;
        $('#length').textContent=target.value.length+' / 2000';
      }
      if (q.type==='nps'||q.type==='rating') answers[q.id]=Number(target.value);
      if (q.type==='rating') {
        $$('.score',form).forEach((item,i)=>item.classList.toggle('lit',i<answers[q.id]));
        path=route();
        $('#progress').textContent=position+' / '+path.length;
        $('.track i',panel).style.width=position*100/path.length+'%';
        $('#next').textContent=nextLabel();
      }
    };
    async function advance() {
      try {
        const value=answerValue(q,answers[q.id],step,position);
        if(value===undefined) delete answers[q.id];
        else answers[q.id]=value;
        path=route();
        if (position<path.length) { step=qs.indexOf(path[position]); draw(); return; }
        if(!preview) {
          $$('button,input,textarea',form).forEach(el=>el.disabled=true);
          $('#next').textContent='提交中…';
          await api('/api/public/'+slug,'POST',{token,version,answers});
        }
        thanks();
      } catch(err) {
        error.textContent=err.message;
        if ([409,410].includes(err.status)) {
          const reload=document.createElement('button');
          reload.type='button';reload.className='btn';reload.textContent='重新加载';
          reload.onclick=()=>location.reload();
          error.append(document.createElement('br'),reload);
        } else {
          $$('button,input,textarea',form).forEach(el=>el.disabled=false);
          $('#next').textContent=nextLabel();
          if(Number.isInteger(err.index) && path.includes(qs[err.index]) && err.index!==step) {
            step=err.index;draw();$('.error',panel).textContent=err.message;
          }
        }
      }
    }
    form.onsubmit=e=>{e.preventDefault();return advance();};
    if(!q.required)$('#skip').onclick=()=>{
      delete answers[q.id];$('#controls').innerHTML=answerControls(q);advance();
    };
    focus();
  }
  draw();
}
