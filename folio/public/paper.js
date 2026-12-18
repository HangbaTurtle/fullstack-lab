import {KINDS} from './model.js';
import {active} from './review.js';

const fontMap = {
  sans:'Arial,"PingFang SC","Microsoft YaHei",sans-serif',
  system:'system-ui,"Microsoft YaHei",sans-serif',
  serif:'Georgia,"Noto Serif CJK SC","Songti SC","SimSun",serif'
};

function el(className,text) {
  const node=document.createElement('div');
  node.className=className;
  if (text) node.textContent=text;
  return node;
}
function palette(base) {
  const rgb=base.slice(1).match(/../g).map(c=>parseInt(c,16));
  const [r,g,b]=rgb.map(c=>Math.pow((c/255+.055)/1.055,2.4));
  const light=r*.2126+g*.7152+b*.0722>.183;
  return {highlight:light ? 'rgb('+rgb.map(c=>Math.floor(c*.48)).join(',')+')' : base,
    contrast:light ? '#101b1a' : '#ffffff'};
}
function page(doc) {
  const s=doc.style,p=palette(s.color);
  const node=el('sheet theme-'+s.theme);
  Object.entries({accent:s.color,highlight:p.highlight,contrast:p.contrast,
    inset:s.margin+'mm',gap:s.gap+'px',leading:s.line}).forEach(([k,v])=>
    node.style.setProperty('--'+k,v));
  node.style.fontFamily=fontMap[s.font];
  node.style.fontSize=s.size+'px';
  node.append(el('print-area'),el('folio-number'));
  return node;
}

function header(doc) {
  const p=doc.identity;
  const node=el('paper-head');
  node.dataset.select='identity';
  const backdrop=el('paper-backdrop');
  // Leave the dark banner visible even when the print dialog omits CSS backgrounds.
  backdrop.innerHTML='<svg width="100%" height="100%" aria-hidden="true"><rect width="100%" height="100%" fill="currentColor"/></svg>';
  const art=el('paper-art');
  // A purely geometric, locally drawn mark. No user strings are inserted as HTML.
  art.innerHTML='<svg viewBox="0 0 270 172" fill="none" aria-hidden="true">'+
    '<circle cx="172" cy="46" r="22" fill="#f3c167"/>'+
    Array.from({length:16},(_,i)=>'<path d="M'+(4+i*8)+' 178 Q'+(20+i*9)+' 78 120 '+(88+i*6)+' T284 '+(-20+i*7)+'" stroke="currentColor" stroke-opacity=".37" stroke-width="1.1"/>').join('')+'</svg>';
  const who=el('paper-who');
  if(p.name) who.append(el('paper-name',p.name));
  if(p.role) who.append(el('paper-role',p.role));
  const contact=el('paper-contact');
  [p.city,p.phone,p.email,p.website].filter(Boolean).forEach(t=>contact.append(el('paper-c',t)));
  node.append(backdrop,art,who);
  if(contact.childElementCount) node.append(contact);
  return node;
}

function sectionHeading(section) {
  const heading=el('paper-heading');
  heading.append(el('period-name',section.title||KINDS[section.kind][0]));
  const english=KINDS[section.kind][1];
  if(english && section.title===KINDS[section.kind][0]) heading.append(el('en',english));
  return heading;
}
function itemHeading(item) {
  const row=el('paper-row');
  const head=el('paper-label');
  if(item.headline) head.append(el('paper-title',item.headline));
  if(item.side) head.append(el('paper-side',item.side));
  row.append(head);
  if(item.period) row.append(el('paper-period',item.period));
  return row;
}

function groups(doc) {
  const output=[];
  if(doc.identity.summary.trim()) output.push({key:'identity',text:doc.identity.summary,summary:true});
  doc.sections.forEach((section,index)=>{
    if(section.hidden) return;
    let first=true;
    section.items.forEach((item,j)=>{
      if(!active(item)) return;
      output.push({key:index+'-'+j,item,section,first,text:item.detail});
      first=false;
    });
  });
  return output;
}
function makeBlock(group,continuation) {
  const node=el('paper-block'+(group.summary?' summary':'')+(continuation?' continuation':''));
  node.dataset.select=group.key;
  if(!continuation && group.first) {
    node.classList.add('start');
    node.append(sectionHeading(group.section));
  }
  const body=el('paper-body');
  const item=group.item;
  if(!continuation && item && (item.headline || item.side || item.period)) {
    body.append(itemHeading(item));
    if(group.section.kind==='skills' && !item.period && !item.side && item.headline.length<=12)
      body.classList.add('skill');
  }
  const detail=el('paper-detail');
  body.append(detail);
  node.append(body);
  return {node,detail};
}

// Measure real DOM boxes at 1:1 A4 dimensions. CSS scaling is applied only to finished pages.
export function paginate(doc,measurer) {
  measurer.replaceChildren();
  let pages=[], area, bottom;
  function next() {
    const sheet=page(doc);
    pages.push(sheet);
    measurer.append(sheet);
    area=sheet.firstElementChild;
    bottom=area.getBoundingClientRect().bottom-1;
  }
  next();
  const all=groups(doc);
  if(Object.entries(doc.identity).some(([k,v])=>k!=='summary' && v.trim()))
    area.append(header(doc));
  if(!all.length && !area.childElementCount) {
    const placeholder=el('paper-placeholder','在编辑区填写个人信息，或添加一段经历');
    placeholder.dataset.select='identity';
    area.append(placeholder);
  }
  for(const group of all) {
    let remaining=group.text, continuation=false;
    while(true) {
      const {node,detail}=makeBlock(group,continuation);
      detail.textContent=remaining;
      area.append(node);
      if (node.getBoundingClientRect().bottom<=bottom) break;
      // Keep a normal-sized entry attached to its heading on the next page.
      if (area.childElementCount>1 && node.getBoundingClientRect().height<area.clientHeight*.65) {
        node.remove(); next(); area.append(node);
        if(node.getBoundingClientRect().bottom<=bottom) break;
      }
      // Oversized paragraphs: binary search over code points, never split a surrogate pair.
      const chars=Array.from(remaining);
      let lo=0,hi=chars.length;
      while(lo<hi) {
        const mid=Math.ceil((lo+hi)/2);
        detail.textContent=chars.slice(0,mid).join('');
        if(node.getBoundingClientRect().bottom<=bottom) lo=mid;
        else hi=mid-1;
      }
      if(lo<16 && area.childElementCount>1) {node.remove();next();continue;}
      if(!lo) throw new Error('单个条目的标题过长，请缩短或调整字号');
      const previousLine=chars.lastIndexOf('\n',lo-1);
      if (previousLine>lo*.8) lo=previousLine+1;
      detail.textContent=chars.slice(0,lo).join('');
      remaining=chars.slice(lo).join('');
      if(!remaining) break;
      next(); continuation=true;
    }
  }
  if (pages.length>1) pages.forEach((p,i)=>{p.lastElementChild.textContent=(i+1)+' / '+pages.length;});
  return pages;
}

export function compose(doc) {
  const measure=document.getElementById('measure');
  const pages=paginate(doc,measure);
  const wrappers=pages.map(p=>{const wrap=el('paper-wrap');wrap.append(p);return wrap;});
  document.getElementById('pages').replaceChildren(...wrappers);
  return pages.length;
}

export function rescale(explicit) {
  const viewport=document.getElementById('viewport');
  const pages=viewport.querySelectorAll('.sheet');
  if(!pages.length || !viewport.clientWidth) return;
  const gutter=viewport.clientWidth<520 ? 26:68;
  const auto=Math.min(1,(viewport.clientWidth-gutter)/pages[0].offsetWidth);
  const scale=explicit || auto;
  for(const page of pages) {
    page.style.transform='scale('+scale+')';
    page.parentElement.style.width=(page.offsetWidth*scale)+'px';
    page.parentElement.style.height=(page.offsetHeight*scale)+'px';
  }
  document.getElementById('zoom').textContent=Math.round(scale*100)+'%';
  return scale;
}
