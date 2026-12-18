import {icon} from './icons.js';
import {KINDS, THEMES, FONTS, PERSON, ITEM, MAX_ITEMS, MAX_SECTIONS} from './model.js';
import {inspect,scanTerms,plainResume,active} from './review.js';

export const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const when=iso=>new Date(iso).toLocaleString('zh-CN',{hour12:false,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});

export function button(act,label,symbol='',kind='secondary',attr='') {
  return `<button type="button" class="${kind}" data-act="${act}" ${attr}>${symbol?icon(symbol):''}${h(label)}</button>`;
}
export function tool(act,label,symbol,attr='') {
  return button(act,'',symbol,'icon',`aria-label="${h(label)}" title="${h(label)}" ${attr}`);
}
function field(key,label,value,max,full=false,lines=0,placeholder='') {
  const shared=`data-field="${key}" maxlength="${max}" placeholder="${h(placeholder)}"`;
  return `<label class="field ${full?'wide':''}"><span>${label}</span>
  ${lines?`<textarea rows="${lines}" ${shared}>${h(value)}</textarea>`:`<input type="text" ${shared} value="${h(value)}">`}</label>`;
}
const part=(caption,symbol,index,expanded,right='',extra='')=>`<div class="block-label">
 <button class="block-title" type="button" data-act="fold" data-idx="${index}" aria-expanded="${expanded}">
 ${icon(symbol)}<span>${h(caption)}</span>${extra}</button>
 <div class="block-tools">${right}${tool('fold',expanded?'折叠':'展开',expanded?'up':'down',`data-idx="${index}"`)}</div>
 </div>`;

function identity(doc,open) {
  const p=doc.identity;
  return `<section class="editor-block" id="block-identity">
  ${part('个人信息','person','identity',open)}
  ${open ? `<div class="fields">
    ${field('identity.name','姓名',p.name,PERSON.name,false,0,'你的姓名')}
    ${field('identity.city','所在城市',p.city,PERSON.city,false,0,'如 杭州')}
    ${field('identity.role','意向岗位',p.role,PERSON.role,true,0,'如 全栈工程师')}
    ${field('identity.phone','联系电话',p.phone,PERSON.phone)}
    ${field('identity.email','电子邮箱',p.email,PERSON.email)}
    ${field('identity.website','个人主页',p.website,PERSON.website,true,0,'个人网站或作品链接')}
    ${field('identity.summary','个人简介',p.summary,PERSON.summary,true,4,'用两三句话介绍你的专业方向与优势')}
  </div>`:''}</section>`;
}

function moves(action,i,index,total,attrs='') {
  const attr=`data-idx="${i}" ${attrs}`;
  return tool(action,'上移','moveup',attr+' data-delta="-1" '+(index===0?'disabled':''))+
    tool(action,'下移','movedown',attr+' data-delta="1" '+(index===total-1?'disabled':''));
}

function editSection(section,i,total,open) {
  const tpl=KINDS[section.kind];
  const path='sections.'+i+'.';
  const attr='data-idx="'+i+'"';
  const tools=moves('shift',i,i,total)+tool('hide',section.hidden?'显示此模块':'隐藏此模块',section.hidden?'hide':'eye',attr);
  const label=part(section.title||tpl[0],section.kind,i,open,tools,
    `<small>${section.items.length}</small>`);
  const rows=open?section.items.map((item,j)=>{
    const key=path+'items.'+j+'.';
    const more=`data-item="${j}"`;
    return `<div class="entry" id="item-${i}-${j}">
     <div class="entry-head"><b>条目 ${j+1}</b><span class="spacer"></span>
      ${moves('moveItem',i,j,section.items.length,more)}${tool('eraseItem','删除条目','bin',attr+' '+more)}
     </div><div class="fields">
      ${field(key+'headline',tpl[2],item.headline,ITEM.headline,true)}
      ${field(key+'side',tpl[3],item.side,ITEM.side)}
      ${field(key+'period','时间',item.period,ITEM.period,false,0,'可选')}
      ${field(key+'detail','描述',item.detail,ITEM.detail,true,4,'可写清任务、行动和成果')}
     </div></div>`;
  }).join(''):'';
  return `<section class="editor-block ${section.hidden?'muted':''}" id="block-${i}">
    ${label}
    ${open?`<div class="section-main">
      ${section.hidden?'<p class="tip">此模块已隐藏，不会出现在 PDF 中。</p>':''}
      ${field(path+'title','模块名称',section.title,40,true,0,tpl[0])}
      ${rows}
      <div class="between">${button('addItem','添加条目','plus','text',attr+(section.items.length>=MAX_ITEMS?' disabled':''))}
       ${button('eraseSection','删除模块','','text warn',attr)}</div>
     </div>`:''}</section>`;
}

export function content(doc,expanded) {
  return identity(doc,expanded.has('identity'))+
    doc.sections.map((s,i)=>editSection(s,i,doc.sections.length,expanded.has(String(i)))).join('')+
    button('addSection','添加模块','plus','dashed',doc.sections.length>=MAX_SECTIONS?'disabled':'');
}

const colors=['#156755','#254983','#66468c','#8b3d4b','#a84b1d','#272b30'];
function slider(s,k,caption,unit,min,max,step=1) {
  return `<label class="slider">
    <div>${caption}<output data-for="${k}">${s[k]}${unit}</output></div>
    <input type="range" data-field="style.${k}" data-unit="${unit}" min="${min}" max="${max}" step="${step}" value="${s[k]}"></label>`;
}
export function styling(doc) {
  const s=doc.style;
  return `<h3>排版模板</h3>
  <div class="themes">${Object.entries(THEMES).map(([k,title])=>`<button class="theme ${k}" data-act="theme" data-theme="${k}" aria-pressed="${s.theme===k}" style="--pick:${s.color}">
    <span class="mini"><b></b><i></i><i></i><i></i></span>${title}</button>`).join('')}</div>
  <h3>主题色</h3>
  <div class="palette">${colors.map(c=>`<button aria-label="使用颜色 ${c}" title="${c}" style="--pick:${c}" data-act="swatch" data-color="${c}" aria-pressed="${s.color===c}">${s.color===c?icon('check'):''}</button>`).join('')}
    <label class="custom-color" title="自定义颜色">${icon('plus')}<input type="color" aria-label="自定义颜色" data-field="style.color" value="${s.color}"></label></div>
  <label class="select-label">正文字体<select data-field="style.font">${Object.entries(FONTS).map(([k,v])=>`<option value="${k}" ${k===s.font?'selected':''}>${v}</option>`).join('')}</select></label>
  ${slider(s,'size','正文字号',' px',12,18)}
  ${slider(s,'line','行距',' 倍',1.3,2.1,.01)}
  ${slider(s,'gap','模块间距',' px',10,36)}
  ${slider(s,'margin','页边距',' mm',10,24)}
  <p class="tip">文字越多，建议适当减小字号与行距。预览中的页数会自动更新。</p>`;
}

export function library(rows,currentId) {
  return `<div class="row lib-actions">${button('new','新建简历','plus','primary')}${button('import','导入 JSON','import')}</div>
    ${rows.map(row=>`<div class="lib-row ${row.id===currentId?'chosen':''}">
      <button class="lib-open" data-act="open" data-id="${row.id}">
        <span style="color:${row.color}">${icon('paper')}</span>
        <div><b>${h(row.title)}</b><small>${when(row.changed)} · v${row.version}</small></div>
      </button>
      ${tool('remove','删除 '+row.title,'bin',`data-id="${row.id}" data-version="${row.version}"`)}
    </div>`).join('')||'<p class="tip">还没有简历。可以新建一份，或从示例开始。</p>'}
    ${button('example','从设计师示例开始','file','dashed')}
    <p class="tip">本机保存。导出 JSON 可以在另一台运行 Folio 的电脑上继续编辑。</p>`;
}

export function timeline(rows,row) {
  return `<div class="current">当前版本 v${row.version}<small>${when(row.changed)}</small></div>
   <p class="tip">自动保留最近 12 份旧稿。点击任意版本，比较变化或将它另存为一份简历。</p>
   ${rows.map(r=>`<button class="time-item" data-act="compare" data-version="${r.version}">
   <span>v${r.version}</span><div><b>${h(r.title)}</b><small>${when(r.changed)}</small></div>对比</button>`).join('')||'<p>还没有旧稿。编辑并保存后，上一版会出现在这里。</p>'}`;
}

export function matching(doc,terms) {
  const pairs=scanTerms(doc,terms);
  if(!pairs.length) return '<p class="tip">输入岗位描述中的关键词，以逗号或换行分隔。仅搜索当前可见的简历文字。</p>';
  return `<p class="match-info">已提及 ${pairs.filter(p=>p.matched).length} / ${pairs.length} 个词</p>
  <div class="evidence">${pairs.map(({text,matched,hidden,label,key,field})=>
    label?`<button data-act="locate" data-key="${key}" data-path="${field}" class="${matched?'good':'missing'}">
      ${icon(hidden?'hide':'check')}<b>${h(text)}</b><span>${hidden?'仅隐藏稿 · ':''}${h(label)}</span>${icon('edit')}</button>`:
    `<div class="not-found">${icon('minus')}<b>${h(text)}</b><span>未提及</span></div>`).join('')}</div>
  <p class="tip">点击匹配结果可定位原文。隐藏模块不计入结果。仅按字面匹配，无需为提高命中率添加未经验证的技能。</p>`;
}

export function review(doc,terms) {
  return `<h3>岗位关键词</h3>
    <textarea aria-label="岗位关键词" id="terms" rows="3" placeholder="例如 用户访谈，Figma，SQL，A/B 测试" maxlength="800">${h(terms)}</textarea>
    <div id="matches">${matching(doc,terms)}</div>
    <h3>内容自查</h3>
    ${inspect(doc).map(([ok,title,why])=>`<div class="finding ${ok?'ok':'issue'}">${icon(ok?'check':'alert')}<div><b>${title}</b>${ok?'':`<p>${why}</p>`}</div></div>`).join('')}
    <div class="footnote">正文 ${plainResume(doc).replace(/\s/g,'').length} 字符 · ${doc.sections.filter(s=>!s.hidden && s.items.some(active)).length} 个可见模块</div>
    ${button('text','查看纯文本','','dashed')}`;
}
