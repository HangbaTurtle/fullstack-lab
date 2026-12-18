// All stored instants are UTC epoch milliseconds. Intervals are half-open.
export const MIN = 60_000;
export const DAY = MIN * 1440;
export const HOST = 'Asia/Shanghai';
export const HORIZON = 42;
const HOST_OFFSET = 8 * 60 * MIN; // Only modern, forward-looking schedules in China.
export const SERVICES = [
  { id: 'design', title: '产品设计咨询', minutes: 30, description: '带上你的产品想法或界面草稿，一起梳理体验问题，找到下一步的设计方向。' },
  { id: 'review', title: '作品集评审', minutes: 45, description: '从项目叙事、信息层级到视觉细节，逐页看作品，给出有针对性的修改建议。' },
  { id: 'studio', title: '项目深度沟通', minutes: 60, description: '聊聊你的项目目标、用户和现有资源，确定工作范围与合作节奏。' }
];

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function assert(ok, message, status = 400) {
  if (!ok) throw new Problem(status, message);
}
export function getService(id) {
  const service = SERVICES.find(item => item.id === id);
  assert(service, '请选择有效的预约服务。');
  return service;
}
export function formatIn(zone) {
  assert(typeof zone === 'string' && /^(UTC|[a-zA-Z_+-]+(\/[\w+-]+)+)$/.test(zone) && zone.length <= 80, '时区格式不正确。');
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
  } catch {
    throw new Problem(400, '这个时区暂不支持。');
  }
  return ms => {
    const parts = fmt.formatToParts(ms);
    const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return { date: values.year + '-' + values.month + '-' + values.day, time: values.hour + ':' + values.minute };
  };
}
export function hostDay(ms) {
  return new Date(ms + HOST_OFFSET).toISOString().slice(0, 10);
}
export function defaultSchedule() {
  return {
    version: 1, notice: 60, gap: 15, daily: 180,
    week: Array.from({ length: 7 }, (_, i) => {
      if (i === 0) return [];
      if (i === 6) return [['10:00', '12:00'], ['14:00', '16:00']];
      return [['09:00', '12:00'], ['14:00', '18:00']];
    }),
    overrides: {}
  };
}
const toMinute = text => Number(text.slice(0,2)) * 60 + Number(text.slice(3));
function normalizeIntervals(arr) {
  assert(Array.isArray(arr) && arr.length <= 4, '每天最多可以有 4 个时间段。');
  const list = arr.map(pair => {
    assert(Array.isArray(pair) && pair.length === 2 &&
      pair.every(s => typeof s === 'string' && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(s)),
    '请按 15 分钟的整数倍填写起止时间。');
    assert(toMinute(pair[1]) - toMinute(pair[0]) >= 30, '每段至少 30 分钟，结束时间须晚于开始时间。');
    return pair;
  }).sort((a,b) => a[0].localeCompare(b[0]));
  for (let i = 1; i < list.length; ++i) {
    assert(list[i-1][1] <= list[i][0], '同一天的可约区间不能重叠。');
  }
  return list;
}
export function validateSchedule(input, now) {
  const {week, overrides, notice, gap, daily = 0, version} = input;
  assert([0,60,90,120,180,240,360].includes(daily), '请选择有效的每日接待预算。');
  assert([0, 30, 60, 120, 1440].includes(notice), '请选择有效的提前预约时长。');
  assert([0, 15, 30, 60].includes(gap), '请选择有效的会后缓冲。');
  assert(Array.isArray(week) && week.length === 7, '周排期需要包含完整七天。');
  assert(overrides && typeof overrides === 'object' && !Array.isArray(overrides) &&
    Object.keys(overrides).length <= 366, '特殊日期设置无效。');
  const normalized = {};
  for (const [date, arr] of Object.entries(overrides)) {
    assert(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date &&
      date <= hostDay(now + 365 * DAY), '特殊日期须有效且在一年内。');
    if (date >= hostDay(now)) normalized[date] = normalizeIntervals(arr);
  }
  return {version: version + 1, week: week.map(normalizeIntervals), overrides: normalized, notice, gap, daily};
}

/** Enumerate in the host's time zone. Only the final display step uses the visitor's zone. */
export function* candidates(rules, service, now, used = new Map()) {
  const first = Date.parse(hostDay(now));
  for (let n = 0; n < HORIZON; ++n) {
    const day = new Date(first + n * DAY);
    const key = day.toISOString().slice(0, 10);
    // Capacity counts conversation time, not breaks. Grouping always follows the host's date.
    if (rules.daily && (used.get(key) ?? 0) + service.minutes > rules.daily) continue;
    const hours = rules.overrides[key] ?? rules.week[day.getUTCDay()];
    for (const [from, to] of hours) {
      for (let m = toMinute(from); m + service.minutes <= toMinute(to); m += 30) {
        const start = day.getTime() - HOST_OFFSET + m * MIN;
        if (start <= now || start < now + rules.notice * MIN) continue;
        const end = start + service.minutes * MIN;
        yield { start, end, until: end + rules.gap * MIN };
      }
    }
  }
}

export function listFree(rules, service, now, zone, busy, previous = null, used = new Map()) {
  const local = formatIn(zone);
  const slots = [];
  let edge = 0;
  for (const slot of candidates(rules, service, now, used)) {
    // Busy periods are ordered and disjoint by the database invariant.
    while (edge < busy.length && busy[edge].until <= slot.start) ++edge;
    if (edge < busy.length && busy[edge].start < slot.until) continue;
    if (slot.start !== previous) slots.push({ start: slot.start, ...local(slot.start) });
  }
  return {
    zone, today: local(now).date, hostZone: HOST, services: SERVICES, slots,
    notice: rules.notice, gap: rules.gap, days: HORIZON
  };
}
