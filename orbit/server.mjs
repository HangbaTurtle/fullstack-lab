import http from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { once } from 'node:events';
import { Store } from './lib/store.mjs';
import { check, deviceOf, sourceOf, normalizeCode, asId, parseRange, displayTime } from './lib/domain.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const files = new Map([
  ['/', ['index.html','text/html']], ['/app.js', ['app.js','text/javascript']],
  ['/styles.css', ['styles.css','text/css']], ['/charts.js', ['charts.js','text/javascript']],
  ['/icon.svg', ['icon.svg','image/svg+xml']]
].map(([route,[file,type]]) => [route,[readFileSync(resolve(root,'public', file)),type]]));

function json(res, body, status = 200) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}

async function readJSON(req) {
  check(req.headers['content-type']?.split(';')[0].trim() === 'application/json', '请求需为 JSON', 415);
  const parts = [];
  let n = 0;
  for await (const part of req) {
    n += part.length;
    check(n <= 16384, '请求过大', 413);
    parts.push(part);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { check(false,'JSON 格式错误'); }
  check(body && typeof body === 'object' && !Array.isArray(body), '请求应为 JSON 对象');
  return body;
}

export function createServer({file=resolve(root,'data','orbit.sqlite'), demo=true, clock=Date.now} = {}) {
  if (file !== ':memory:') mkdirSync(dirname(file), {recursive:true});
  const db = new Store(file, clock(), demo);
  const server = http.createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
    try {
      const port = req.socket.localPort;
      const host = req.headers.host;
      check(['127.0.0.1:' + port,'localhost:' + port].includes(host), '请使用本机服务地址', 403);
      const {method} = req;
      const {pathname:path, searchParams:params} = new URL(req.url,'http://' + host);
      const now = clock();
      if ((method === 'GET' || method === 'HEAD') && path.startsWith('/s/')) {
        // The local demo treats either signal as a request to skip visit collection.
        const record = method === 'GET' && req.headers.dnt !== '1' && req.headers['sec-gpc'] !== '1';
        const target = db.redirect(normalizeCode(path.slice(3)), now,
          record ? sourceOf(req.headers.referer) : null, record ? deviceOf(req.headers['user-agent']) : null, record);
        res.writeHead(302, {Location: target, 'X-Robots-Tag':'noindex, nofollow'});
        return res.end();
      }
      if (method === 'GET' && files.has(path)) {
        const [bytes,type] = files.get(path);
        res.writeHead(200, {'Content-Type': type + '; charset=utf-8'});
        return res.end(bytes);
      }
      check(path.startsWith('/api/'), '未找到页面', 404);
      const origin = req.headers.origin;
      check(!origin || origin === 'http://' + host, '来源无效',403);
      check(!['cross-site','same-site'].includes(req.headers['sec-fetch-site']), '只允许本机同源调用', 403);
      if (method === 'GET') {
        const range = parseRange(params, now);
        if (path === '/api/summary') return json(res,db.summary(range));
        if (path === '/api/visits') {
          const page = asId(params.get('page') ?? '1');
          check(page <= 1e7, '页码无效');
          return json(res,db.logs(range,page));
        }
        if (path === '/api/visits.csv') {
          const rows = db.csv(range);
          const first = rows.next().value;
          res.writeHead(200, {'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition':'attachment; filename="orbit-' + displayTime(now).slice(0,10) + '.csv"'});
          res.write(first);
          for (const row of rows) {
            if (res.destroyed) break;
            if (!res.write(row)) {
              await new Promise(done => {
                const cleanup = () => {
                  res.off('drain', cleanup);
                  res.off('close', cleanup);
                  done();
                };
                res.once('drain', cleanup);
                res.once('close', cleanup);
              });
            }
          }
          return res.end();
        }
      }
      if (['POST','PATCH','DELETE'].includes(method)) {
        const data = await readJSON(req);
        const idRoute = path.match(/^\/api\/links\/(\d+)$/);
        const groupRoute = path.match(/^\/api\/campaigns\/([^/]+)$/);
        if (method === 'POST' && path === '/api/links') {
          return json(res,db.transaction(() => db.insert(data,port,clock())),201);
        }
        if (method === 'POST' && path === '/api/campaigns') return json(res,db.createCampaign(data,port,clock()),201);
        if (idRoute && method === 'PATCH') return json(res,db.update(asId(idRoute[1]),data,port,clock()));
        if (idRoute && method === 'DELETE') {
          db.remove(asId(idRoute[1]),data.version);
          return json(res,{ok:true});
        }
        if (groupRoute && method === 'DELETE') {
          db.removeCampaign(normalizeCode(groupRoute[1]),data.snapshot);
          return json(res,{ok:true});
        }
      }
      check(false,'未找到接口',404);
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (!err.status) console.error('Orbit 服务错误',err.code ?? 'unknown');
      const message = err.status ? err.message : '服务暂时不可用';
      if (req.url.startsWith('/s/')) {
        res.writeHead(err.status || 500, {'Content-Type':'text/html; charset=utf-8'});
        return res.end('<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width"><title>Orbit · 链接不可用</title><style>body{font:18px system-ui;text-align:center;padding:20vh 12px;color:#253149;background:#f7f8fc}b{color:#4153d4}</style><b>Orbit</b><h2>' + message + '</h2><p>请向分享者索取新的链接。</p></html>');
      }
      return json(res,{error:message},err.status || 500);
    }
  });
  server.once('close',() => db.db.close());
  return server;
}

if (pathToFileURL(process.argv[1] ?? '').href === import.meta.url) {
  const port = Number(process.env.PORT || 4176);
  const server = createServer({ demo: process.env.ORBIT_DEMO !== '0', file:process.env.ORBIT_DB || undefined });
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  console.log('Orbit 短链分析  http://127.0.0.1:' + server.address().port);
}
