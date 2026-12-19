export const stages = {lead:'新线索',qualified:'已沟通',proposal:'已报价',won:'已成交',lost:'已失单'}
export const openDeal = d => !['won','lost'].includes(d.stage)
export function localDay(date = new Date()) {
  return new Date(+date - date.getTimezoneOffset()*60000).toISOString().slice(0,10)
}
export const delta = (date, today=localDay()) => date ? Math.round((Date.parse(date)-Date.parse(today))/86400000) : Infinity
export function summarize(deals) {
  const total = rows => rows.reduce((sum,d)=>sum+Math.round(d.amount*100),0)/100
  const won = deals.filter(d=>d.stage==='won'), pending = deals.filter(openDeal)
  const closed = deals.length - pending.length
  return {open:pending.length, amount:total(pending), wonAmount:total(won),
    wins:won.length, closed, rate:closed ? Math.round(100*won.length/closed)+'%' : '—'}
}
// A transparent work queue. The next actionable date beats the size of a quote.
function earlierTask(a,b) {
  // Compare validated ISO dates, leaving undated tasks behind all dated ones.
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate || !b.dueDate) return Boolean(a.dueDate)
    return a.dueDate < b.dueDate
  }
  return a.createdAt === b.createdAt ? a.id < b.id : a.createdAt < b.createdAt
}
export function prioritize(deals,tasks,today = localDay()) {
  const earliest = new Map()
  for (const t of tasks.filter(t=>!t.done)) {
    const before=earliest.get(t.dealId)
    if (!before || earlierTask(t,before)) earliest.set(t.dealId,t)
  }
  return deals.filter(openDeal).map(d=>{
    const task=earliest.get(d.id)
    const day=Math.min(delta(task?.dueDate,today),delta(d.dueDate,today))
    const useTask=task&&delta(task.dueDate,today)===day
    const next=useTask ? task.title : ({lead:'联系客户，确认需求范围',qualified:'对齐预算和交付时间',proposal:'确认报价反馈'})[d.stage]
    const reason=day<0 ? '逾期 '+(-day)+' 天' : day===0 ? '今天到期' : day===Infinity ? '缺少计划' : day+' 天后'
    const rank=day<=0?day:day===Infinity?0.5:day
    return {deal:d,task:useTask ? task:null,day,rank,next,reason}
  }).sort((a,b)=>a.rank-b.rank || b.deal.amount-a.deal.amount || a.deal.id.localeCompare(b.deal.id))
}
export function asCSV(rows) {
  const quote = v=>{
    let s=String(v??'')
    if(/^[\s\0]*[=+\-@]/.test(s)) s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }
  return '\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')
}
