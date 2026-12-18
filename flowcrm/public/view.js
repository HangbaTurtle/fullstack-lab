export function esc(str=''){
  return String(str??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}
const paths={
  board:'M3 4h7v16H3zM14 4h7v9h-7z',list:'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  user:'M15 21v-2a6 5 0 0 0-12 0v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a4 4 0 0 1 0 7.4M18 14a5 5 0 0 1 3 5v2',
  tasks:'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10M8 11l4 4L22 4',
  chart:'M4 20v-7m6 7V4m6 16V9m5 11H2',menu:'M3 5h18M3 12h18M3 19h18',
  search:'M20.5 20.5 16 16M3 10a7.5 7.5 0 1 0 15 0 7.5 7.5 0 1 0-15 0',
  add:'M12 5v14M5 12h14',close:'M5 5l14 14M5 19 19 5',check:'M3 13l6 6L21 5',
  calendar:'M3 6V5h18v16H3zM3 10h18M7 3v4M17 3v4M7 14h2M12 14h2',
  comment:'M21 15a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z',
  export:'M3 16v5h18v-5M12 15V3M7 10l5 5 5-5',filter:'M3 5h18M6 12h12M9 19h6',
  sort:'M4 5h15M4 11h10M4 17h6M19 10v10m-3-3 3 3 3-3',
  edit:'m15 5 4 4M4 16 17 3l4 4L8 20l-5 1z',
  del:'M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3M10 10v7M14 10v7',
  reset:'M3 5v6h6M3.5 10a8.5 8.5 0 1 1 1 7',next:'m9 6 6 6-6 6',
  focus:'M12 3 14.4 9.6 21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4zM20 2v4m-2-2h4',
  timer:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  coin:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9 8l3 4 3-4M9 12h6m-6 3h6m-3-3v5'
}
export const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
export function emblem(c) {
  const patterns = ['M4 16 10 5l4 7 2-4 5 8z','M5 7 12 3l7 4-7 4zM5 10l7 4 7-4v4l-7 4-7-4z','M4 5h7v7H4zM13 5h7v7h-7zM8 14h8v6H8z','M12 3l8 9-8 9-8-9zm0 5-3 4 3 4 3-4z','M5 5h14l-7 14H5z','M3 13Q6 3 12 9t9-1Q18 20 12 15t-9 1']
  return `<span class="emblem" style="--h:${esc(c.color)}"><svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${patterns[c.name.codePointAt(0)%patterns.length]}"/></svg></span>`
}
export const money=n=>'¥'+n.toLocaleString('zh-CN',{maximumFractionDigits:2})
export const initials=s=>`<span title="${esc(s||'未分配')}" class="avatar a${(s||'0').charCodeAt(0)%5}">${esc((s||'—').slice(0,1))}</span>`
export const btn=(a,label,ic='',id='',cl='')=>`<button type="button" data-act="${a}" data-id="${esc(id)}" class="${cl}">${ic?icon(ic):''}${esc(label)}</button>`
export const small=(a,label,ic,id='',cl='')=>`<button type="button" data-act="${a}" data-id="${esc(id)}" class="ico ${cl}" title="${esc(label)}" aria-label="${esc(label)}">${icon(ic)}</button>`
export const opts=(pairs,current)=>pairs.map(([k,v])=>`<option value="${esc(k)}" ${k===current?'selected':''}>${esc(v)}</option>`).join('')
