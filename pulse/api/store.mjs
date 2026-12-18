import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { requireValue as ensure, validateForm, validateAnswers } from '../public/schema.js';
import { summarize, compare, toCsv } from './analytics.mjs';
import { addExamples } from './examples.mjs';

const encode = JSON.stringify;
const decode = JSON.parse;
function positiveInt(value, message) {
  ensure(/^[1-9]\d{0,8}$/.test(String(value)), message);
  return Number(value);
}

export function createStore({ dbPath, seed = true }) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive:true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=4000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY, val TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS surveys (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','open','closed')),
      rev INTEGER NOT NULL, active INTEGER NOT NULL, example INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL CHECK(json_valid(content)),
      createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS editions (
      survey TEXT REFERENCES surveys(id) ON DELETE CASCADE,
      version INTEGER NOT NULL, content TEXT NOT NULL CHECK(json_valid(content)),
      publishedAt INTEGER NOT NULL, PRIMARY KEY(survey, version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS responses (
      id TEXT PRIMARY KEY, survey TEXT NOT NULL, version INTEGER NOT NULL,
      token TEXT NOT NULL, answers TEXT NOT NULL CHECK(json_valid(answers)), createdAt INTEGER NOT NULL,
      FOREIGN KEY (survey,version) REFERENCES editions(survey,version) ON DELETE CASCADE,
      UNIQUE(survey,token)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS responses_by_time ON responses(survey,version,createdAt DESC);
  `);
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  const get = (sql,...args) => db.prepare(sql).get(...args);
  const all = (sql,...args) => db.prepare(sql).all(...args);
  const run = (sql,...args) => db.prepare(sql).run(...args);
  function survey(id, rev, check = false) {
    const row = get('SELECT * FROM surveys WHERE id=?', id);
    ensure(row, '未找到问卷', 404);
    ensure(!check || row.rev === rev, '另一个页面已更新问卷，请先复制改动或重新载入', 409);
    return row;
  }
  function bySlug(slug) {
    const row = get('SELECT * FROM surveys WHERE slug=? AND active>0', slug);
    ensure(row, '此链接不存在或问卷尚未发布', 404);
    return row;
  }
  function edition(id, version) {
    const v = positiveInt(version, '版本号无效');
    const row = get('SELECT version,content,publishedAt FROM editions WHERE survey=? AND version=?',id,v);
    ensure(row, '该版本不存在', 404);
    return { ...row, content:decode(row.content) };
  }
  const listing = `SELECT s.id,s.slug,s.status,s.rev,s.active,s.example,s.createdAt,s.updatedAt,
    json_extract(s.content,'$.title') AS title, json_extract(s.content,'$.palette') AS palette,
    json_array_length(s.content,'$.questions') AS questionCount,
    (s.active>0 AND s.content<>e.content) AS dirty,
    (SELECT COUNT(*) FROM responses r WHERE r.survey=s.id) AS count
    FROM surveys s LEFT JOIN editions e ON e.survey=s.id AND e.version=s.active`;
  function detail(id) {
    const row = get(listing + ' WHERE s.id=?',id);
    ensure(row,'未找到问卷',404);
    const versions = all(`SELECT e.version, e.publishedAt, json_extract(e.content,'$.title') AS title,
      COUNT(r.id) AS count FROM editions e LEFT JOIN responses r ON e.survey=r.survey AND e.version=r.version
      WHERE e.survey=? GROUP BY e.version ORDER BY e.version DESC`,id);
    return { ...row, versions, content:decode(survey(id).content) };
  }
  function create(content, time = Date.now(), example = false) {
    const id = randomUUID();
    const slug = randomBytes(12).toString('base64url');
    const draft = encode(validateForm(content, false));
    run(`INSERT INTO surveys(id,slug,status,rev,active,example,content,createdAt,updatedAt)
      VALUES (?,?,'draft',1,0,?,?,?,?)`,id,slug,Number(example),draft,time,time);
    return detail(id);
  }
  function save(id, {rev, content}, time = Date.now()) {
    survey(id, rev, true);
    const draft = encode(validateForm(content, false));
    run('UPDATE surveys SET content=?,rev=rev+1,updatedAt=? WHERE id=?',draft,time,id);
    return detail(id);
  }
  function publish(id, {rev, content}, time = Date.now()) {
    const row = survey(id,rev,true);
    // Optional payload lets the editor save and publish atomically, with no stale intermediate draft.
    const snapshot = encode(validateForm(content === undefined ? decode(row.content) : content));
    let version = row.active;
    const latest = get('SELECT content FROM editions WHERE survey=? AND version=?', id,version);
    if (latest?.content !== snapshot) {
      version++;
      run('INSERT INTO editions(survey,version,content,publishedAt) VALUES (?,?,?,?)',id,version,snapshot,time);
    }
    run(`UPDATE surveys SET status='open',active=?,content=?,rev=rev+1,updatedAt=? WHERE id=?`,
      version,snapshot,time,id);
    return detail(id);
  }
  function close(id,{rev},time=Date.now()) {
    const row = survey(id,rev,true);
    ensure(row.status === 'open','仅回收中的问卷可关闭',409);
    run(`UPDATE surveys SET status='closed',rev=rev+1,updatedAt=? WHERE id=?`,time,id);
    return detail(id);
  }
  function remove(id,{rev}) {
    survey(id,rev,true);
    ensure(!get('SELECT id FROM responses WHERE survey=? LIMIT 1',id),
      '已有答卷，无法删除。可关闭问卷保留数据。',409);
    run('DELETE FROM surveys WHERE id=?',id);
    return { deleted:true };
  }
  function publicForm(slug) {
    const row = bySlug(slug);
    ensure(row.status === 'open','这份问卷已停止回收，感谢关注。',410);
    return edition(row.id, row.active);
  }
  function submit(slug,{version,token,answers},time = Date.now()) {
    const row = bySlug(slug);
    ensure(typeof token === 'string' && /^[\w-]{16,80}$/.test(token),'提交标识无效');
    ensure(Number.isInteger(version),'提交版本格式不正确');
    const prior = get('SELECT id,version,answers FROM responses WHERE survey=? AND token=?',row.id,token);
    if (prior) {
      ensure(prior.version === version,'提交标识已用于其他版本',409);
      const incoming = encode(validateAnswers(edition(row.id, version).content,answers));
      ensure(incoming === prior.answers,'本次提交内容与上次不一致',409);
      return { id:prior.id, duplicate:true };
    }
    ensure(row.status === 'open','问卷已关闭，无法继续提交。',410);
    ensure(row.active === version,'问卷已更新，请重新打开最新版作答。',409);
    const safe = validateAnswers(edition(row.id,version).content,answers);
    const id = randomUUID();
    run('INSERT INTO responses(id,survey,version,token,answers,createdAt) VALUES (?,?,?,?,?,?)',
      id,row.id,version,token,encode(safe),time);
    return { id, duplicate:false };
  }
  function answersFor(id,version) {
    return all(`SELECT id,answers,createdAt FROM responses WHERE survey=? AND version=?
      ORDER BY createdAt DESC,rowid DESC`,id,version).map(row=>({...row,answers:decode(row.answers)}));
  }
  function results(id,{version,page='1',baseline}={}) {
    const pageNumber = positiveInt(page, '页码无效');
    const current = edition(id,version ?? survey(id).active);
    const rows = answersFor(id,current.version);
    const stats = summarize(current.content,rows);
    const size = 10;
    const result = { ...current, stats, page:pageNumber, pageSize:size,
      rows:rows.slice(size*(pageNumber-1), size*pageNumber) };
    if (baseline !== undefined) {
      const earlier = edition(id,baseline);
      ensure(earlier.version < current.version,'对比基线必须早于当前版本');
      const old = summarize(earlier.content,answersFor(id,earlier.version));
      result.comparison = { baseline:earlier.version, size:old.size, publishedAt:earlier.publishedAt,
        questions:compare({...earlier,stats:old}, result) };
    }
    return result;
  }
  function csv(id,version) {
    const ed = edition(id,version ?? survey(id).active);
    return { version:ed.version, data:toCsv(ed,answersFor(id,ed.version)) };
  }
  transaction(() => {
    if (!get(`SELECT 1 FROM metadata WHERE key='initialized'`)) {
      if (seed) addExamples({create,save,publish,submit,close});
      run(`INSERT INTO metadata VALUES ('initialized','1')`);
    }
  });
  return {
    list: () => all(listing + ' ORDER BY s.updatedAt DESC,s.rowid DESC'),
    create: content => transaction(()=>create(content)),
    detail, publicForm, results, csv,
    save:(id,data)=>transaction(()=>save(id,data)),
    publish:(id,data)=>transaction(()=>publish(id,data)),
    close:(id,data)=>transaction(()=>close(id,data)),
    remove:(id,data)=>transaction(()=>remove(id,data)),
    submit:(slug,data)=>transaction(()=>submit(slug,data)),
    shutdown:()=>db.close()
  };
}
