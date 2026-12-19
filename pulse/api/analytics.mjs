import { filled, choice, visibleIds } from '../public/schema.js';

// The product reports by China Standard Time, independent of the host OS locale.
export const dayKey = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
export const percent = (count, total) => total ? count * 100 / total : 0;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);

export function summarize(content, rows, now = Date.now()) {
  const week = Array.from({ length: 7 }, (_, i) => ({ date: dayKey(now - (6-i) * 86400000), count:0 }));
  const byDate = new Map(week.map(bucket => [bucket.date, bucket]));
  for (const row of rows) {
    const bucket = byDate.get(dayKey(row.createdAt));
    if (bucket) bucket.count++;
  }
  const visible=rows.map(row=>visibleIds(content.questions,row.answers));
  let answered = 0, opportunities = 0;
  const metrics = content.questions.map(q => {
    const eligibleRows=rows.filter((row,i)=>visible[i].has(q.id));
    const eligible=eligibleRows.length;
    opportunities+=eligible;
    const values = eligibleRows.map(row => row.answers[q.id]).filter(filled);
    const n = values.length;
    answered += n;
    const base = { id:q.id, n, eligible, skipped:eligible-n, hidden:rows.length-eligible,
      rate:eligible ? percent(n,eligible) : null };
    if (q.type === 'text') return { ...base, excerpts: values.slice(0, 5) };
    const labels = choice(q.type) ? q.options : q.type === 'rating' ? [1,2,3,4,5] :
      Array.from({length:11}, (_,i) => i);
    const counts = new Map(labels.map(k => [k, 0]));
    for (const v of values.flat()) counts.set(v, counts.get(v) + 1);
    const bars = Array.from(counts, ([label, count]) => ({ label, count, pct: percent(count,n) }));
    if (choice(q.type)) return { ...base, bars };
    if (q.type === 'rating') return { ...base, bars, mean:n ? values.reduce((a,b)=>a+b,0) / n : null };
    const promoters = values.filter(v => v >= 9).length;
    const detractors = values.filter(v => v <= 6).length;
    return { ...base, bars, promoters, detractors, passives:n-promoters-detractors,
      nps:n ? percent(promoters-detractors,n) : null };
  });
  return { size: rows.length, week, metrics,
    answered, opportunities, answerRate: opportunities ? percent(answered, opportunities) : null };
}

// A changed upstream rating can select a different group even with an identical follow-up.
function sources(questions,q) {
  const chain=[];
  while(q.showIf) {
    q=questions.find(item=>item.id===q.showIf.source);
    chain.push(q);
  }
  return chain;
}

// A stable id is necessary but insufficient. Compare wording, hint, mandatory flag and choices.
// Reworded questions are deliberately marked rather than pooled into a deceptive time series.
export function compare(oldEdition, currentEdition) {
  const previous = oldEdition.content.questions;
  const current = currentEdition.content.questions;
  const ids = new Set([...current, ...previous].map(q => q.id));
  return [...ids].map(id => {
    const i = previous.findIndex(q => q.id === id);
    const j = current.findIndex(q => q.id === id);
    const question = current[j] ?? previous[i];
    const base = { id, prompt:question.prompt, type:question.type };
    if (i < 0) return { ...base, state:'added' };
    if (j < 0) return { ...base, state:'removed' };
    const fields=['prompt','hint','required','type','options','showIf'].filter(k=>!same(previous[i][k],current[j][k]));
    if (!fields.includes('showIf') && !same(sources(previous,previous[i]),sources(current,current[j]))) fields.push('source');
    if (fields.length) return { ...base, state:'changed', before:previous[i].prompt, fields };
    const a = oldEdition.stats.metrics[i];
    const b = currentEdition.stats.metrics[j];
    const result = { ...base, state:'same', n1:a.n, n2:b.n, eligible1:a.eligible, eligible2:b.eligible, details:[] };
    const add = (label, x, y, unit) => {
      result.details.push({ label, old:x, current:y, delta:x !== null && y !== null ? y - x : null, unit });
    };
    if (question.type === 'rating') add('平均评分', a.mean, b.mean, '星');
    else if (question.type === 'nps') add('净推荐值', a.nps, b.nps, '分');
    else if (question.type === 'text') {
      add('作答率', a.rate, b.rate, '%');
    } else {
      a.bars.forEach((bar,k) => add(bar.label, a.n ? bar.pct : null, b.n ? b.bars[k].pct : null, '%'));
    }
    return result;
  });
}

function csvCell(value) {
  let raw = Array.isArray(value) ? JSON.stringify(value) : String(value ?? '');
  // Quote every field. Prefix formulas, including those hidden behind control whitespace.
  if (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(raw)) raw = "'" + raw;
  return '"' + raw.replaceAll('"','""') + '"';
}
export function toCsv(edition, rows) {
  const questions = edition.content.questions;
  const header = ['答卷编号', '版本', '提交时间 (UTC+8)', ...questions.map((q,i) => `${i+1}. ${q.prompt}`)];
  const conditional=questions.filter(q=>q.showIf);
  header.push(...conditional.map(q=>`第 ${questions.indexOf(q)+1} 题显示状态`));
  const lines = [header];
  for (const row of rows) {
    const local = new Date(row.createdAt + 8 * 3600000).toISOString().slice(0,19).replace('T',' ');
    const visible=visibleIds(questions,row.answers);
    lines.push([row.id, edition.version, local, ...questions.map(q => visible.has(q.id)?row.answers[q.id]:undefined),
      ...conditional.map(q=>visible.has(q.id)?(filled(row.answers[q.id])?'已作答':'未作答'):'未展示')]);
  }
  return '\ufeff' + lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
