import { DatabaseSync } from 'node:sqlite';
import { check, displayTime, normalizeCode, generatedCode, validateLink, csvRow } from './domain.mjs';
import { loadExamples } from './examples.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, url TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0,1)), expiresAt INTEGER,
    campaign TEXT, channel TEXT, version INTEGER NOT NULL DEFAULT 1,
    createdAt INTEGER NOT NULL, sample INTEGER NOT NULL DEFAULT 0,
    UNIQUE(campaign,channel)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY,
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    at INTEGER NOT NULL, source TEXT NOT NULL, device TEXT NOT NULL,
    demo INTEGER NOT NULL DEFAULT 0 CHECK(demo IN (0,1))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS by_time ON visits(at DESC);
  CREATE INDEX IF NOT EXISTS by_link ON visits(linkId,at DESC);
  CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
`;

const asLink = row => ({...row, active: !!row.active, sample: !!row.sample});

export class Store {
  constructor(path, now, demo = true) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;');
    this.db.exec(schema);
    this.transaction(() => {
      if (!this.one("SELECT * FROM metadata WHERE key='initialized'")) {
        if (demo) loadExamples(this.db, now);
        this.run("INSERT INTO metadata (key,value) VALUES ('initialized',?)", String(now));
      }
    });
  }

  one(sql, ...params) { return this.db.prepare(sql).get(...params); }
  all(sql, ...params) { return this.db.prepare(sql).all(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  get(id) {
    const row = this.one('SELECT * FROM links WHERE id=?', id);
    check(row, '找不到这条短链', 404);
    return asLink(row);
  }

  byCode(code) {
    return this.one('SELECT * FROM links WHERE code=?', code);
  }

  insert(data, port, now, campaign = null, channel = null) {
    const { title, url, code, active, expiresAt } = validateLink(data, null, port, now);
    let slug = code || generatedCode();
    if (!code) {
      for (let n = 0; n < 6 && this.byCode(slug); n++) slug = generatedCode();
    }
    check(!this.byCode(slug), '短码 ' + slug + ' 已被使用，请换一个', 409);
    const row = this.run('INSERT INTO links (title,url,code,active,expiresAt,createdAt,campaign,channel) VALUES (?,?,?,?,?,?,?,?)',
      title, url, slug, Number(active), expiresAt, now, campaign, channel);
    return this.get(row.lastInsertRowid);
  }

  createCampaign(data, port, now) {
    const { channels } = data;
    const prefix = normalizeCode(data.prefix);
    check(prefix.length <= 44, '组名前缀最长 44 位');
    check(Array.isArray(channels) && channels.length >= 2 && channels.length <= 8 &&
      channels.every(label => typeof label === 'string' && label.trim() && label.length <= 24 && !/[\x00-\x1f]/.test(label)),
      '请填写 2 至 8 个不同渠道，每项 1 至 24 字');
    const labels = channels.map(label => label.trim());
    check(new Set(labels.map(x => x.toLowerCase())).size === channels.length, '同组渠道名称不可重复');
    return this.transaction(() => {
      check(!this.one('SELECT 1 FROM links WHERE campaign=?', prefix), '组名前缀已存在', 409);
      return labels.map((label, index) => this.insert(
        { title: data.title, url: data.url, code: prefix + '-' + (index + 1), expiresAt: data.expiresAt },
        port, now, prefix, label
      ));
    });
  }

  update(id, data, port, now) {
    return this.transaction(() => {
      const old = this.get(id);
      check(old.version === data.version, '已有其他修改，请刷新后重试', 409);
      const next = validateLink(data, old, port, now);
      if (old.campaign) {
        check(['code', 'title', 'url'].every(key => old[key] === next[key]), '同组的短码、标题和目标已固定');
      }
      check([id, undefined].includes(this.byCode(next.code)?.id), '短码已被其他链接占用', 409);
      this.run('UPDATE links SET title=?,url=?,code=?,active=?,expiresAt=?,version=version+1 WHERE id=?',
        next.title, next.url, next.code, Number(next.active), next.expiresAt, id);
      return this.get(id);
    });
  }

  remove(id, version) {
    return this.transaction(() => {
      const row = this.get(id);
      check(!row.campaign, '渠道短链需要整组删除');
      check(row.version === version, '已有其他修改，请刷新后重试', 409);
      this.run('DELETE FROM links WHERE id=?', id);
    });
  }

  removeCampaign(prefix, snapshot) {
    this.transaction(() => {
      const rows = this.all('SELECT id,version FROM links WHERE campaign=? ORDER BY id', prefix);
      check(rows.length > 0, '未找到该组', 404);
      check(rows.map(row => row.id + ':' + row.version).join(',') === snapshot, '渠道组已有其他修改，请刷新后重试', 409);
      this.run('DELETE FROM links WHERE campaign=?', prefix);
    });
  }

  redirect(code, now, source, device, save) {
    const row = this.byCode(code);
    check(row, '找不到这条短链', 404);
    check(row.active, '这条短链已暂停', 410);
    check(!row.expiresAt || row.expiresAt > now, '这条短链已过期', 410);
    if (save) this.run('INSERT INTO visits(linkId,at,source,device) VALUES (?,?,?,?)', row.id, now, source, device);
    return row.url;
  }

  filter(range) {
    const {start, end, linkId, scope} = range;
    if (linkId) this.get(linkId);
    const clause = 'v.at >= ? AND v.at < ?' +
      (scope === 'live' ? ' AND v.demo = 0' : '') +
      (range.excludeBots ? " AND v.device <> '机器人'" : '') +
      (linkId ? ' AND v.linkId = ?' : '');
    return { clause, args: [start, end, ...(linkId ? [linkId] : [])] };
  }

  summary(range) {
    const {start, step, previous, buckets, end, scope} = range;
    const {clause, args} = this.filter(range);
    // The selector needs every link, but its counts must obey the other filters.
    const catalog = this.filter({...range,linkId:null});
    const links = this.all(
      'SELECT l.*,coalesce(t.hits,0) AS hits,coalesce(t.demoHits,0) AS demoHits,t.lastHit FROM links l LEFT JOIN ' +
      '(SELECT linkId,count(*) AS hits,sum(demo) AS demoHits,max(at) AS lastHit FROM visits v WHERE ' +
      catalog.clause + ' GROUP BY linkId) t ON t.linkId=l.id ORDER BY l.createdAt DESC,l.id DESC', ...catalog.args
    ).map(asLink);
    const breakdown = key => this.all('SELECT v.' + key + ' AS label, count(*) AS count FROM visits v WHERE ' + clause +
        ' GROUP BY v.' + key + ' ORDER BY count DESC, label ASC', ...args);
    const devices = breakdown('device');
    const sources = breakdown('source');
    const values = new Array(buckets * 2).fill(0);
    const periods = this.all(
      'SELECT CAST((v.at-?)/? AS INTEGER) AS bucket,count(*) AS hits FROM visits v WHERE ' + clause + ' GROUP BY bucket',
      previous, step, previous, ...args.slice(1)
    );
    for (const row of periods) values[row.bucket] = row.hits;
    const current = values.slice(buckets);
    const prior = values.slice(0, buckets);
    const sum = list => list.reduce((n, v) => n + v, 0);
    return {
      now: end-1, start, step, scope, excludeBots:range.excludeBots, current, prior, total: sum(current), priorTotal: sum(prior),
      demoTotal: sum(links.filter(l => !range.linkId || l.id === range.linkId).map(l => l.demoHits)),
      devices, sources, links
    };
  }

  logs(range, page) {
    const {clause, args} = this.filter(range);
    const total = this.one('SELECT count(*) AS n FROM visits v WHERE ' + clause, ...args).n;
    const size = 30;
    const entries = this.all(
      'SELECT v.at,v.source,v.device,v.demo,l.title,l.channel,l.code,l.id FROM visits v JOIN links l ON v.linkId=l.id WHERE ' +
      clause + ' ORDER BY v.at DESC, v.id DESC LIMIT ? OFFSET ?', ...args, size, (page-1) * size
    );
    return { total, size, page, entries };
  }

  *csv(range) {
    const {clause, args} = this.filter(range);
    const rows = this.db.prepare(
      'SELECT v.at,v.source,v.device,v.demo,l.title,l.code,l.channel FROM visits v JOIN links l ON v.linkId=l.id WHERE ' +
      clause + ' ORDER BY v.at DESC,v.id DESC'
    ).iterate(...args);
    yield '\uFEFF' + csvRow(['访问时间 (UTC+8)', '短码', '标题', '渠道', '来源域名', '设备', '数据类型']);
    for (const row of rows) {
      yield csvRow([displayTime(row.at), row.code, row.title, row.channel, row.source, row.device, row.demo ? '演示' : '实测']);
    }
  }
}
