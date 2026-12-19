const DAY = 86400000;
const TZ = 8 * 3600000;
export const count = value => value.toLocaleString('zh-CN');
export const pct = (n,max) => (max ? (100*n/max).toFixed(1).replace(/\.0$/,'') : '0') + '%';
export const local = t => new Date(t + TZ).toISOString().slice(0,16);
export const date = t => local(t).replace('T',' ');
export const palette = ['#5b50df','#26b79f','#ffaf52','#a6b3c9'];
const labels = ['桌面端','手机','平板','机器人'];
export const deviceColor = label => palette[labels.indexOf(label)] || palette[3];

export function channelReport(data, campaign, {redact=false}={}) {
  const links = data.links.filter(l=>l.campaign===campaign).sort((a,b)=>b.hits-a.hits||a.id-b.id);
  if (!links.length) return '未找到渠道组';
  // Stable aliases follow creation order even when the ranking changes.
  const ids=links.map(l=>l.id).sort((a,b)=>a-b);
  const label=l=>redact?'入口 '+(ids.indexOf(l.id)+1):l.channel;
  const total = links.reduce((sum,l)=>sum+l.hits,0);
  const demo = links.reduce((sum,l)=>sum+l.demoHits,0);
  const offline = links.filter(l=>!l.active || (l.expiresAt && l.expiresAt <= data.now));
  return [
    redact ? '渠道简报 · 已隐藏名称' : links[0].title + ' · 渠道简报',
    date(data.start) + ' 至 ' + date(data.now) + '（北京时间）',
    (data.scope==='live'?'仅实测':'全部数据')+' · '+(data.excludeBots?'已排除识别为机器人的请求':'包含可能的机器人访问'),
    '总访问 ' + count(total) + ' 次，其中实测 ' + count(total-demo) + ' 次，演示 ' + count(demo) + ' 次。',
    ...links.map(l=>'· '+label(l)+'  '+count(l.hits)+' 次，占 '+pct(l.hits,total)),
    offline.length ? '当前暂停或过期的入口有 '+offline.map(label).join('、')+'。各入口开放时长可能不同。' : '',
    '按入口统计已记录的跳转请求，可能包含重复点击。点击占比不能代表转化率。'
  ].filter(Boolean).join('\n');
}

export function donut(data,total) {
  let offset = 0;
  const sum = data.map(({label,count:n}) => {
    const part = 100*n/total;
    const gap = data.length === 1 ? 0 : Math.min(.62,part/4);
    const path = '<circle cx="80" cy="80" r="68" stroke-width="20" stroke="'+deviceColor(label)+'" pathLength="100" stroke-dasharray="'+(part-gap)+' '+(100-part+gap)+'" stroke-dashoffset="'+(-offset)+'"/>';
    offset += part;
    return path;
  }).join('');
  return '<svg viewBox="0 0 160 160" aria-hidden="true" fill="none">'+
    '<circle cx="80" cy="80" r="68" stroke="#f0f1f8" stroke-width="19"/><g transform="rotate(-90 80 80)">'+ sum +'</g></svg>';
}

// One monotone cubic segment per interval; flat endpoints prevent local overshoots.
export function curve(points) {
  if (!points.length) return '';
  let d = 'M' + points[0].join(' ');
  for (let i=1; i<points.length; i++) {
    const [x0,y0] = points[i-1], [x1,y1] = points[i];
    const m = (x1-x0)*.4;
    d += ' C'+(x0+m)+' '+y0+' '+(x1-m)+' '+y1+' '+x1+' '+y1;
  }
  return d;
}

export function tickSize(peak) {
  const base = 10 ** Math.floor(Math.log10(Math.max(1,peak/4)));
  return base * [1,1.5,2,2.5,3,4,5,6,8,10].find(k => (k*base) % 1 === 0 && 4*k*base >= peak);
}

export function drawTrend(el,{current,prior,step,start,now}) {
  const w = Math.max(190,el.clientWidth), h = 212;
  const max = Math.max(...current,...prior);
  const interval = tickSize(max);
  const left = String(4*interval).length*7+15, bottom=h-31, right=w-21;
  const gaps = current.length-1;
  const x = i => left + (right-left)*i/gaps;
  const y = v => bottom-(bottom-12)*v/(4*interval);
  const last = Math.min(gaps, Math.floor((now-start)/step));
  const dots = current.slice(0,last+1).map((n,i) => [x(i),y(n)]);
  const label = i => step === DAY ? local(start+i*step).slice(5,10).replace('-','/') : String(i).padStart(2,'0')+':00';
  const path = curve(dots);
  const comparison = curve(prior.map((n,i)=>[x(i),y(n)]));
  const labels = Array.from({length:5},(_,i)=>{
    const value = i*interval;
    return '<text x="0" y="'+(y(value)+4)+'">'+count(value)+'</text><path stroke="#e7e9f1" stroke-dasharray="'+(i?'3 4':'none')+'" d="M'+left+' '+y(value)+'H'+right+'"/>';
  });
  const marks = Math.max(2,Math.min(gaps, Math.floor((right-left)/65)));
  for (let i=0;i<=marks;i++) {
    const n = Math.round(i*gaps/marks);
    labels.push('<text text-anchor="middle" x="'+x(n)+'" y="'+(h-5)+'">'+label(n)+'</text>');
  }
  el.innerHTML = '<svg viewBox="0 0 '+w+' '+h+'" height="'+h+'" width="100%" role="img" aria-label="本期和上一期的访问量比较">'+
    '<defs><linearGradient id="wave" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#6850e8" stop-opacity=".22"/><stop offset="1" stop-color="#6850e8" stop-opacity=".01"/></linearGradient></defs>'+
    '<g font-size="12" fill="#758197">'+labels.join('')+'</g>'+
    '<path fill="url(#wave)" d="'+path+' L'+x(last)+' '+bottom+' H'+x(0)+' Z"/>'+
    '<path fill="none" stroke="#adb8cf" stroke-width="2" stroke-dasharray="4 6" stroke-linecap="round" d="'+comparison+'"/>'+
    '<path fill="none" stroke="#5847dc" stroke-width="3" stroke-linecap="round" d="'+path+'"/>'+
    dots.map(([a,b],i) => gaps < 10 || i === last ? '<circle fill="#5a4ae1" stroke="white" stroke-width="2" cx="'+a+'" cy="'+b+'" r="4.7"/>' : '').join('')+
    '<line id="mark" y1="0" y2="'+bottom+'" stroke="#9488eb" stroke-dasharray="3 3" visibility="hidden"/></svg><div class="tip" role="status" aria-atomic="true" hidden></div>';
  const line = el.querySelector('#mark'), tip = el.querySelector('.tip');
  const hide = () => { tip.hidden=true; line.setAttribute('visibility','hidden'); };
  let selected = Math.min(last,Number(el.dataset.index ?? last));
  const show = index => {
    selected = Math.min(gaps,Math.max(0,index));
    el.dataset.index=selected;
    const i = selected, px=x(i);
    line.setAttribute('visibility','visible');
    line.setAttribute('x1',px);line.setAttribute('x2',px);
    tip.hidden=false;
    tip.style.left=Math.min(w-135,Math.max(0,px-64))+'px';
    tip.innerHTML='<b>'+label(i)+'</b><div>本期 <strong>'+(i>last?'—':count(current[i]))+'</strong></div><div>上期 <strong>'+count(prior[i])+'</strong></div>';
  };
  el.onpointermove = e => show(Math.round((e.clientX-el.getBoundingClientRect().left-left)*gaps/(right-left)));
  el.onpointerleave = () => {if(document.activeElement!==el) hide();};
  if(document.activeElement===el) show(selected);
  el.onfocus = () => show(selected);
  el.onblur = hide;
  el.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const keys={ArrowLeft:selected-1,ArrowRight:Math.min(last,selected+1),Home:0,End:last};
    if (Object.hasOwn(keys,e.key)) {
      e.preventDefault();
      show(keys[e.key]);
    }
    if (e.key==='Escape') hide();
  };
}
