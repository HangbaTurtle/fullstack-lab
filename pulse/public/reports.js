import { $, $$, root, esc, api, header, format, icon, share, badge, dialog, toast, palette } from './ui.js';
import { TYPES, filled, visibleIds } from './schema.js';

const number=(value,digits=1)=>value===null?'—':Number(value.toFixed(digits)).toLocaleString('zh-CN');
const pct=value=>value===null?'—':number(value)+'%';
const text=value=>!filled(value)?'未作答':Array.isArray(value)?value.join('、'):String(value);
function answerText(questions,row,q){
  return visibleIds(questions,row.answers).has(q.id)?text(row.answers[q.id]):'未展示';
}
function trend(week) {
  const max=Math.max(1,...week.map(d=>d.count));
  const points=week.map(({count},i)=>[50+i*100,118-count*88/max]);
  const path=points.map(p=>p.join(',')).join(' ');
  return `<div class="trend" role="img" aria-label="近七日收集趋势，按北京时间统计">
    <svg viewBox="0 0 700 125" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--tone)" stop-opacity=".2"/><stop offset="100%" stop-color="var(--tone)" stop-opacity=".015"/></linearGradient></defs>
      ${[30,74,118].map(y=>`<path d="M0 ${y}H700" stroke="#e5e5f0" stroke-dasharray="5 5"/>`).join('')}
      <polygon points="50,118 ${path} 650,118" fill="url(#gradient)"/>
      <polyline points="${path}" stroke="var(--tone)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    </svg>
    ${points.map(([x,y],i)=>`<div class="point" style="left:${x/7}%;top:${y}px"><b>${week[i].count}</b><i></i></div>
      <span class="date" style="left:${x/7}%">${week[i].date.slice(5).replace('-','/')}</span>`).join('')}
  </div>`;
}
function metric(q,m,i,questions) {
  const rule=q.showIf;
  const condition=rule?`第 ${questions.findIndex(item=>item.id===rule.source)+1} 题低于 ${rule.below} 星时展示 · `:'';
  let content='';
  if(!m.n) content='<p class="muted">暂时还没有人回答这道题。</p>';
  else if(q.type==='text')content=`<div class="comments">${m.excerpts.map(v=>`<blockquote>${esc(v)}</blockquote>`).join('')}</div>
    <p class="small muted">显示最新 ${m.excerpts.length} 条回答，全部内容可在答卷明细中查看。</p>`;
  else if(q.type==='nps') {
    content=`<div class="metric-value"><b>${number(m.nps)}</b><span>净推荐值</span></div>
      <div class="stack">${[m.detractors,m.passives,m.promoters].map(n=>`<i style="width:${n*100/m.n}%"></i>`).join('')}</div>
      <div class="legend"><span>贬损者（0–6） ${m.detractors}</span><span>中立者（7–8） ${m.passives}</span><span>推荐者（9–10） ${m.promoters}</span></div>
      <div class="mini-bars">${m.bars.map(b=>`<div><small>${b.count}</small><i style="height:${Math.max(2,b.count*80/Math.max(...m.bars.map(x=>x.count)))}px"></i><span>${b.label}</span></div>`).join('')}</div>`;
  } else {
    if(q.type==='rating')content=`<div class="metric-value"><b>${number(m.mean,2)}</b><span>平均分 / 5</span></div>`;
    content+=`<div class="h-bars">${m.bars.map(b=>`<div class="h-row">
      <span>${esc(b.label)}${q.type==='rating'?' 星':''}</span><div><i style="width:${b.pct}%"></i></div>
      <span class="counts">${b.count} · ${pct(b.pct)}</span></div>`).join('')}</div>`;
    if(q.type==='multi')content+='<p class="small muted">按作答人数计算，合计占比可能超过 100%。</p>';
  }
  return `<article class="box stat-question"><div class="section-title"><span class="lighticon">${i+1}</span><h3>${esc(q.prompt)}</h3></div>
    <p class="small muted">${TYPES[q.type]} · ${condition}${m.n} / ${m.eligible} 人作答（${pct(m.rate)}） · ${m.skipped} 人未答 · ${m.hidden} 人未展示</p>${content}</article>`;
}
function overview(d) {
  const {stats,content}=d;
  return `<div class="summary">
    <div class="box numbers">
      <div><span>本版答卷</span><strong>${stats.size}</strong></div>
      <div><span>近 7 日新增</span><strong>${stats.week.reduce((a,b)=>a+b.count,0)}</strong></div>
      <div title="已答 ${stats.answered} 项，共 ${stats.opportunities} 个可答项，含选填题，排除未展示题"><span>题目作答率</span><strong>${pct(stats.answerRate)}</strong></div>
    </div>
    <article class="box trend-box"><h3>近七日收集趋势</h3>${trend(stats.week)}</article>
  </div>
  ${content.questions.some(q=>q.showIf)?'<p class="small muted">可答人数按本版条件和最终答案计算。「未展示」表示最终路径跳过该题，无法判断受访者是否曾回退改答。</p>':''}
  <div class="metrics">${content.questions.map((q,i)=>metric(q,stats.metrics[i],i,content.questions)).join('')}</div>`;
}
function details(d) {
  if(!d.stats.size)return '<div class="empty box">本版本还没有答卷。</div>';
  const pages=Math.ceil(d.stats.size/d.pageSize);
  const qs=d.content.questions;
  return `<div class="box"><div class="table-scroll">
    <table><thead><tr><th>提交时间</th>${qs.map((q,i)=>`<th title="${esc(q.prompt)}">${i+1}. ${esc(q.prompt)}</th>`).join('')}<th>答卷</th></tr></thead>
      <tbody>${d.rows.map((row,i)=>`<tr data-open="${i}">
        <td>${format(row.createdAt,true)}</td>${qs.map(q=>`<td>${esc(answerText(qs,row,q))}</td>`).join('')}
        <td><button class="textlink">查看</button></td>
      </tr>`).join('')}</tbody>
    </table></div>
    <div class="pager"><span class="muted">第 ${d.page} / ${pages} 页 · 共 ${d.stats.size} 份</span>
      <div class="actions"><button class="btn" id="prev" ${d.page<=1?'disabled':''}>上一页</button>
      <button class="btn" id="next" ${d.page>=pages?'disabled':''}>下一页</button></div>
    </div></div>`;
}
function detailModal(d,index) {
  const row=d.rows[index];
  dialog('答卷详情',`<p class="small muted">V${d.version} · ${format(row.createdAt,true)} · ${row.id.slice(0,8)}</p>
    ${d.content.questions.map((q,i)=>`<div class="qa"><h3>${i+1}. ${esc(q.prompt)}</h3>
      <p>${esc(answerText(d.content.questions,row,q))}</p></div>`).join('')}`,'',true);
}
const fields={prompt:'题目',hint:'说明',required:'必填设置',type:'题型',options:'选项',showIf:'显示条件',source:'前置评分题或其条件'};
const stateNames={changed:'题意或设置已变',added:'新增',removed:'已移除',same:'可比较'};
function indicator(metric) {
  const {old,current,delta,unit}=metric;
  const fmt=n=>n===null?'—':number(n,2)+unit;
  return `<div class="delta">
    <span>${esc(metric.label)}</span><span>${fmt(old)}</span><span>${fmt(current)}</span>
    <strong class="${delta===null?'muted':delta>0?'positive':delta<0?'negative':''}">${delta===null?'—':(delta>0?'+':'')+number(delta,2)+(unit==='%'?' pp':unit)}</strong>
  </div>`;
}
function comparison(d,s) {
  const c=d.comparison;
  const versions=s.versions.filter(v=>v.version<d.version);
  if(!c)return `<div class="box empty"><h2>选择较新的版本后再对比</h2><p>只有 V1 时，可以先编辑问卷并发布更新。原版与新版的答卷将分开保存。</p>
    <a class="btn" href="#/edit/${s.id}">编辑问卷</a></div>`;
  return `<section class="box baseline">
    <div class="pair"><div><h2>版本变化</h2>
      <p>V${c.baseline}（${c.size} 份）与 V${d.version}（${d.stats.size} 份） · ${c.questions.filter(q=>q.state==='same').length} 道同口径问题</p>
      </div><label class="line">基准版<select id="baseline" aria-label="基准版">${versions.map(v=>`<option value="${v.version}" ${v.version===c.baseline?'selected':''}>V${v.version} · ${v.count} 份</option>`).join('')}</select></label>
    </div>
    <p class="small muted">同一题号的题目、说明、题型、选项、必填设置、显示条件及前置评分题均不变才进行计算。pp 表示百分点。两版样本独立汇总，差异不代表因果关系。</p>
  </section>
  <div class="comp-list">${c.questions.map(q=>`<article class="box comparison">
    <div class="pair"><h3>${esc(q.prompt)}</h3><span class="state ${q.state}">${stateNames[q.state]}</span></div>
    ${q.state==='same'?`
      <p class="small muted">${TYPES[q.type]} · 有效作答 / 可答人数 · V${c.baseline} 为 ${q.n1} / ${q.eligible1} · V${d.version} 为 ${q.n2} / ${q.eligible2}</p>
      <div class="delta header"><span>指标</span><span>V${c.baseline}</span><span>V${d.version}</span><span>变化</span></div>
      ${q.details.map(indicator).join('')}`:q.state==='changed'?
      `<p>变更项包括${q.fields.map(k=>fields[k]).join('、')}，暂停计算差异。</p>
      ${q.before!==q.prompt?`<p class="small muted">原题 · ${esc(q.before)}</p>`:''}`:
      '<p class="small muted">仅在其中一个版本出现，暂无同题对照。</p>'}
    </article>`).join('')}</div>`;
}
export async function reports(initial,active) {
  let s=initial, version=s.active, baseline=version-1, page=1, tab='overview', serial=0;
  const base='/api/surveys/'+s.id;
  const tabs={overview:'统计概览',details:'答卷明细',compare:'版本对比'};
  async function draw(refresh=false) {
    const current=++serial;
    if(refresh) {
      const latest=await api(base);
      if(current!==serial||!active())return;
      s=latest;
    }
    const d=await api(`${base}/results?version=${version}&page=${page}`+
      (tab==='compare'&&baseline>0?'&baseline='+baseline:''));
    if(current!==serial||!active())return;
    document.title=d.content.title+' · 数据 · Pulse';
    root.innerHTML=header('问卷数据',`<a class="btn" href="#/edit/${s.id}">${icon('pen')}编辑</a>
      ${s.status==='open'?`<button class="btn" id="share">${icon('link')}分享</button>`:''}
      <a class="btn primary" href="${base}/responses.csv?version=${version}" download>${icon('export')}导出 CSV</a>`)+`
    <main class="wrap report" style="${palette(d.content.palette)}">
      <div class="headline">
        <div><div class="line title-row"><h1>${esc(d.content.title)}</h1>${badge(s)}</div>
          <p class="muted">V${version} 于 ${format(d.publishedAt)} 发布 · 全版本 ${s.count} 份答卷${s.example?' · 含模拟数据':''}</p>
        </div>
        <div class="actions"><button id="refresh" class="btn">刷新</button>
          <select id="version" aria-label="查看版本">${s.versions.map(v=>`<option value="${v.version}" ${v.version===version?'selected':''}>V${v.version}${s.active===v.version?'（当前）':''} · ${v.count} 份</option>`).join('')}</select>
        </div>
      </div>
      <div class="pills tabs">${Object.entries(tabs).map(([key,title])=>`<button data-tab="${key}" aria-pressed="${key===tab}">${title}</button>`).join('')}</div>
      ${tab==='overview'?overview(d):tab==='details'?details(d):comparison(d,s)}
      <p class="small muted footnote">时间按 UTC+8 统计。导出仅包含所选版本。</p>
    </main>`;
    const rerender=(refresh=false)=>draw(refresh).catch(err=>toast(err.message));
    if($('#share'))$('#share').onclick=()=>share(s);
    $('#refresh').onclick=()=>rerender(true);
    $('#version').onchange=e=>{version=Number(e.target.value);baseline=version-1;page=1;rerender();};
    if($('#baseline'))$('#baseline').onchange=e=>{baseline=Number(e.target.value);rerender();};
    $$('[data-tab]').forEach(btn=>btn.onclick=()=>{
      tab=btn.dataset.tab;page=1;rerender();
    });
    $$('[data-open]').forEach(row=>row.onclick=()=>detailModal(d,Number(row.dataset.open)));
    if($('#prev'))$('#prev').onclick=()=>{page--;rerender();};
    if($('#next'))$('#next').onclick=()=>{page++;rerender();};
  }
  await draw();
}
