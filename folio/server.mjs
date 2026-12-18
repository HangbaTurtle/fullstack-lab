import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sample,validate,LIMIT} from './public/model.js';

const here = dirname(fileURLToPath(import.meta.url));
const allowed = new Map([
  ['/','index.html'], ['/index.html','index.html'], ['/style.css','style.css'],
  ['/app.js','app.js'], ['/model.js','model.js'], ['/paper.js','paper.js'],
  ['/review.js','review.js'], ['/sync.js','sync.js'], ['/mark.svg','mark.svg'], ['/icons.js','icons.js'],
  ['/view.js','view.js']
]);
const mime = {html:'text/html', css:'text/css', js:'text/javascript', svg:'image/svg+xml'};
const baseHeaders = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin'
};

class Problem extends Error {
  constructor(status,message) { super(message); this.status=status; }
}

function checked(doc) {
  try {validate(doc);} catch(e) {throw new Problem(422,e.message);}
  return doc;
}

function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename),{recursive:true});
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS resumes (
      id TEXT PRIMARY KEY, version INTEGER NOT NULL, changed TEXT NOT NULL,
      content TEXT NOT NULL CHECK (json_valid(content))
    );
    CREATE TABLE IF NOT EXISTS history (
      id TEXT NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
      version INTEGER NOT NULL, changed TEXT NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY(id,version)
    );
  `);

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {const value=fn(); db.exec('COMMIT'); return value;}
    catch(e) {db.exec('ROLLBACK'); throw e;}
  }
  function list() {
    return db.prepare(`SELECT id, version, changed,
      json_extract(content,'$.title') AS title,
      json_extract(content,'$.identity.name') AS name,
      json_extract(content,'$.identity.role') AS role,
      json_extract(content,'$.style.color') AS color
      FROM resumes ORDER BY changed DESC,rowid DESC`).all();
  }
  function get(id,version=null) {
    const row = version === null ? db.prepare('SELECT * FROM resumes WHERE id=?').get(id)
      : db.prepare('SELECT * FROM history WHERE id=? AND version=?').get(id,version);
    if (!row) throw new Problem(404,version === null ? '这份简历已被移除' : '历史版本已过期');
    const {content,...info} = row;
    return {...info,document:JSON.parse(content)};
  }
  function history(id) {
    get(id);
    return db.prepare(`SELECT version,changed,json_extract(content,'$.title') AS title
      FROM history WHERE id=? ORDER BY version DESC`).all(id);
  }
  function add(doc) {
    const id = randomUUID();
    db.prepare('INSERT INTO resumes VALUES(?,1,?,?)')
      .run(id,new Date().toISOString(),JSON.stringify(checked(doc)));
    return get(id);
  }
  function change(id,version,doc,remove=false) {
    if (!Number.isSafeInteger(version) || version <= 0) throw new Problem(422,'缺少有效版本号');
    if (!remove) checked(doc);
    return transaction(()=>{
      const current = get(id);
      if (current.version !== version) throw new Problem(409,'另一窗口已更新这份简历');
      if (remove) {
        db.prepare('DELETE FROM resumes WHERE id=? AND version=?').run(id,version);
        return {deleted:id};
      }
      db.prepare('INSERT INTO history SELECT * FROM resumes WHERE id=?').run(id);
      db.prepare('UPDATE resumes SET version=version+1, changed=?, content=? WHERE id=? AND version=?')
        .run(new Date().toISOString(),JSON.stringify(doc),id,version);
      db.prepare('DELETE FROM history WHERE id=? AND version<=?').run(id,version-12);
      return get(id);
    });
  }
  // Even if the user deletes all documents, do not silently restore the sample.
  transaction(()=>{
    if (db.prepare('PRAGMA user_version').get().user_version === 0) {
      if (!list().length) add(sample());
      db.exec('PRAGMA user_version=1');
    }
  });
  return {list,get,history,add,change,close:()=>db.close()};
}

async function parseBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))
    throw new Problem(415,'需要 JSON 请求体');
  if (Number(req.headers['content-length'])>LIMIT) throw new Problem(413,'文件超过 256 KiB');
  let bytes=0;
  const chunks=[];
  for await (const chunk of req) {
    bytes+=chunk.length;
    if (bytes>LIMIT) throw new Problem(413,'文件超过 256 KiB');
    chunks.push(chunk);
  }
  try {
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
    if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {throw new Problem(400,'JSON 格式不正确');}
}

export function createApp({filename=process.env.FOLIO_DB || resolve(here,'data/folio.sqlite')}={}) {
  const store = openStore(filename);
  const server = createServer(async (req,res)=>{
    function send(status,body) {
      res.writeHead(status,{...baseHeaders,'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(body));
    }
    try {
      const host=req.headers.host;
      const port=req.socket.localPort;
      const suffix=port===80?'':':'+port;
      if (!['127.0.0.1'+suffix,'localhost'+suffix].includes(host) ||
          (req.headers.origin && req.headers.origin!=='http://'+host) ||
          req.headers['sec-fetch-site']==='cross-site')
        throw new Problem(403,'请使用此服务的本机地址');
      const path=req.url.split('?')[0];
      const method=req.method;
      if (allowed.has(path) && ['GET','HEAD'].includes(method)) {
        const filename=allowed.get(path);
        const data=readFileSync(resolve(here,'public',filename));
        res.writeHead(200,{...baseHeaders,'Content-Type':mime[filename.split('.').pop()]+'; charset=utf-8'});
        res.end(method==='HEAD'?undefined:data); return;
      }
      if (path==='/api/resumes') {
        if (method==='GET') return send(200,store.list());
        if (method==='POST') return send(201,store.add((await parseBody(req)).document));
        throw new Problem(405,'该接口不支持此方法');
      }
      const route=/^\/api\/resumes\/([a-f0-9-]{36})(?:\/(history)(?:\/(\d{1,9}))?)?$/.exec(path);
      if (!route) throw new Problem(404,'找不到此资源');
      const [,id,history,number]=route;
      if (method==='GET') {
        if (history && !number) return send(200,store.history(id));
        return send(200,store.get(id,number?Number(number):null));
      }
      if (!history && (method==='PUT'||method==='DELETE')) {
        const body = await parseBody(req);
        return send(200,store.change(id,body.version,body.document,method==='DELETE'));
      }
      throw new Problem(405,'该接口不支持此方法');
    } catch(e) {
      if (e instanceof Problem) return send(e.status,{error:e.message});
      console.error('Folio request failed', e.code||e.name);
      send(500,{error:'保存服务出现异常，请先导出 JSON 备份'});
    }
  });
  server.on('close', store.close);
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT || 4177);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT 超出范围');
  const app=createApp();
  app.listen(port,'127.0.0.1',()=>console.log('Folio · http://127.0.0.1:'+app.address().port));
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>app.close());
}
