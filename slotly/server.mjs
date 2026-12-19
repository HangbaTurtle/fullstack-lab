import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Problem, assert, HOST, SERVICES } from './lib/calendar.mjs';
import { openStore } from './lib/store.mjs';
import { asIcs } from './lib/ical.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/shore.svg', ['shore.svg', 'image/svg+xml']],
  ['/lin.svg', ['lin.svg', 'image/svg+xml']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
]);
async function readBody(req) {
  assert(req.headers['content-type']?.split(';')[0].trim() === 'application/json', '请求体需要 JSON 格式。', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    assert(size <= 65536, '请求过长。', 413);
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Problem(400, 'JSON 解析失败。'); }
  assert(data && typeof data === 'object' && !Array.isArray(data), '请提交一个 JSON 对象。');
  return data;
}
export function makeServer(store) {
  return createServer(async (req, res) => {
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'"
    };
    function send(status, value, mime = 'application/json', extra = {}) {
      res.writeHead(status, {...headers, 'Content-Type': mime+'; charset=utf-8', ...extra});
      res.end(mime === 'application/json' ? JSON.stringify(value) : value);
    }
    try {
      const {method, headers: inbound} = req;
      const host = inbound.host;
      assert(/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host), '仅允许本机访问。', 403);
      const origin = 'http://' + host;
      assert(!inbound.origin || inbound.origin === origin, '不支持跨域请求。', 403);
      const url = new URL(req.url, origin);
      const route = url.pathname;
      const params = url.searchParams;
      const get = method === 'GET' || method === 'HEAD';
      if (get && assets.has(route)) {
        const [file, type] = assets.get(route);
        return send(200, readFileSync(new URL('./public/'+file, import.meta.url)), type);
      }
      if (get && route === '/api/availability') {
        return send(200, store.available(params.get('service') ?? 'design', params.get('zone') ?? HOST, params.get('moving')));
      }
      if (get && route === '/api/admin/bookings') {
        const {today,daily} = store.schedule();
        return send(200, {bookings:store.list(),services:SERVICES,today,daily});
      }
      if (get && route === '/api/admin/schedule') return send(200, store.schedule());
      if (method === 'PUT' && route === '/api/admin/schedule') return send(200, store.updateSchedule(await readBody(req)));
      if (method === 'POST' && route === '/api/bookings') {
        const item = store.create(await readBody(req));
        return send(item.replayed ? 200 : 201, item);
      }
      const match = /^\/api\/bookings\/([a-zA-Z0-9_-]{32})(\.ics)?$/.exec(route);
      if (match && get && match[2]) {
        return send(200, asIcs(store.details(match[1])), 'text/calendar',
          {'Content-Disposition': 'attachment; filename="slotly.ics"'});
      }
      if (match && get) return send(200, {...store.details(match[1]), services: SERVICES});
      if (match && !match[2] && method === 'PATCH') return send(200, store.change(match[1], await readBody(req)));
      throw new Problem(404, '没有找到这个地址。');
    } catch (err) {
      if (err instanceof Problem) return send(err.status, {error: err.message});
      if (err.errcode === 5) return send(503, {error: '服务繁忙，请重试。'});
      console.error(err);
      send(500, {error: '服务暂时不可用，请稍后重试。'});
    }
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT ?? 4174);
  const file = process.env.SLOTLY_DB || fileURLToPath(new URL('./data/slotly.sqlite', import.meta.url));
  if (file !== ':memory:') mkdirSync(dirname(file), {recursive:true});
  const store = openStore(file);
  const server = makeServer(store);
  server.on('close', store.close);
  server.on('error', err => {
    console.error(err.code === 'EADDRINUSE' ? '端口已占用，请更换 PORT。' : err);
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close());
  server.listen(port, '127.0.0.1', () => console.log('Slotly http://127.0.0.1:' + server.address().port));
}
