import { PALETTES } from './schema.js';
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const root = $('#root');
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const format = (ms, time = false) => {
  const date = new Date(ms+28800000).toISOString();
  return date.slice(0,10).replaceAll('-','.') + (time ? ' '+date.slice(11,16) : '');
};
export const uid = () => 'q'+crypto.randomUUID();
export const palette = p => `--tone:${PALETTES[p][1]};--wash:${PALETTES[p][2]};--mid:${PALETTES[p][3]}`;
export const labels = {draft:'草稿',open:'回收中',closed:'已关闭'};
export const badge = s => `<span class="badge ${s.status}"><i></i>${labels[s.status]}</span>`;
export async function api(url, method = 'GET', body) {
  let res, data;
  try {
    res = await fetch(url,{method,headers:body ? {'Content-Type':'application/json'}:{},
      body:body ? JSON.stringify(body):undefined});
    data = await res.json();
  } catch {
    throw new Error('暂时无法连接本地服务，请确认程序仍在运行。');
  }
  if (!res.ok) throw Object.assign(new Error(data.error),{status:res.status,index:data.index});
  return data;
}
const paths = {
  plus:'M12 5v14M5 12h14', minus:'M5 12h14', x:'M6 6l12 12M6 18L18 6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
  user:'M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  more:'M5 12h.2M12 12h.2M19 12h.2',
  pen:'M4 20l4.5-1L21 6.5 17.5 3 5 15.5 4 20M14 6.5l3.5 3.5',
  bars:'M4 20v-7h3v7zM11 20V4h3v16zM18 20V9h3v11z',
  link:'M9 15l6-6M10 7l2-2a5 5 0 1 1 7 7l-2 2M14 17l-2 2a5 5 0 1 1-7-7l2-2',
  clone:'M9 9h12v12H9zM5 15H3V3h12v2',
  remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  close:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9v6M15 9v6',
  open:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 8l6 4-6 4z',
  db:'M20 6a8 3 0 1 1-16 0 8 3 0 1 1 16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 5.5 1.7L12 13v.5M12 17h.1',
  eye:'M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  single:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  multi:'M3 3h18v18H3zM7 12l3 3 7-7',
  text:'M4 6h16M4 12h16M4 18h10',
  rating:'M12 2l3 6.6 7 .8-5.2 5 .9 7.1-5.7-3.3-6 3.3 1-7.1-5-5 7-.8z',
  nps:'M3 19a10 10 0 1 1 18 0M12 15l5-7M12 15h.2',
  check:'M4 12l5 5L20 6', up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  export:'M12 3v11m-5-5 5 5 5-5M4 15v5h16v-5',
  tune:'M3 7h5M13 7h8M3 17h10m5 0h3M8 5h5v4H8zM13 15h5v4h-5z',
  drag:'M9 5h.1M9 12h.1M9 19h.1M15 5h.1M15 12h.1M15 19h.1',
  card:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  save:'M4 3h12l5 5v13H4zM8 3v6h8V3M9 21v-7h7v7',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  split:'M6 3v18M18 3v18M2 8h8M14 16h8'
};
export const icon = (name,size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${['more','drag'].includes(name)?3.2:1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const ib = (name,title,attr='') => `<button type="button" class="icon" title="${esc(title)}" aria-label="${esc(title)}" ${attr}>${icon(name)}</button>`;
export const brand = `<span class="brand"><img src="/logo.svg" alt="" width="32" height="32">Pulse</span>`;
export const header = (path,extra='',wide=false) => `<header class="topbar"><div class="topinner ${wide?'wide':''}">
  <div class="crumb"><a href="#/" class="brand-link" aria-label="Pulse 问卷工作台">${brand}</a>${path?`<span class="slash">/</span><span class="ellipsis">${esc(path)}</span>`:''}</div>
  <div class="actions">${extra}</div></div></header>`;

export function artwork(theme) {
  const art = {
    iris: `<g transform="translate(300 72) rotate(-17)">
      ${Array.from({length:10},(_,i)=>`<ellipse rx="118" ry="23" transform="rotate(${18*i})" fill="${i%2?'#7054d3':'#9b83f3'}" stroke="#e7e1ff" stroke-width="1.3"/>`).join('')}
      <circle r="18" fill="#fff4ad"/></g><path d="M50 4h40a76 76 0 0 1-76 76V40A36 36 0 0 0 50 4" fill="#c7b9ff"/>
      <circle cx="112" cy="91" r="9" fill="#8267e9"/><circle cx="145" cy="58" r="4" fill="#7054d3"/>`,
    tide: `<path d="M0 105Q78 82 140 112T282 80T438 48V180H0" fill="#5dceb1"/>
      <circle cx="300" cy="52" r="37" fill="#fff5b2"/>
      ${Array.from({length:13},(_,i)=>`<path d="M-20 ${i*6+50}C100 ${i*6-37} 142 ${i*6+142} 250 ${i*6+75}S384 ${i*6+2} 428 ${i*6+15}" fill="none" stroke="#0d8674" stroke-width="2.6"/>`).join('')}`,
    peach: `<path fill="#ff986e" d="M110 120A100 100 0 1 1 310 120Z"/><path fill="#ffa48e" d="M240 120A76 76 0 1 1 392 120Z"/><path fill="#be4f34" d="M240 120A76 76 0 0 1 289 49 100 100 0 0 1 310 120Z"/>
      ${Array.from({length:8},(_,i)=>`<circle fill="none" cx="378" cy="-2" r="${14+9*i}" stroke="#be4f34" stroke-width="2"/>`).join('')}<circle cx="203" cy="64" r="24" fill="#fff8ca"/>`,
    cobalt: `<g transform="translate(278 70) rotate(-21)">
      ${Array.from({length:7},(_,i)=>`<rect x="${-90+i*11}" y="${-90+i*11}" width="${180-i*22}" height="${180-i*22}" rx="${30-i*3}" fill="${i%2?'#f0f6ff':'#4785eb'}"/>`).join('')}</g>
      <circle cx="90" cy="119" r="37" fill="#4284ed"/><circle cx="140" cy="40" r="10" fill="#4075cf"/>`,
    plum: `<g transform="translate(265 70)">${Array.from({length:18},(_,i)=>`<path fill="${i%2?'#ba3972':'#ff75b1'}" d="M-5 6L-16-98H16L5 6Z" transform="rotate(${20*i})"/>`).join('')}
      <circle r="35" fill="#ffcbe4"/><circle r="17" fill="#ac2c6d"/></g><circle cx="94" cy="84" r="18" fill="#f589bd"/>`,
    wheat: `<circle cx="116" cy="72" r="25" fill="#ffd04c"/>
      <g transform="translate(187 -13) rotate(12)">
      ${Array.from({length:8},(_,i)=>`<rect x="${i*25}" y="${(i%3)*11-44}" width="26" height="224" rx="13" fill="${['#f2b336','#fbcd64','#d5831c','#fff7d0'][i%4]}"/>`).join('')}</g>`
  };
  return `<svg class="art" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style="background:${PALETTES[theme][2]}">${art[theme]}</svg>`;
}

let timer;
export function toast(message) {
  const notice = $('#notice');
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(()=>notice.hidden=true,3000);
}

const modal = $('#modal');
export function dialog(title,body,buttons='',big=false) {
  if (modal.open) modal.close();
  modal.className = big ? 'large' : '';
  modal.innerHTML=`<div class="dialog-head"><h2 id="dialogTitle">${esc(title)}</h2>${ib('x','关闭','data-dismiss')}</div>
    <div class="dialog-body">${body}</div>${buttons?`<div class="dialog-foot">${buttons}</div>`:''}`;
  $$('[data-dismiss]',modal).forEach(el=>el.onclick=()=>modal.close());
  modal.onclick = e => {if (e.target === modal && !isInside(e,modal)) modal.close();};
  modal.showModal();
  return modal;
}
function isInside(e,el) {
  const r = el.getBoundingClientRect();
  return e.clientX>=r.left && e.clientX<r.right && e.clientY>=r.top && e.clientY<r.bottom;
}
export function confirmAction(title,body,label,fn,danger=false) {
  const box = dialog(title,`<p>${esc(body)}</p><p class="error" role="alert"></p>`,
    `<button class="btn" data-dismiss>取消</button><button class="btn ${danger?'danger':'primary'}" id="confirm">${esc(label)}</button>`);
  $('#confirm',box).onclick=async e=>{
    const btn=e.currentTarget;
    btn.disabled=true;
    try {
      await fn();
      if(box.contains(btn)) box.close();
    } catch(err) {
      $('.error',box).textContent = err.message;
      btn.disabled=false;
    }
  };
}
export function share(s) {
  const url = location.origin+'/s/'+s.slug;
  const box = dialog('分享问卷',`<p>当前链接指向已发布的 V${s.active}，后续发布时链接保持不变。${s.dirty?'草稿改动尚未对外生效。':''}</p>
    <label class="field">本机填写链接<input readonly id="url" value="${esc(url)}"></label>
    <p class="muted small">此服务仅限本机使用，不能直接发送给其他设备。</p><p role="status" id="copyState"></p>`,
    `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">打开填写页</a>
      <button class="btn primary" id="copyUrl">${icon('link')}复制链接</button>`);
  $('#copyUrl',box).onclick = async()=>{
    try {
      await navigator.clipboard.writeText(url);
      $('#copyState').textContent = '链接已复制。';
    } catch {
      $('#url').select();
      $('#copyState').textContent = '链接已选中，请手动复制。';
    }
  };
}
