import {KINDS} from './model.js';

export function active(item) {
  return Object.values(item).some(s=>s.trim());
}

export function plainResume(doc) {
  const lines=Object.values(doc.identity).filter(Boolean);
  for (const s of doc.sections) {
    if (s.hidden || !s.items.some(active)) continue;
    lines.push(s.title||KINDS[s.kind][0]);
    for (const item of s.items) lines.push(...Object.values(item).filter(Boolean));
  }
  return lines.join('\n');
}

const normalize=text=>text.normalize('NFKC').toLowerCase();

// Preserve the origin of each phrase. Hidden excerpts can be reviewed, never scored.
function evidenceRows(doc) {
  const labels={name:'姓名',role:'意向岗位',city:'城市',phone:'电话',email:'邮箱',website:'个人主页',summary:'个人简介'};
  const rows=[];
  function add(value,label,key,field,hidden=false) {
    if(value.trim()) rows.push({value:normalize(value),label,key,field,hidden});
  }
  for(const [key,text] of Object.entries(doc.identity)) add(text,labels[key],'identity','identity.'+key);
  doc.sections.forEach((s,i)=>{
    if(!s.items.some(active)) return;
    const title=s.title||KINDS[s.kind][0];
    add(title,title,String(i),'sections.'+i+'.title',s.hidden);
    s.items.forEach((item,j)=>{
      for (const [key,value] of Object.entries(item)) {
        add(value,title+' · 第 '+(j+1)+' 项',i+'-'+j,'sections.'+i+'.items.'+j+'.'+key,s.hidden);
      }
    });
  });
  return rows.sort((a,b)=>Number(a.hidden)-Number(b.hidden));
}

// Literal phrases, with token boundaries for Latin words to avoid "Java" matching "JavaScript".
export function scanTerms(doc, input) {
  const terms=new Map();
  for(const token of input.split(/[,，;；、\n]+/)) {
    const text=token.trim();
    const key=normalize(text);
    if (text && !terms.has(key)) terms.set(key,text);
  }
  const rows=evidenceRows(doc);
  return [...terms.entries()].map(([needle,text])=>{
    for(const {value:plain,label,key,field,hidden} of rows) {
      let start=0;
      while ((start=plain.indexOf(needle,start))!==-1) {
        const ends=start+needle.length;
        const startPart=/^[a-z0-9]/.test(needle) && /[a-z0-9]/.test(plain[start-1]||'');
        const endPart=/[a-z0-9]$/.test(needle) && /[a-z0-9]/.test(plain[ends]||'');
        if (!startPart && !endPart) return {text,matched:!hidden,hidden,label,key,field};
        start++;
      }
    }
    return {text,matched:false,hidden:false};
  });
}

export function inspect(doc) {
  const p=doc.identity;
  const visible=doc.sections.filter(s=>!s.hidden && s.items.some(active));
  const work=visible.filter(s=>['project','experience'].includes(s.kind)).flatMap(s=>s.items.filter(active));
  return [
    [!!p.name.trim() && !!p.role.trim(), '姓名与意向岗位', '让读者一眼看出你想应聘的岗位。'],
    [!!p.phone.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email), '联系方式', '请留下电话或完整的邮箱地址。'],
    [work.length>0, '项目或工作经历', '写一个与你申请的岗位相关的具体案例。'],
    [work.length>0 && work.every(i=>i.period.trim()),'经历时间', '为每段经历标注起止时间。'],
    [work.some(i=>/\d/.test(i.detail)), '成果线索', '可用真实数据说明规模、耗时或结果。没有可靠数字时无需添加。'],
    [!work.some(i=>i.detail.length>350), '段落长度', '单个项目描述超过 350 字，建议分段并保留重点。'],
  ];
}

// Counts are deliberately scoped to fields and modules, not an inferred semantic similarity.
export function compare(oldDoc,newDoc) {
  const changes=[];
  function compareFields(before,after,label,labels) {
    const changed=Object.keys(before).filter(k=>before[k]!==after[k]).map(k=>labels[k]);
    if(changed.length) changes.push(label+' · '+changed.join('、'));
  }
  if (oldDoc.title!==newDoc.title) changes.push('简历标题已修改');
  compareFields(oldDoc.identity,newDoc.identity,'个人信息',{
    name:'姓名',role:'岗位',phone:'电话',email:'邮箱',website:'网站',city:'城市',summary:'简介'});
  compareFields(oldDoc.style,newDoc.style,'样式',{
    theme:'模板',color:'主题色',font:'字体',size:'字号',line:'行距',margin:'页边距',gap:'模块间距'});
  const name=s=>s.title||KINDS[s.kind][0];
  const before=oldDoc.sections.map(name), after=newDoc.sections.map(name);
  if (JSON.stringify(before)!==JSON.stringify(after)) {
    changes.push('模块顺序或标题有变化');
    changes.push('此前：'+(before.join(' / ')||'无'));
    changes.push('当前：'+(after.join(' / ')||'无'));
  }
  const counts = new Map();
  for(const now of newDoc.sections) {
    const key=name(now);
    const n=counts.get(key)||0;
    const previous=oldDoc.sections.filter(s=>name(s)===key)[n];
    counts.set(key,n+1);
    if (!previous) continue;
    if(previous.hidden!==now.hidden) changes.push(key+' · '+(now.hidden?'已隐藏':'已显示'));
    if(JSON.stringify(previous.items)!==JSON.stringify(now.items)) {
      const length=Math.max(previous.items.length,now.items.length);
      const changed=Array.from({length},(_,i)=>i).filter(i=>
        JSON.stringify(previous.items[i])!==JSON.stringify(now.items[i]));
      changes.push(key+' · 第 '+changed.map(i=>i+1).join('、')+' 项有改动');
    }
  }
  return changes;
}
