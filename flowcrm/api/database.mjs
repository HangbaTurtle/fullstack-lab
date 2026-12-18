import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeSeed } from '../public/seed.js';
import { ApiError, fields, stages } from './validate.mjs';
import { appointmentSync, slotlySchema } from './slotly.mjs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const tables = ['companies', 'deals', 'tasks', 'notes', 'events'];
const editable = ['companies', 'deals', 'tasks'];

function serialize(kind, data) {
  if (kind === 'deals') {
    const { amount, ...rest } = data;
    return { ...rest, amountCents: Math.round(amount * 100) };
  }
  if (kind === 'tasks') return { ...data, done: Number(data.done) };
  return data;
}

function deserialize(kind, data) {
  if (kind === 'deals') {
    const { amountCents, ...rest } = data;
    return { ...rest, amount: amountCents / 100 };
  }
  if (kind === 'tasks') return { ...data, done: Boolean(data.done) };
  return data;
}

export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

  // 一次写请求、关联操作、动态记录和返回快照属于同一个事务。
  function transaction(action, write = true) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function snapshot() {
    return Object.fromEntries(tables.map(kind => {
      const rows = db.prepare('SELECT * FROM ' + kind + ' ORDER BY rowid DESC').all();
      return [kind, rows.map(row => deserialize(kind, row))];
    }));
  }

  // 表名只取自白名单，列名只取自 fields() 的结果和本地代码，所有值都走参数绑定。
  function insert(kind, row) {
    const stored = serialize(kind, row);
    const columns = Object.keys(stored);
    const sql = 'INSERT INTO ' + kind + ' (' + columns.join(',') + ') VALUES (' +
      columns.map(() => '?').join(',') + ')';
    db.prepare(sql).run(...Object.values(stored));
  }

  function seed() {
    const data = makeSeed();
    db.exec('DELETE FROM deals; DELETE FROM companies;');
    for (const kind of tables) {
      // 与前端演示数据的初始排列顺序一致。
      for (const row of data[kind].slice().reverse()) {
        const values = kind === 'events' ? { dealId: row.dealId, body: row.body } : fields(kind, row);
        const record = { ...values, id: row.id, createdAt: row.createdAt };
        if (editable.includes(kind)) record.version = row.version ?? 1;
        if (kind === 'deals') record.updatedAt = row.updatedAt ?? row.createdAt;
        insert(kind, record);
      }
    }
  }

  // user_version 区分首次启动和用户主动清空表后的重启。
  try {
    transaction(() => {
      const { user_version } = db.prepare('PRAGMA user_version').get();
      if (user_version === 0) {
        db.exec(schema);
        seed();
      } else if (![1,2].includes(user_version)) {
        throw new Error('数据库版本与本程序不兼容，请先备份数据。');
      }
      if (user_version < 2) db.exec(slotlySchema);
    });
  } catch (error) {
    db.close();
    throw error;
  }

  function getRecord(kind, id) {
    const row = db.prepare('SELECT * FROM ' + kind + ' WHERE id = ?').get(id);
    if (!row) throw new ApiError(404, '关联的记录不存在或已删除，请刷新页面');
    return deserialize(kind, row);
  }

  function checkLinks(kind, values, id) {
    if (kind === 'companies') {
      const existing = db.prepare('SELECT id FROM companies WHERE name = ?').get(values.name);
      if (existing && existing.id !== id) throw new ApiError(409, '该客户名称已存在');
    } else if (kind === 'deals') {
      getRecord('companies', values.companyId);
    } else {
      getRecord('deals', values.dealId);
    }
  }

  function log(dealId, body, createdAt) {
    insert('events', { id: randomUUID(), dealId, body, createdAt });
  }

  function create(kind, input) {
    if (!editable.includes(kind) && kind !== 'notes') throw new ApiError(404, '没有此接口');
    const values = fields(kind, input);
    checkLinks(kind, values);
    const now = new Date().toISOString();
    const row = { ...values, id: randomUUID(), createdAt: now };
    if (editable.includes(kind)) row.version = 1;
    if (kind === 'deals') row.updatedAt = now;
    insert(kind, row);
    if (kind === 'deals') log(row.id, '创建商机，阶段为「' + stages[row.stage] + '」', now);
    if (kind === 'tasks') log(row.dealId, '添加任务「' + row.title + '」', now);
    return row.id;
  }

  function change(kind, id, input, remove) {
    if (!editable.includes(kind)) throw new ApiError(404, '没有此接口');
    const previous = getRecord(kind, id);
    if (!Number.isSafeInteger(input.version) || input.version < 1) {
      throw new ApiError(400, '请提供有效的记录版本号');
    }
    if (previous.version !== input.version) {
      throw new ApiError(409, '记录已由其他窗口修改，请刷新后重试');
    }
    const now = new Date().toISOString();
    if (remove) {
      if (kind === 'companies' && db.prepare('SELECT 1 FROM deals WHERE companyId = ?').get(id)) {
        throw new ApiError(409, '客户仍有关联商机，请先转移或删除商机');
      }
      db.prepare('DELETE FROM ' + kind + ' WHERE id = ?').run(id);
      if (kind === 'tasks') log(previous.dealId, '删除任务「' + previous.title + '」', now);
      return;
    }

    const values = fields(kind, input, previous);
    if (!Object.keys(values).some(key => Object.hasOwn(input, key))) {
      throw new ApiError(400, '未提供可更新的字段');
    }
    checkLinks(kind, values, id);
    const stored = serialize(kind, values);
    if (kind === 'deals') stored.updatedAt = now;
    const updates = Object.keys(stored).map(key => key + ' = ?');
    db.prepare('UPDATE ' + kind + ' SET ' + updates.join(', ') +
      ', version = version + 1 WHERE id = ?').run(...Object.values(stored), id);

    if (kind === 'deals') {
      const changes = [];
      if (values.stage !== previous.stage) {
        changes.push('阶段从「' + stages[previous.stage] + '」变更为「' + stages[values.stage] + '」');
      }
      if (values.amount !== previous.amount) {
        changes.push('金额从 ¥' + previous.amount + ' 调整为 ¥' + values.amount);
      }
      if (values.owner !== previous.owner) changes.push('负责人更改为' + (values.owner || '未分配'));
      log(id, changes.join('，') || '更新商机资料', now);
    }
    if (kind === 'tasks' && values.done !== previous.done) {
      log(values.dealId, (values.done ? '完成' : '重新打开') + '任务「' + values.title + '」', now);
    }
  }

  return {
    ...appointmentSync({ db, create, change, getRecord, log, snapshot, transaction }),
    read: () => transaction(snapshot, false),
    write(method, kind, id, input) {
      return transaction(() => {
        // Creating the client and the first deal is one action. Failure rolls back both.
        if (kind === 'deals' && method !== 'DELETE' && Object.hasOwn(input, 'newCompanyName')) {
          if (Object.hasOwn(input, 'companyId')) throw new ApiError(400, '请选择已有客户或填写新客户，不能同时指定');
          input = { ...input, companyId: create('companies', { name: input.newCompanyName }) };
        }
        if (method === 'POST' && kind === 'reset') seed();
        else if (method === 'POST') create(kind, input);
        else change(kind, id, input, method === 'DELETE');
        return snapshot();
      });
    },
    close: () => db.close()
  };
}
