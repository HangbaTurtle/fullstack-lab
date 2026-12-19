const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const HOST = 'Asia/Shanghai';
const zones = [['Asia/Shanghai','北京'],['Asia/Hong_Kong','香港'],['Asia/Taipei','台北'],['Asia/Tokyo','东京'],
  ['Asia/Seoul','首尔'],['Asia/Singapore','新加坡'],['Asia/Dubai','迪拜'],['Asia/Kolkata','新德里'],
  ['Australia/Sydney','悉尼'],['Europe/London','伦敦'],['Europe/Paris','巴黎'],['Europe/Berlin','柏林'],
  ['America/New_York','纽约'],['America/Chicago','芝加哥'],['America/Los_Angeles','洛杉矶'],
  ['Pacific/Auckland','奥克兰'],['UTC','协调世界时']];
const defaultZone = Intl.DateTimeFormat().resolvedOptions().timeZone || HOST;
if (!zones.some(([key]) => key === defaultZone)) zones.unshift([defaultZone,defaultZone]);
const weekdays = ['日','一','二','三','四','五','六'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const pad = value => String(value).padStart(2,'0');
const selected = (a,b) => String(a) === String(b) ? ' selected' : '';
const disabled = test => test ? ' disabled' : '';
const dateLabel = key => {
  const date = new Date(key);
  return `${date.getUTCMonth()+1}月${date.getUTCDate()}日 · 周${weekdays[date.getUTCDay()]}`;
};
const dayIn = (ms, zone) => new Intl.DateTimeFormat('sv-SE', {timeZone:zone}).format(ms);
function instant(ms, zone, clockOnly = false) {
  const full = {year:'numeric', month:'short', day:'numeric', weekday:'short'};
  return new Intl.DateTimeFormat('zh-CN',{...(clockOnly ? {} : full), timeZone:zone, hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms);
}
function range(item, zone) {
  const from=instant(item.start,zone);
  const to=instant(item.end,zone,dayIn(item.start,zone) === dayIn(item.end,zone));
  const startOffset=offsetIn(zone,item.start);
  const endOffset=offsetIn(zone,item.end);
  return startOffset===endOffset ? from+' – '+to : from+' '+startOffset+' – '+to+' '+endOffset;
}
function offsetIn(zone, ms) {
  return new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'longOffset'})
    .formatToParts(ms).find(part=>part.type==='timeZoneName').value.replace('GMT','UTC');
}
function zoneText(zone, ms = Date.now()) {
  const title = zones.find(([key]) => key===zone)?.[1] || zone;
  return title + ' (' + offsetIn(zone,ms) + ')';
}

const paths = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  prev: '<path d="m15 6-6 6 6 6"/>', next: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  ok: '<path d="m5 12 4 4 10-10"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h2"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>', plus:'<path d="M5 12h14M12 5v14"/>',
  leaf:'<path d="M20 3C18 6 6 2 5 12s15 11 15-9ZM3 21l12-11"/>',
  person:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>'
};
const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24">${paths[key]}</svg>`;
let timer;
function notify(message) {
  clearTimeout(timer);
  toast.hidden = false;
  toast.textContent = message;
  timer = setTimeout(() => { toast.hidden = true; }, 4200);
}
async function api(url, method = 'GET', data) {
  const res = await fetch('/api/'+url,{method,...(data ? {headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)} : {})});
  const result = await res.json();
  if (!res.ok) {
    const err = new Error(result.error || '请求失败，请重试。');
    err.status = res.status;
    throw err;
  }
  return result;
}
function showError(error) {
  main.innerHTML = `<div class="sheet empty">${icon('calendar')}<h1>读取失败</h1><p>${esc(error.message)}</p>
    <button class="primary" data-a="reload">重新加载</button> <a class="btn" href="#book">回到预约</a></div>`;
}
function mineTokens() {
  try {
    const values = JSON.parse(localStorage.getItem('slotly.v1') || '[]');
    return Array.isArray(values) ? values.filter(t=>typeof t ==='string' && /^[\w-]{32}$/.test(t)) : [];
  } catch { return []; }
}
function remember(token) {
  try { localStorage.setItem('slotly.v1',JSON.stringify([...new Set([token,...mineTokens()])])); }
  catch { notify('浏览器未开放本地存储，请自行复制预约管理链接。'); }
}

let route = '', token = '', admin = false, revision = 0, fresh = '';
let service = 'design', zone = defaultZone, selectedDay = '', month = '', use12 = false;
let schedule, availability, services = [], grouped, slot, moving = null, draft = {}, list = [], tab = 'next', filter = '';
const serviceOf = id => services.find(s => s.id === id);
const currentService = () => serviceOf(service);
const pathFor = value => '#' + (admin ? 'host-' : '') + value;
const asMonth = (key, delta=0) => {
  const [y,m] = key.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+delta,1)).toISOString().slice(0,7);
};
let pending = false, capacity = null;
// A lost response can be recovered by resubmitting unchanged fields in the same page.
let attempt = null;
function createBooking(body) {
  const signature = JSON.stringify(body);
  if (attempt?.signature !== signature) attempt = {signature, requestId:crypto.randomUUID()};
  return api('bookings','POST',{...body,requestId:attempt.requestId});
}
function busy(value) {
  pending = value;
  main.toggleAttribute('inert',value);
}
async function navigate() {
  const seq = ++revision;
  const [target, id] = location.hash.slice(1).split('/');
  admin = target === 'host' || target === 'schedule' || target.startsWith('host-');
  route = target.replace(/^host-/,'') || 'book';
  token = id || '';
  moving = null;
  slot = null;
  draft = {};
  attempt = null;
  busy(false);
  if (dialog.open) dialog.close();
  const inList = ['booking','move','mine'].includes(route);
  const active = admin ? 'host' : inList ? 'mine' : 'book';
  for (const el of document.querySelectorAll('[id^=nav-]')) {
    if (el.id==='nav-'+active) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
  }
  document.title = ({host:'主理人工作台',mine:'我的预约',schedule:'开放时间',move:'改期',booking:'预约详情'})[route] || '预约时间';
  document.title += ' · Slotly 约时';
  window.scrollTo(0,0);
  try {
    if (route==='booking' || route==='move') {
      if (!/^[\w-]{32}$/.test(token)) throw new Error('无效的预约链接。');
      const item = await api('bookings/'+token);
      if (seq !== revision) return;
      services = item.services;
      if (route==='booking') return detail(item);
      moving = item;
      service = item.service;
      zone = admin ? HOST : item.zone;
      if (!zones.some(([key])=>key===zone)) zones.push([zone,zone]);
      selectedDay = '';
    }
    if (route === 'host' || route === 'mine') {
      const entries = route === 'host' ? await api('admin/bookings') : await loadMine();
      if (seq !== revision) return;
      list = entries.bookings;
      services = entries.services;
      capacity = admin ? {daily: entries.daily, today: entries.today} : null;
      filter = '';
      tab = 'next';
      return renderList();
    }
    if (route === 'schedule') {
      const result = await api('admin/schedule');
      if (seq !== revision) return;
      schedule = result;
      return editor();
    }
    await loadSlots();
  } catch (err) { if (seq === revision) showError(err); }
}
async function loadMine() {
  const items = await Promise.all(mineTokens().map(token => api('bookings/'+token).catch(error => {
    if (error.status === 404) return null;
    throw error;
  })));
  return {bookings:items.filter(Boolean), services:items.find(Boolean)?.services || []};
}
async function loadSlots() {
  const seq = ++revision;
  // An old time button must not submit under a newly selected zone or service.
  busy(true);
  const params = new URLSearchParams({service,zone});
  if (moving) params.set('moving',moving.token);
  try {
    const result = await api('availability?'+params);
    if (seq !== revision) return;
    availability = result;
    services = result.services;
    grouped = new Map();
    for (const item of result.slots) {
      if (!grouped.has(item.date)) grouped.set(item.date,[]);
      grouped.get(item.date).push(item);
    }
    if (!grouped.has(selectedDay)) selectedDay = result.slots[0]?.date || result.today;
    month = asMonth(selectedDay);
    slot = null;
    picker();
  } catch (err) { if (seq === revision) showError(err); }
  finally { if (seq === revision) busy(false); }
}
function profile() {
  const item = currentService();
  return `<aside class="profile">
    <img class="shore" src="/shore.svg" alt="">
    <div class="person"><img src="/lin.svg" alt="" width="66" height="66"><div><strong>林澈</strong><span>独立产品设计师</span></div></div>
    <div class="service">
      <div class="select-wrap heading"><h2>${item.title}</h2>${moving ? '' : icon('down')+
        '<select id="service" aria-label="选择咨询服务">'+services.map(s => `<option value="${s.id}"${selected(s.id,service)}>${s.title} · ${s.minutes} 分钟</option>`).join('')+'</select>'}
      </div>
      <div class="facts">
        <span>${icon('clock')}${item.minutes} 分钟</span><span>${icon('video')}线上会面</span>
      </div>
      <p>${item.description}</p>
    </div>
    <div class="profile-foot">${icon('leaf')}${availability.gap ? '会后留白 '+availability.gap+' 分钟' : '按预约时长安排'}</div>
  </aside>`;
}
function calendar() {
  const [y,m] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7;
  const count = new Date(Date.UTC(y,m,0)).getUTCDate();
  const first = asMonth(availability.today);
  const last = asMonth(availability.slots.at(-1)?.date || availability.today);
  let cells = '<span></span>'.repeat(offset);
  for (let n=1;n<=count;++n) {
    const day = month+'-'+pad(n);
    const isToday = day===availability.today;
    const isSelected = day===selectedDay && grouped.has(day);
    const slots = grouped.get(day)?.length || 0;
    cells += `<button data-a="day" data-value="${day}" class="day${isToday?' today':''}" aria-pressed="${isSelected}"
      aria-label="${dateLabel(day)}，${slots ? slots+' 个时段' : '不可预约'}"${disabled(!slots)}>${n}</button>`;
  }
  const ms = grouped.get(selectedDay)?.[0]?.start || Date.now();
  return `<section class="month">
    <div class="bar"><h2>${y} 年 ${m} 月</h2>
      <div class="arrows">
        <button data-a="month" data-value="-1" aria-label="上个月"${disabled(month<=first)}>${icon('prev')}</button>
        <button data-a="month" data-value="1" aria-label="下个月"${disabled(month>=last)}>${icon('next')}</button>
      </div>
    </div>
    <div class="cal">
      ${['一','二','三','四','五','六','日'].map(day=>`<span class="weekday">${day}</span>`).join('')}
      ${cells}
    </div>
    <div class="select-wrap zone">
      ${icon('globe')}<span>${esc(zoneText(zone,ms))}</span>${icon('down')}
      <select id="zone" aria-label="选择显示时区">${zones.map(([key])=>`<option value="${esc(key)}"${selected(zone,key)}>${esc(zoneText(key,ms))}</option>`).join('')}</select>
    </div>
  </section>`;
}
function slotList() {
  const slots = grouped.get(selectedDay) || [];
  const timeRows = slots.map(item => {
    const [h,m] = item.time.split(':');
    const value = use12 ? `${+h%12 || 12}:${m} ${+h>=12?'PM':'AM'}` : item.time;
    const repeated = slots.some(other=>other!==item && other.time===item.time);
    const offset = repeated ? offsetIn(zone,item.start) : '';
    return `<button data-a="slot" data-value="${item.start}">${value}${offset ? '<small>'+esc(offset)+'</small>':''}</button>`;
  }).join('');
  return `<section class="times" id="times">
    <div class="bar"><h2>${dateLabel(selectedDay)}</h2>
      <div class="format" aria-label="时间格式">${[12,24].map(v=>`<button aria-pressed="${use12===(v===12)}" data-a="clock" data-value="${v}">${v}h</button>`).join('')}</div>
    </div>
    ${slots.length ? `<div class="numbers">${slots.length} 个可约时段</div><div class="slots">${timeRows}</div>` :
      `<p class="none">${grouped.size ? '本月暂无可约时间，请尝试其他月份。' : '未来 '+availability.days+' 天暂无可约时间，请切换服务或调整开放时间。'}</p>`}
  </section>`;
}
function picker() {
  const hint = availability.notice === 1440 ? '24 小时' : availability.notice+' 分钟';
  main.innerHTML = `<div class="intro">
    <div><h1>${moving ? '重新选择时间' : '选择预约时间'}</h1>
      <p>${moving ? '原时段为 '+range(moving,zone)+'，确认改期后才会释放。' :
      '可预约未来 '+availability.days+' 天的时段'+(availability.notice ? '，至少提前 '+hint : '')+'。'}</p></div>
    ${moving ? `<a class="btn" href="${pathFor('booking')}/${token}">放弃改期</a>` : ''}
  </div>
  <div class="sheet picker">${profile()}${calendar()}${slotList()}</div>`;
}
function form() {
  const end = slot.start + currentService().minutes*60_000;
  main.innerHTML = `<div class="sheet picker confirm">
    ${profile()}
    <section class="details">
      <button class="text" data-a="back">${icon('prev')}重新选择时段</button>
      <h1>${moving?'确认改期':'填写预约信息'}</h1>
      <div class="summary">${icon('calendar')}<div><strong>${range({start:slot.start,end},zone)}</strong><small>${esc(zoneText(zone,slot.start))} · ${currentService().minutes} 分钟</small></div></div>
      <form id="book-form">
        ${moving ? `<p>预约人　${esc(moving.name)}<br>原时间　${range(moving,zone)}</p>` :
        `<div class="pair"><label>称呼<input name="name" placeholder="怎么称呼你" autocomplete="name" value="${esc(draft.name)}" maxlength="60" required></label>
        <label>邮箱<input name="email" placeholder="name@example.com" autocomplete="email" type="email" value="${esc(draft.email)}" maxlength="254" required></label></div>
        <label>会前备注 <em>选填</em><textarea name="note" rows="4" maxlength="800" placeholder="有想提前沟通的话题吗？">${esc(draft.note)}</textarea></label>`}
        <p class="small">本机演示不发送邮件，也不会生成真实会议链接。可在预约详情导出日历。</p>
        <div class="actions"><button class="primary">${moving?'确认改期':'确认预约'}</button><button type="button" data-a="back">返回</button></div>
      </form>
    </section>
  </div>`;
  window.scrollTo(0,0);
}

const statusOf = item => item.status === 'cancelled' ? 'cancel' : item.start > Date.now() ? 'next' : 'past';
const statusText = item => ({cancel:'已取消',next:'已确认',past:item.end>Date.now()?'进行中':'已结束'})[statusOf(item)];
const badge = item => `<span class="badge ${statusOf(item)}">${statusText(item)}</span>`;
const downloadIcs = token => `<a class="btn" href="/api/bookings/${token}.ics" download>${icon('calendar')}导出日历</a>`;
let current;
function detail(item) {
  current = item;
  const tz = admin ? HOST : item.zone;
  const editable = statusOf(item) === 'next';
  const heading = fresh==='book' ? '预约成功' : fresh==='move' ? '改期成功' : '预约详情';
  fresh = '';
  const service = serviceOf(item.service);
  main.innerHTML = `<div class="sheet result">
    <div class="bar"><a class="text" href="${admin?'#host':'#mine'}">${icon('prev')}${admin?'所有预约':'我的预约'}</a>
    <span class="small">编号 ${item.id.slice(0,8).toUpperCase()}</span></div>
    <div class="result-title"><h1>${heading}</h1>${badge(item)}</div>
    <section class="meeting"><img src="/lin.svg" width="54" height="54" alt=""><div><h2>${service.title}</h2><span>林澈 · ${service.minutes} 分钟 · 线上会面</span></div></section>
    <div class="summary">${icon('calendar')}<div><strong>${range(item,tz)}</strong><small>${esc(zoneText(tz,item.start))}</small>
      ${item.zone!==HOST ? `<small>${admin?'访客当地':'北京时间'}　${range(item,admin?item.zone:HOST)}</small>`:''}
    </div></div>
    <dl><dt>预约人</dt><dd>${esc(item.name)}</dd><dt>邮箱</dt><dd>${esc(item.email)}</dd>
      ${item.note?`<dt>备注</dt><dd>${esc(item.note)}</dd>`:''}
    </dl>
    <div class="actions">
      ${editable?`<a class="btn primary" href="${pathFor('move')}/${item.token}">改期</a>`:''}
      ${item.status==='confirmed' ? downloadIcs(item.token) : '<a class="btn primary" href="#book">再次预约</a>'}
      <button data-a="copy">${icon('copy')}复制管理链接</button>
      ${editable?'<button class="text danger" data-a="cancel">取消预约</button>':''}
    </div>
    <p class="small">管理链接仅在本机服务运行时可用。任何持有链接的人都可管理此预约。导出的是日历快照，改期后请重新导入。</p>
    <details><summary>预约记录（${item.history.length}）</summary>
      ${item.history.slice().reverse().map(row=>`<div class="log"><span>${instant(row.at,tz)}</span>
        <div>${row.action==='book'?'创建预约':row.action==='cancel'?'取消预约':'改期'} · ${instant(row.next??row.previous,tz)}</div></div>`).join('')}
    </details>
  </div>`;
}

function header(edit = false) {
  return `<div class="intro">
    <div><h1>${admin?'主理人工作台':'我的预约'}</h1>
    <p>${admin?'演示模式，未设置登录权限。所有排期均使用北京时间。':'这里记录了你在当前浏览器创建的预约。'}</p></div>
    ${admin?`<div class="tabs"><a href="#host"${!edit?' aria-current="page"':''}>全部预约</a><a href="#schedule"${edit?' aria-current="page"':''}>开放时间</a></div>`:
      '<a class="btn primary" href="#book">新建预约</a>'}
  </div>`;
}
function workload() {
  if (!capacity) return '';
  const {today,daily} = capacity;
  const used = new Map();
  for (const item of list) {
    if (item.status !== 'confirmed') continue;
    const date = dayIn(item.start,HOST);
    used.set(date,(used.get(date) || 0) + (item.end-item.start)/60000);
  }
  const days = Array.from({length:7},(_,n)=>{
    const date = new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
    const spent = used.get(date) || 0;
    const label = n ? dateLabel(date).replace(' · ',' ') : '今天';
    return `<div class="load-day"><small>${label}</small><strong>${spent} 分钟</strong>
      ${daily ? `<meter aria-label="${dateLabel(date)} 已用预算" min="0" max="${daily}" value="${Math.min(spent,daily)}"></meter>` : ''}
    </div>`;
  });
  return `<section class="sheet workload"><div class="bar"><h2>未来七天接待量</h2>
    <a class="text" href="#schedule">${daily?'每日预算 '+daily+' 分钟':'每日预算不限'} · 调整</a>
    </div><div class="weekload">${days.join('')}</div></section>`;
}
function renderList() {
  main.innerHTML = header()+workload()+`<section class="sheet manager">
    <div class="bar toolbar"><div class="switches">
      ${[['next','即将开始'],['past','历史'],['cancel','已取消']].map(([value,label])=>`<button aria-pressed="${tab===value}" data-a="tab" data-value="${value}">${label}<span>${list.filter(item=>statusOf(item)===value).length}</span></button>`).join('')}
    </div>
    <input type="search" aria-label="查找预约" id="search" value="${esc(filter)}" placeholder="搜索姓名、邮箱或服务"></div>
    <div id="items"></div></section>`;
  renderItems();
}
function renderItems() {
  const term = filter.trim().toLowerCase();
  const rows = list.filter(item => tab===statusOf(item) && [item.name,item.email,serviceOf(item.service).title].some(v=>v.toLowerCase().includes(term)))
    .sort((a,b)=>tab==='next'?a.start-b.start:b.start-a.start);
  document.querySelector('#items').innerHTML = rows.length ? rows.map(item=>{
    const tz = admin?HOST:item.zone;
    return `<a href="${pathFor('booking')}/${item.token}" class="record">
      <div><strong>${range(item,tz)}</strong><small>${esc(zoneText(tz,item.start))}</small></div>
      <div><strong>${serviceOf(item.service).title} · ${esc(item.name)}</strong><small>${esc(item.email)}</small></div>
      <div>${badge(item)}${icon('next')}</div>
    </a>`;
  }).join('') : `<div class="empty">${icon('calendar')}<h2>${term?'没有相符的记录':'这里还没有预约'}</h2>
    ${!term && tab==='next'?'<a class="btn" href="#book">选择一个时间</a>':''}</div>`;
}

const intervals = key => key.length===1 ? schedule.week[Number(key)] : schedule.overrides[key];
function hoursRow(key,title) {
  const times = intervals(key);
  const special = key.length>1;
  return `<div class="hours" data-day="${key}">
    <label class="check"><input type="checkbox" data-change="enable"${times.length?' checked':''}>${title}</label>
    <section>${!times.length ? '<span class="quiet">全天休息</span>' :
      times.map(([from,to],i)=>`<div class="interval">
        <input type="time" aria-label="${title} 第 ${i+1} 段开始时间" required step="900" data-i="${i}" data-pos="0" value="${esc(from)}">
        <span>至</span>
        <input type="time" aria-label="${title} 第 ${i+1} 段结束时间" required step="900" data-i="${i}" data-pos="1" value="${esc(to)}">
        <button type="button" data-a="remove-hours" data-value="${i}" aria-label="移除时段">${icon('close')}</button>
      </div>`).join('')}
    </section>
    <div class="row-actions">
      ${times.length && times.length<4 ? `<button type="button" data-a="add-hours" aria-label="${title} 添加时段">${icon('plus')}</button>`:''}
      ${special?'<button type="button" class="text danger" data-a="remove-day">删除</button>':''}
    </div>
  </div>`;
}
function selection(label,key,items) {
  return `<label>${label}<span class="native"><select id="${key}">${items.map(n=>`<option value="${n}"${selected(schedule[key],n)}>${n===1440?'24 小时':key==='daily' && n===0?'不限':n+' 分钟'}</option>`).join('')}</select>${icon('down')}</span></label>`;
}
function editor() {
  const overrides = Object.keys(schedule.overrides).sort();
  main.innerHTML = header(true)+`<form id="edit-form">
    <div class="edit-grid">
      <section class="sheet edit-panel">
        <h2>每周开放时间</h2>
        <p class="small">每天最多 4 段，起止时间精确到 15 分钟。访客可从每段起点起每 30 分钟选一次时间。</p>
        ${[1,2,3,4,5,6,0].map(i=>hoursRow(String(i),'周'+weekdays[i])).join('')}
      </section>
      <section class="settings">
        <div class="sheet edit-panel">
          <h2>会面节奏</h2>
          <div class="pair">${selection('提前预约','notice',[0,30,60,120,1440])}${selection('会后留白','gap',[0,15,30,60])}</div>
          ${selection('每日接待预算','daily',[0,60,90,120,180,240,360])}
          <p class="small">每日预算只计算会谈，按北京日期累计。会后留白期间不能安排下一场，留白不占预算。修改仅影响新预约及改期。</p>
        </div>
        <div class="sheet edit-panel">
          <h2>特殊日期</h2>
          <p class="small">添加后默认全天休息，勾选日期即可单独开放时段。删除后恢复每周规则。</p>
          <div class="add-date"><input type="date" id="override" aria-label="选择特殊日期" value="${schedule.today}" min="${schedule.today}" max="${schedule.through}"><button data-a="add-day" type="button">${icon('plus')}添加</button></div>
          ${overrides.map(key=>hoursRow(key,key)).join('')}
        </div>
        <div class="sheet save">
          <span>${icon('globe')}北京 · UTC+08:00</span>
          <button class="primary">保存排期</button>
          <p class="small">离开前请保存。已确认的预约不受排期修改影响。</p>
        </div>
      </section>
    </div>
  </form>`;
}
function modifyHours(action, target) {
  const key = target.closest('[data-day]')?.dataset.day;
  if (action === 'add-day') {
    const input = document.querySelector('#override');
    if (!input.value || !input.reportValidity()) return notify('请先选择一年内的日期。');
    if (Object.hasOwn(schedule.overrides,input.value)) return notify('这个日期已经设置过。');
    schedule.overrides[input.value] = [];
  } else if (action === 'remove-day') {
    delete schedule.overrides[key];
  } else {
    const spans = intervals(key);
    if (action === 'remove-hours') spans.splice(Number(target.dataset.value),1);
    if (action === 'add-hours') {
      const minutes = value => Number(value.slice(0,2))*60 + Number(value.slice(3));
      const show = value => pad(Math.floor(value/60))+':'+pad(value%60);
      const used = spans.map(span=>span.map(minutes)).sort((a,b)=>a[0]-b[0]);
      const last = Math.max(14*60,used.at(-1)[1]+60);
      const froms = [last,14*60,9*60, ...used.map(span=>span[1]),0];
      for (const from of froms) {
        if (used.some(([a,b])=>from>=a && from<b)) continue;
        const to = Math.min(from+120,used.find(span=>span[0]>from)?.[0] ?? 1425);
        if (to-from<30) continue;
        spans.push([show(from),show(to)]);
        spans.sort((a,b)=>a[0].localeCompare(b[0]));
        return editor();
      }
      return notify('当天剩余时间不足，请先调整已有时段。');
    }
    if (action === 'enable') {
      spans.length = 0;
      if (target.checked) spans.push(['09:00','12:00']);
    }
  }
  editor();
}
function confirmCancel() {
  dialog.innerHTML = `<h2 id="dialog-title">取消这次预约？</h2><p>${range(current,admin?HOST:current.zone)}<br>取消后将立即释放这个时段。</p>
    <div class="actions"><button id="stay" autofocus>保留预约</button><button class="primary" id="release">确认取消</button></div>`;
  dialog.querySelector('#stay').onclick = ()=>dialog.close();
  dialog.querySelector('#release').onclick = async event=>{
    event.currentTarget.disabled = true;
    const seq = revision;
    try {
      const result = await api('bookings/'+current.token,'PATCH',{action:'cancel',version:current.version});
      if (seq===revision) {
        detail(result);
        notify('已取消预约，时段已释放。');
      }
    } catch (err) {
      notify(err.message);
      if (err.status===409 && seq===revision) navigate();
    } finally { dialog.close(); }
  };
  dialog.showModal();
}

main.addEventListener('change', event => {
  const input = event.target;
  if (input.id === 'service' || input.id === 'zone') {
    if (input.id==='service') service = input.value;
    else zone = input.value;
    return loadSlots();
  }
  if (input.dataset.change === 'enable') return modifyHours('enable',input);
  if (input.type==='time') {
    const spans = intervals(input.closest('[data-day]').dataset.day);
    spans[Number(input.dataset.i)][Number(input.dataset.pos)] = input.value;
  }
  if (['gap','notice','daily'].includes(input.id)) schedule[input.id] = Number(input.value);
});
main.addEventListener('input',event=>{
  if (event.target.id==='search') {
    filter = event.target.value;
    renderItems();
  }
  if (event.target.closest('#book-form')) draft[event.target.name] = event.target.value;
});
main.addEventListener('click',async event=>{
  const target = event.target.closest('[data-a]');
  if (!target || pending) return;
  const {a,value} = target.dataset;
  // Replacing calendar markup also removes the key's original target.
  const keyboard = event.detail===0;
  const land = selector => {if(keyboard) document.querySelector(selector)?.focus();};
  switch(a) {
    case 'reload': return navigate();
    case 'day':
      selectedDay = value;
      picker();
      if (keyboard) land('#times [data-a="slot"]');
      else if (matchMedia('(max-width: 750px)').matches) document.querySelector('#times').scrollIntoView({block:'nearest'});
      break;
    case 'month': {
      month = asMonth(month,Number(value));
      selectedDay = [...grouped.keys()].find(day=>day.startsWith(month)) || month+'-01';
      picker();
      land('.day[aria-pressed="true"], .month .day:not(:disabled)');
      if (!grouped.has(selectedDay)) land('.month [data-a="month"]:not(:disabled)');
      break;
    }
    case 'clock':
      use12 = value==='12';
      document.querySelector('#times').outerHTML = slotList();
      land('#times [data-a="clock"][aria-pressed="true"]');
      break;
    case 'slot':
      slot = grouped.get(selectedDay).find(row => row.start===Number(value));
      form();
      land('#book-form input[name="name"], #book-form .primary');
      break;
    case 'back': {
      const previous=slot?.start;
      slot = null;
      picker();
      land('[data-a="slot"][data-value="'+previous+'"]');
      break;
    }
    case 'copy': {
      const url = location.origin+'/#booking/'+current.token;
      try {
        await navigator.clipboard.writeText(url);
        notify('已复制本机管理链接。');
      } catch { window.prompt('请手动复制本机管理链接',url); }
      break;
    }
    case 'cancel': return confirmCancel();
    case 'tab':
      tab = value;
      renderList();
      break;
    case 'add-hours': case 'remove-hours': case 'add-day': case 'remove-day':
      modifyHours(a,target);
      break;
  }
});
main.addEventListener('submit',async event=>{
  event.preventDefault();
  if (pending) return;
  const seq = revision;
  const booking = event.target.id==='book-form';
  const payload = Object.fromEntries(new FormData(event.target));
  busy(true);
  try {
    if (booking) {
      const isMove = !!moving;
      const result = isMove ?
        await api('bookings/'+moving.token,'PATCH',{action:'move',start:slot.start,zone,version:moving.version}) :
        await createBooking({...payload,start:slot.start,zone,service});
      if (!isMove) remember(result.token);
      if (seq !== revision) return;
      attempt = null;
      fresh = isMove ? 'move' : result.replayed ? '' : 'book';
      if (result.replayed) notify('已找回原预约，请核对当前时间与状态。');
      location.hash = pathFor('booking')+'/'+result.token;
    } else {
      const result = await api('admin/schedule','PUT',schedule);
      if (seq !== revision) return;
      schedule = result;
      editor();
      notify('排期已保存。');
    }
  } catch (err) {
    if (seq !== revision) return;
    const uncertain = booking && !moving && (!err.status || err.status >= 500);
    notify(uncertain ? '未确认预约结果。请保留本页和原信息，再次点击确认预约。' : err.message);
    if (booking && err.status===409) {
      busy(false);
      if (moving) await navigate();
      else await loadSlots();
    }
  } finally { if (seq===revision) busy(false); }
});
document.querySelector('header').addEventListener('click', event=>{
  const anchor=event.target.closest('a');
  if (anchor && anchor.hash===location.hash) navigate();
});
window.addEventListener('hashchange',navigate);
navigate();

