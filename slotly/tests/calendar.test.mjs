import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DAY, MIN, HOST, HORIZON, defaultSchedule, candidates, getService, validateSchedule, formatIn, listFree} from '../lib/calendar.mjs';

const monday = Date.parse('2026-03-02T00:00:00Z'); // 08:00 in Shanghai
const selected = getService('design');
const slots = (rules, now=monday, service=selected) => [...candidates(rules,service,now)];
const format = formatIn(HOST);

test('生成六周时间，周日休息，提前一小时的边界可约', () => {
  const entries = slots(defaultSchedule());
  assert.equal(entries.length, 6*(5*14+8));
  assert.equal(entries[0].start, monday+60*MIN);
  assert.equal(entries.at(-1).start < monday + HORIZON*DAY, true);
  assert.equal(entries.some(row=>new Date(format(row.start).date).getUTCDay()===0),false);
  assert.equal(slots(defaultSchedule(),monday+1)[0].start,monday+90*MIN);
});

test('时段按服务长度裁剪，会后留白可以延伸到下班后', () => {
  const rules = defaultSchedule();
  rules.overrides['2026-03-02'] = [['09:15','10:15']];
  const half = slots(rules);
  assert.deepEqual(half.slice(0,2).map(e=>format(e.start).time),['09:15','09:45']);
  assert.equal(format(half[1].until).time,'10:30');
  const hour = slots(rules,monday,getService('studio'));
  assert.equal(format(hour[0].end).time,'10:15');
  assert.equal(format(hour[1].start).date,'2026-03-03');
});

test('特殊日期优先于每周规则，过期例外在保存时清理', () => {
  const rules = defaultSchedule();
  rules.overrides = {'2026-03-01':[], '2026-03-02':[], '2026-03-08':[['12:00','12:30']]};
  const data = validateSchedule(rules,monday);
  assert.equal(Object.hasOwn(data.overrides,'2026-03-01'),false);
  const entries = slots(data);
  assert.equal(format(entries[0].start).date,'2026-03-03');
  assert.equal(entries.filter(e=>format(e.start).date==='2026-03-08').length,1);
});

test('拒绝非法日期、错误分钟、重叠排期和越界配置', () => {
  const invalid = [
    {overrides:{'2026-02-31':[]}}, {overrides:{'2030-02-01':[]}}, {overrides:{'2026-03-02':[['09:07','09:45']]}},
    {week:Array(7).fill([['09:00','10:00'],['09:30','11:00']])},
    {week:Array(7).fill([['09:00','09:15']])}, {week:[]}, {notice:-1}, {gap:999}
  ];
  for (const input of invalid) assert.throws(()=>validateSchedule({...defaultSchedule(),...input},monday), {status:400});
  assert.throws(()=>formatIn('bad/zone'),{status:400});
  assert.throws(()=>formatIn('+08:30'),{status:400});
  assert.throws(()=>getService(''),{status:400});
});

test('跨越纽约夏令时，上海时刻固定，纽约时间按日期换算', () => {
  const ny = formatIn('America/New_York');
  assert.deepEqual(ny(monday+60*MIN),{date:'2026-03-01',time:'20:00'});
  assert.deepEqual(ny(monday+7*DAY+60*MIN),{date:'2026-03-08',time:'21:00'});
  const a = listFree(defaultSchedule(),selected,monday,HOST,[]);
  const b = listFree(defaultSchedule(),selected,monday,'America/New_York',[]);
  assert.deepEqual(a.slots.map(s=>s.start), b.slots.map(s=>s.start));
  assert.notEqual(a.slots[0].date,b.slots[0].date);
});

test('顺序扫描与逐一判断结果一致，覆盖跨日、间隙和边界', () => {
  for (const gap of [0,15,30,60]) {
    const rules = {...defaultSchedule(),gap};
    const busy = Array.from({length:97},(_,i)=>({start:monday+((i*131)+25)*MIN, until:monday+((i*131)+25+15*(i%5+1))*MIN}));
    const expected = slots(rules).filter(t=>!busy.some(b=>t.start < b.until && b.start < t.until)).map(t=>t.start);
    const actual = listFree(rules,selected,monday,HOST,busy).slots.map(t=>t.start);
    assert.deepEqual(actual,expected);
  }
});
