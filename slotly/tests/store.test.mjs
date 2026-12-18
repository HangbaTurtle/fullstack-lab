import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openStore} from '../lib/store.mjs';
import {MIN, HOST} from '../lib/calendar.mjs';
import {asIcs,fold} from '../lib/ical.mjs';

const now = Date.parse('2026-03-02T00:00:00Z');
const start = now + 60*MIN;
const guest = {name:'演示访客', email:'test@example.com', zone:HOST, service:'design', start};
function memory(t) {
  const store = openStore(':memory:',()=>now);
  t.after(store.close);
  return store;
}
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(),'slotly-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'test.sqlite');
}

test('跨服务的会后留白被占用，边界可以连续预约', t => {
  const store = memory(t);
  const row = store.create({...guest,service:'review'});
  assert.equal(row.until, start+60*MIN);
  assert.throws(()=>store.create({...guest,start:start+30*MIN}),{status:409});
  assert.equal(store.available('design',HOST).slots[0].start,row.until);
  assert.equal(store.create({...guest,start:row.until}).start,row.until);
});

test('向前插入的会后留白也不能侵入旧时段', t => {
  const store = memory(t);
  store.create({...guest,start:start+30*MIN});
  assert.throws(()=>store.create(guest),{status:409});
  store.updateSchedule({...store.schedule(),gap:0});
  assert.equal(store.create(guest).until,start+30*MIN);
  assert.equal(store.list()[1].until,start+75*MIN);
});

test('同一预约改期允许与旧时段重叠，失败后仍保留原预约', t => {
  const store = memory(t);
  const row = store.create({...guest,service:'studio'});
  store.create({...guest,start:start+120*MIN});
  const slots = store.available('studio',HOST,row.token).slots;
  assert.equal(slots[0].start,start+30*MIN);
  const request = {action:'move',version:1,zone:'UTC'};
  assert.throws(()=>store.change(row.token,{...request,start:start+60*MIN}),{status:409});
  assert.deepEqual(store.details(row.token),row);
  const moved = store.change(row.token,{...request,start:start+30*MIN});
  assert.equal(moved.version,2);
  assert.equal(moved.id,row.id);
  assert.deepEqual(moved.history.map(h=>h.action),['book','move']);
  assert.equal(moved.history[1].previous,start);
  assert.throws(()=>store.change(row.token,{action:'cancel',version:1}),{status:409});
  assert.equal(store.details(row.token).status,'confirmed');
});

test('取消释放时段，重复取消不会写入额外历史', t => {
  const store = memory(t);
  const row = store.create(guest);
  const canceled = store.change(row.token,{action:'cancel',version:1});
  assert.equal(canceled.status,'cancelled');
  assert.throws(()=>asIcs(canceled),{status:409});
  assert.throws(()=>store.change(row.token,{action:'cancel',version:2}),{status:409});
  assert.equal(store.details(row.token).history.length,2);
  assert.equal(store.create(guest).start,start);
});

test('已开始的预约不能再改期或取消',t=>{
  let clock = now;
  const store = openStore(':memory:',()=>clock);
  t.after(store.close);
  const row = store.create(guest);
  clock = start;
  assert.throws(()=>store.change(row.token,{action:'cancel',version:1}),{status:409});
  assert.throws(()=>store.available('design',HOST,row.token),{status:409});
});

test('排期版本冲突被拒，旧页面提交时重新检查可约性',t=>{
  const store=memory(t);
  const initial=store.schedule();
  store.updateSchedule({...initial,overrides:{'2026-03-02':[]}});
  assert.throws(()=>store.updateSchedule(initial),{status:409});
  assert.throws(()=>store.create(guest),{status:409});
  assert.equal(store.list().length,0);
});

test('按主理人日期结算接待预算，跨时区预约及改期、取消正确返还', t=>{
  const store=memory(t);
  store.updateSchedule({...store.schedule(),daily:60,gap:15});
  const a=store.create({...guest,zone:'America/New_York'}); // Sunday night in New York, Monday in China.
  const late=start+8*60*MIN;
  const allowed=store.available('design',HOST).slots;
  assert.equal(allowed.some(s=>s.start===late),true);
  assert.equal(store.available('review',HOST).slots.some(s=>s.start===late),false);
  assert.throws(()=>store.create({...guest,start:late,service:'review'}),{status:409});
  const b=store.create({...guest,start:late}); // 60 minutes, excluding breaks.
  assert.equal(store.available('design',HOST).slots[0].date,'2026-03-03');
  store.change(b.token,{action:'move',version:1,start:start+300*MIN,zone:HOST});
  store.change(b.token,{action:'move',version:2,start:start+1440*MIN,zone:HOST});
  assert.equal(store.available('design',HOST).slots[0].date,'2026-03-02');
  store.change(a.token,{action:'cancel',version:1});
  assert.equal(store.available('studio',HOST).slots[0].start,start);
  assert.throws(()=>store.updateSchedule({...store.schedule(),daily:9999}),{status:400});
});

test('已结束的预约仍占用当日预算，关闭预算开关后恢复空余时段',t=>{
  let clock=now;
  const store=openStore(':memory:',()=>clock);
  t.after(store.close);
  store.updateSchedule({...store.schedule(),daily:60});
  store.create({...guest,service:'studio'});
  clock=start+120*MIN;
  assert.equal(store.available('design',HOST).slots[0].date,'2026-03-03');
  store.updateSchedule({...store.schedule(),daily:0});
  assert.equal(store.available('design',HOST).slots[0].date,'2026-03-02');
});

test('无效输入被拒绝，不信任客户端传入的结束时间和状态', t=>{
  const store=memory(t);
  for (const bad of [{email:'a'}, {name:' '}, {note:'a'.repeat(801)}, {start:'11:00'}, {zone:'Fake/Zone'}, {service:77}]) {
    assert.throws(()=>store.create({...guest,...bad}),{status:400});
  }
  assert.throws(()=>store.create({...guest,start:start+1}),{status:409});
  const result=store.create({...guest,end:start+2,status:'cancelled'});
  assert.equal(result.end,start+30*MIN);
  assert.equal(result.status,'confirmed');
});

test('数据关闭重开仍在，数据库触发器阻止绕开业务层的重叠更新', t=>{
  const file=temp(t);
  const first=openStore(file,()=>now);
  const row=first.create(guest);
  const second=first.create({...guest,start:start+90*MIN});
  first.close();
  const direct=new DatabaseSync(file);
  try {
    assert.throws(()=>direct.prepare('UPDATE bookings SET start=? WHERE id=?').run(start+30*MIN,second.id),/slot_overlap/);
  } finally {direct.close();}
  const again=openStore(file,()=>now);
  try {
    assert.deepEqual(again.details(row.token),row);
    assert.equal(again.list().length,2);
  } finally {again.close();}
});

test('ICS 按 UTF-8 字节折行，改期后复用 UID 并增加序号，隐去备注和管理令牌', t=>{
  const store=memory(t);
  const row=store.create({...guest,name:'中文，测试;,'.repeat(6),note:'private-comment'});
  const ics=asIcs(row);
  assert.ok(ics.includes('DTSTART:20260302T010000Z'));
  assert.ok(ics.includes('DTEND:20260302T013000Z'));
  assert.ok(ics.includes('SEQUENCE:0'));
  assert.ok(!ics.includes(row.token) && !ics.includes(row.note) && !ics.includes(row.email));
  assert.ok(ics.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
  const sample='日历与时间📅'.repeat(20);
  assert.equal(fold(sample).replaceAll('\r\n ',''),sample);
  const moved=store.change(row.token,{action:'move',version:1,start:start+120*MIN,zone:'UTC'});
  assert.ok(asIcs(moved).includes('UID:'+row.id+'@slotly.local'));
  assert.ok(asIcs(moved).includes('SEQUENCE:1'));
});
