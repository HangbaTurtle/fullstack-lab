import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DAY, MIN, HORIZON, Problem, assert, getService, formatIn, defaultSchedule, validateSchedule, hostDay, candidates, listFree } from './calendar.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const requestPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function validateGuest(input) {
  const { name, email, note = '' } = input;
  assert(typeof name === 'string' && name.trim().length > 0 && name.length <= 60 && !/[\x00-\x1f]/.test(name), '请填写 1–60 个字符的称呼。');
  assert(typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()), '请检查邮箱地址。');
  assert(typeof note === 'string' && note.length <= 800 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(note), '备注请控制在 800 字以内。');
  return {name: name.trim(), email: email.trim(), note: note.trim()};
}

export function openStore(file = ':memory:', clock = Date.now) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, service TEXT NOT NULL,
      start INTEGER NOT NULL, end INTEGER NOT NULL, until INTEGER NOT NULL,
      zone TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, note TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('confirmed','cancelled')),
      version INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
      CHECK(start < end AND end <= until)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS booking_time ON bookings(start, until) WHERE status='confirmed';
    CREATE TABLE IF NOT EXISTS booking_requests (
      requestHash TEXT PRIMARY KEY, payloadHash TEXT NOT NULL,
      bookingId TEXT NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS history (
      seq INTEGER PRIMARY KEY, bookingId TEXT NOT NULL REFERENCES bookings(id),
      action TEXT NOT NULL, previous INTEGER, next INTEGER, at INTEGER NOT NULL
    ) STRICT;`);
  // Defense in depth: even a raw SQL writer must respect the interval invariant.
  for (const verb of ['INSERT', 'UPDATE']) {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS guard_${verb} BEFORE ${verb} ON bookings
      WHEN NEW.status = 'confirmed' AND EXISTS (
        SELECT 1 FROM bookings WHERE status='confirmed' AND id<>NEW.id
        AND start < NEW.until AND until > NEW.start
      ) BEGIN SELECT RAISE(ABORT,'slot_overlap'); END;`);
  }
  db.prepare('INSERT OR IGNORE INTO settings VALUES(1, ?)').run(JSON.stringify(defaultSchedule()));

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work(clock());
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      if (err.message === 'slot_overlap') throw new Problem(409, '这个时段已被预约，请选择其他时间。');
      throw err;
    }
  }
  function schedule(now = clock()) {
    const value = JSON.parse(db.prepare('SELECT config FROM settings WHERE id=1').get().config);
    value.daily ??= 0;
    value.today = hostDay(now);
    value.through = hostDay(now + 365 * DAY);
    for (const key of Object.keys(value.overrides)) if (key < value.today) delete value.overrides[key];
    return value;
  }
  function updateSchedule(input) {
    return transaction(now => {
      const current = schedule(now);
      assert(input.version === current.version, '排期已在其他页面修改，请刷新后重试。', 409);
      const rules = validateSchedule(input, now);
      db.prepare('UPDATE settings SET config=? WHERE id=1').run(JSON.stringify(rules));
      return schedule(now);
    });
  }
  function lookup(token) {
    const row = db.prepare('SELECT * FROM bookings WHERE token=?').get(token);
    assert(row, '没有找到这份预约，请检查管理链接。', 404);
    return row;
  }
  function details(token) {
    const row = lookup(token);
    row.history = db.prepare('SELECT action,previous,next,at FROM history WHERE bookingId=? ORDER BY seq').all(row.id);
    return row;
  }
  function record(id, action, previous, next, now) {
    db.prepare('INSERT INTO history (bookingId,action,previous,next,at) VALUES (?,?,?,?,?)').run(id, action, previous, next, now);
  }
  function requireFuture(booking, now) {
    assert(booking.status === 'confirmed' && booking.start > now, '预约已取消或已开始，不能继续修改。', 409);
  }
  function usage(now, except = '') {
    const rows = db.prepare(`SELECT start,end FROM bookings WHERE status='confirmed'
      AND start>=? AND start<? AND id<>?`).all(now - DAY, now + (HORIZON+1)*DAY, except);
    const used = new Map();
    for (const row of rows) {
      const key = hostDay(row.start);
      used.set(key, (used.get(key) ?? 0) + (row.end - row.start) / MIN);
    }
    return used;
  }
  function available(serviceId, zone, moving) {
    const now = clock();
    const service = getService(serviceId);
    const old = moving ? lookup(moving) : null;
    if (old) {
      requireFuture(old, now);
      assert(old.service === serviceId, '改期时不能切换服务。');
    }
    const busy = db.prepare(`SELECT start,until FROM bookings
      WHERE status='confirmed' AND until>? AND start<? AND id<>? ORDER BY start`)
      .all(now, now + (HORIZON + 1) * DAY, old?.id ?? '');
    return listFree(schedule(now), service, now, zone, busy, old?.start, usage(now, old?.id));
  }

  // This check runs again under BEGIN IMMEDIATE. The earlier availability is only a hint.
  function reserveSlot(serviceId, start, zone, now, old = null) {
    formatIn(zone);
    const service = getService(serviceId);
    assert(Number.isSafeInteger(start), '请选择有效的预约时间。');
    assert(start !== old?.start, '请选择新的预约时段。');
    const rules = schedule(now);
    const used = usage(now, old?.id);
    if (rules.daily && start >= now && start <= now + (HORIZON+1)*DAY) {
      assert((used.get(hostDay(start)) ?? 0) + service.minutes <= rules.daily,
        '这一天的剩余接待时间不足，请选择其他日期或更短的服务。', 409);
    }
    const slot = [...candidates(rules, service, now, used)].find(row => row.start === start);
    assert(slot, '所选时间已不在可约范围，请重新选择。', 409);
    const clash = db.prepare(`SELECT id FROM bookings WHERE status='confirmed' AND id<>?
      AND start<? AND until>? LIMIT 1`).get(old?.id ?? '', slot.until, slot.start);
    assert(!clash, '这个时段或相邻的留白时间已被占用，请换一个时段。', 409);
    return slot;
  }

  function create(input) {
    const {name, email, note} = validateGuest(input);
    const {service, start, zone, requestId} = input;
    const keyed = requestId !== undefined;
    assert(!keyed || (typeof requestId === 'string' && requestPattern.test(requestId)), '预约请求标识无效。');
    const key = keyed && digest(requestId);
    const payload = keyed && digest(JSON.stringify([service,start,zone,name,email,note]));
    return transaction(now => {
      // Check the original request before availability: its own slot may now be occupied.
      if (keyed) {
        const prior = db.prepare('SELECT payloadHash,bookingId FROM booking_requests WHERE requestHash=?').get(key);
        if (prior) {
          assert(prior.payloadHash === payload, '该请求已用于另一份预约信息，请核对原预约。', 409);
          const row = db.prepare('SELECT token FROM bookings WHERE id=?').get(prior.bookingId);
          return {...details(row.token), replayed:true};
        }
      }
      const slot = reserveSlot(service, start, zone, now);
      const id = randomUUID();
      const token = randomBytes(24).toString('base64url');
      db.prepare(`INSERT INTO bookings (id,token,service,start,end,until,zone,name,email,note,status,version,createdAt,updatedAt)
        VALUES(?,?,?,?,?,?,?,?,?,?,'confirmed',1,?,?)`).run(id, token, service, start, slot.end, slot.until, zone, name, email, note, now, now);
      record(id, 'book', null, start, now);
      if (keyed) db.prepare('INSERT INTO booking_requests (requestHash,payloadHash,bookingId) VALUES (?,?,?)')
        .run(key, payload, id);
      return details(token);
    });
  }
  function change(token, input) {
    return transaction(now => {
      const booking = lookup(token);
      requireFuture(booking, now);
      assert(input.version === booking.version, '预约信息已更新，请刷新后重试。', 409);
      if (input.action === 'cancel') {
        db.prepare("UPDATE bookings SET status='cancelled',version=version+1,updatedAt=? WHERE id=?").run(now, booking.id);
        record(booking.id, 'cancel', booking.start, null, now);
      } else {
        assert(input.action === 'move', '请选择改期或取消。');
        const slot = reserveSlot(booking.service, input.start, input.zone, now, booking);
        db.prepare(`UPDATE bookings SET start=?,end=?,until=?,zone=?,version=version+1,updatedAt=? WHERE id=?`)
          .run(slot.start, slot.end, slot.until, input.zone, now, booking.id);
        record(booking.id, 'move', booking.start, slot.start, now);
      }
      return details(token);
    });
  }
  function list() {
    return db.prepare('SELECT * FROM bookings ORDER BY start').all();
  }
  return {schedule, updateSchedule, available, details, create, change, list, close: () => db.close()};
}
