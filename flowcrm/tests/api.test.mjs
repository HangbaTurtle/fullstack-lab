import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

// 走真实 HTTP 请求。每次测试都有独立的数据库和随机端口，不接触日常使用的数据。
async function openApi(filename = ':memory:') {
  const server = createApp({ filename });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  async function request(method, path, body, expected = 200, headers = {}) {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    const allowed = Array.isArray(expected) ? expected : [expected];
    assert.ok(allowed.includes(response.status),
      method + ' ' + path + ' 预期 ' + allowed.join('/') + '，收到 ' + response.status + ' ' + (data.error ?? ''));
    if (response.status >= 400) {
      assert.equal(typeof data.error, 'string');
      assert.ok(data.error.trim());
    } else {
      for (const key of ['companies', 'deals', 'tasks', 'notes', 'events']) {
        assert.ok(Array.isArray(data[key]), '响应缺少 ' + key);
      }
    }
    return data;
  }
  return {
    origin: new URL(base).origin,
    request,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}

async function inMemory(t) {
  const { request, close } = await openApi();
  t.after(close);
  return request;
}

function companyBody() {
  return {
    name: '测试工作室-' + randomUUID().slice(0, 8),
    contact: '赵女士', email: 'sales@example.org', phone: '13500000001',
    industry: '教育', color: '#123abc',
  };
}

test('新客户与首笔商机原子创建，失败时回滚客户写入', async t => {
  const request = await inMemory(t);
  const before = await request('GET', 'state');
  const req = { title: '批量发布顾问', newCompanyName: '沐光设计', amount: -1 };
  await request('POST', 'deals', req, 400);
  assert.deepEqual(await request('GET', 'state'), before);
  const saved = await request('POST', 'deals', { ...req, amount: 300 }, 201);
  assert.equal(saved.companies[0].name, req.newCompanyName);
  assert.equal(saved.deals[0].companyId, saved.companies[0].id);
  await request('PATCH', 'deals/' + saved.deals[0].id,
    { newCompanyName: '被撤销的客户', version: 100 }, 409);
  assert.deepEqual(await request('GET', 'state'), saved);
});

async function addCompany(request) {
  const body = companyBody();
  const { companies } = await request('POST', 'companies', body, 201);
  const company = companies.find(c => c.name === body.name);
  assert.ok(company?.id && typeof company.id === 'string');
  assert.ok(Number.isInteger(company.version));
  return company;
}

function dealBody(companyId) {
  return {
    companyId, title: '独立站建设', owner: '小舟', stage: 'lead',
    amount: 2860.55, dueDate: '2030-01-15', source: '客户转介绍',
  };
}

async function addDeal(request) {
  const company = await addCompany(request);
  const state = await request('POST', 'deals', dealBody(company.id), 201);
  const deal = state.deals.find(d => d.companyId === company.id);
  assert.equal(deal.amount, 2860.55);
  assert.equal(typeof deal.id, 'string');
  assert.ok(state.events.some(e => e.dealId === deal.id && e.body));
  return deal;
}

test('新建公司、局部更新、清空邮箱并拒绝重名', async t => {
  const request = await inMemory(t);
  const company = await addCompany(request);
  const path = 'companies/' + company.id;
  const state = await request('PATCH', path, { version: company.version, email: '', contact: '周先生' });
  const updated = state.companies.find(c => c.id === company.id);
  assert.equal(updated.name, company.name);
  assert.equal(updated.contact, '周先生');
  assert.equal(updated.email, '');
  assert.equal(updated.version, company.version + 1);
  await request('POST', 'companies', { ...companyBody(), name: company.name }, 409);
  await request('DELETE', path, { version: company.version }, 409);
  const after = await request('DELETE', path, { version: updated.version });
  assert.ok(!after.companies.some(c => c.id === company.id));
});

test('商机流转保留原字段，追加历程并在读取时返回最新状态', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const history = state => state.events.filter(e => e.dealId === deal.id);
  const before = await request('GET', 'state');
  const after = await request('PATCH', 'deals/' + deal.id, { version: deal.version, stage: 'proposal' });
  const updated = after.deals.find(d => d.id === deal.id);
  assert.equal(updated.title, deal.title);
  assert.equal(updated.stage, 'proposal');
  assert.equal(updated.version, deal.version + 1);
  assert.ok(history(after).length > history(before).length);
  assert.deepEqual(await request('GET', 'state'), after);
});

test('两个客户端同时提交同一版本的商机时只有一个更新生效', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const path = 'deals/' + deal.id;
  // 由不同请求同时竞争，实际成功的阶段与发送顺序无关。
  const stages = ['won', 'lost'];
  const writes = await Promise.all(stages.map(stage =>
    request('PATCH', path, { version: deal.version, stage }, [200, 409])));
  assert.equal(writes.filter(result => result.error).length, 1);
  const success = writes.findIndex(result => !result.error);
  const winner = writes[success].deals.find(d => d.id === deal.id);
  assert.equal(winner.stage, stages[success]);
  assert.equal(winner.version, deal.version + 1);
  const persisted = (await request('GET', 'state')).deals.find(d => d.id === deal.id);
  assert.deepEqual(persisted, winner);
});

test('非法阶段、金额和日期均被拒绝，原有数据保持不变', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const before = await request('GET', 'state');
  for (const change of [{ stage: 'bad' }, { amount: -1 }, { amount: 1.234 }, { dueDate: '2027-02-29' }]) {
    await request('PATCH', 'deals/' + deal.id, { version: deal.version, ...change }, 400);
  }
  assert.deepEqual(await request('GET', 'state'), before);
});

test('验证公司信息，拒绝不存在的记录', async t => {
  const request = await inMemory(t);
  for (const change of [{ name: '  ' }, { email: 'invalid' }, { color: 'blue' }]) {
    await request('POST', 'companies', { ...companyBody(), ...change }, 400);
  }
  await request('PATCH', 'companies/' + randomUUID(), { version: 1, name: '甲' }, 404);
});

test('任务可以勾选和删除，旧版本的修改会冲突', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const body = { dealId: deal.id, title: '发送报价单', dueDate: '', done: false };
  const state = await request('POST', 'tasks', body, 201);
  const task = state.tasks.find(d => d.dealId === deal.id);
  assert.equal(task.done, false);
  const path = 'tasks/' + task.id;
  const next = await request('PATCH', path, { version: task.version, done: true });
  const updated = next.tasks.find(d => d.id === task.id);
  assert.equal(updated.done, true);
  await request('PATCH', path, { version: task.version, done: false }, 409);
  const after = await request('DELETE', path, { version: updated.version });
  assert.ok(!after.tasks.some(d => d.id === task.id));
});

test('保护有关联商机的公司，删除商机时级联清理备注、任务和历史', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const body = "客户说 '预算已定'，下周回访。";
  const state = await request('POST', 'notes', { dealId: deal.id, body }, 201);
  assert.ok(state.notes.some(n => n.dealId === deal.id && n.body === body));
  const current = await request('POST', 'tasks', {
    dealId: deal.id, title: '电话回访', dueDate: '2030-01-01', done: false,
  }, 201);
  const company = current.companies.find(c => c.id === deal.companyId);
  await request('DELETE', 'companies/' + company.id, { version: company.version }, 409);
  const version = current.deals.find(d => d.id === deal.id).version;
  const after = await request('DELETE', 'deals/' + deal.id, { version });
  assert.ok(!after.deals.some(d => d.id === deal.id));
  for (const key of ['tasks', 'notes', 'events']) {
    assert.ok(!after[key].some(item => item.dealId === deal.id));
  }
  assert.ok(after.companies.some(c => c.id === company.id));
});

test('跨来源请求不能修改工作区', async t => {
  const request = await inMemory(t);
  const before = await request('GET', 'state');
  await request('POST', 'companies', companyBody(), 403, { Origin: 'https://other.example' });
  assert.deepEqual(await request('GET', 'state'), before);
});

test('同源请求可写入，静态服务只读 public 中允许的文件', async t => {
  const { origin, request, close } = await openApi();
  t.after(close);
  await request('POST', 'companies', companyBody(), 201, { Origin: origin });
  const response = await fetch(origin + '/seed.js');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /javascript/);
  await response.text();
  for (const path of ['/..%2fserver.mjs', '/..%5cpackage.json', '/.env', '/data/flowcrm.sqlite']) {
    const result = await fetch(origin + path);
    assert.equal(result.status, 404);
    assert.ok((await result.json()).error);
  }
});

test('拒绝非对象、错误格式、超限请求和非 JSON 类型', async t => {
  const { origin, request, close } = await openApi();
  t.after(close);
  const before = await request('GET', 'state');
  for (const [body, status] of [['[]', 400], ['null', 400], ['{', 400], [' '.repeat(65537), 413]]) {
    const result = await fetch(origin + '/api/reset', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    assert.equal(result.status, status);
    assert.ok((await result.json()).error);
  }
  await request('POST', 'reset', {}, 415, { 'Content-Type': 'text/plain' });
  assert.deepEqual(await request('GET', 'state'), before);
});

test('拒绝不存在的关联和缺少版本号的修改，失败时工作区不变', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const before = await request('GET', 'state');
  await request('POST', 'deals', dealBody(randomUUID()), 404);
  await request('POST', 'tasks', { dealId: randomUUID(), title: '回访' }, 404);
  await request('POST', 'notes', { dealId: randomUUID(), body: '已寄出' }, 404);
  await request('PATCH', 'deals/' + deal.id, { title: '新标题' }, 400);
  await request('DELETE', 'deals/' + deal.id, {}, 400);
  assert.deepEqual(await request('GET', 'state'), before);
});

test('金额以分为单位精确保存，客户端无法伪造版本或修改创建时间', async t => {
  const request = await inMemory(t);
  const deal = await addDeal(request);
  const state = await request('PATCH', 'deals/' + deal.id, {
    version: deal.version, amount: 0.29, amountCents: 5000, id: 'changed', createdAt: 'broken',
  });
  const item = state.deals.find(d => d.id === deal.id);
  assert.equal(item.amount, 0.29);
  assert.equal(item.createdAt, deal.createdAt);
  assert.equal(item.version, deal.version + 1);
  assert.equal(item.amountCents, undefined);
});

test('重置时移除新增记录并恢复示例数据', async t => {
  const request = await inMemory(t);
  const before = await request('GET', 'state');
  const deal = await addDeal(request);
  const after = await request('POST', 'reset', {});
  assert.ok(before.companies.length && before.deals.length);
  for (const key of Object.keys(before)) assert.equal(after[key].length, before[key].length);
  assert.ok(!after.companies.some(c => c.id === deal.companyId));
  assert.ok(!after.deals.some(d => d.id === deal.id));
});

test('关闭服务并重新打开同一个 SQLite 文件，用户写入仍然存在', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flowcrm-test-'));
  const filename = join(dir, 'tmp.sqlite');
  try {
    const first = await openApi(filename);
    let deal;
    try {
      deal = await addDeal(first.request);
    } finally {
      await first.close();
    }
    const second = await openApi(filename);
    try {
      const state = await second.request('GET', 'state');
      assert.deepEqual(state.deals.find(d => d.id === deal.id), deal);
    } finally {
      await second.close();
    }
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});
