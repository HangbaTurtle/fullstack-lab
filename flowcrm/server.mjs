import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, join, resolve, sep } from 'node:path';
import { openStore } from './api/database.mjs';
import { ApiError } from './api/validate.mjs';
import { readAppointments } from './api/slotly.mjs';

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const dbFile = fileURLToPath(new URL('./data/flowcrm.sqlite', import.meta.url));
const media = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.woff': 'font/woff', '.woff2': 'font/woff2'
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function serve(req, res, pathname) {
  const name = pathname === '/' ? 'index.html' : pathname.slice(1);
  const type = media[extname(name).toLowerCase()];
  if (!type || /[\\:\x00-\x1f]/.test(name) || name.split('/').some(s => s.startsWith('.'))) {
    throw new ApiError(404, '文件不存在');
  }
  try {
    const [root, file] = await Promise.all([realpath(publicDir), realpath(join(publicDir, name))]);
    if (!file.startsWith(root + sep)) throw new ApiError(404, '文件不存在');
    const bytes = await readFile(file);
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    if (['ENOTDIR', 'ENOENT', 'EISDIR', 'EACCES', 'EINVAL'].includes(error.code)) {
      throw new ApiError(404, '文件不存在');
    }
    throw error;
  }
}

async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, '请求需使用 application/json');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new ApiError(413, '请求体超过 64 KiB');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* 统一处理格式错误 */ }
  throw new ApiError(400, '请求内容必须为 JSON 对象');
}

async function handle(req, res, store, appointments) {
  const { method, headers } = req;
  const port = req.socket.localPort;
  const host = headers.host?.toLowerCase();
  const suffix = port === 80 ? '' : ':' + port;
  if (host !== '127.0.0.1' + suffix && host !== 'localhost' + suffix) {
    throw new ApiError(403, '仅接受本机访问');
  }
  let path;
  try { path = decodeURIComponent(req.url.split('?')[0]); }
  catch { throw new ApiError(400, '路径格式错误'); }
  if (!path.startsWith('/') || path.startsWith('//')) throw new ApiError(400, '请求路径无效');

  if (!path.startsWith('/api/')) {
    if (!['GET', 'HEAD'].includes(method)) throw new ApiError(405, '此路径仅供读取');
    return serve(req, res, path);
  }

  if (method === 'GET' && path === '/api/state') return json(res, 200, store.read());
  if (path === '/api/appointments') {
    if (method === 'GET') return json(res, 200, store.preview(await appointments()));
    if (method !== 'POST') throw new ApiError(405, '仅支持 GET 和 POST');
    if ((headers.origin && headers.origin !== 'http://' + host) ||
        (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
      throw new ApiError(403, '拒绝跨来源修改');
    }
    const {id} = await readJson(req);
    const booking = (await appointments()).find(b=>b.id===id);
    if (!booking) throw new ApiError(404,'未找到这条预约');
    return json(res,200,store.sync(booking));
  }
  const route = /^\/api\/(companies|deals|notes|tasks|reset)(?:\/([a-zA-Z0-9_-]+))?$/.exec(path);
  if (!route) throw new ApiError(404, '没有此接口');
  const [, kind, id] = route;
  const create = method === 'POST' && !id;
  const mutate = ['PATCH', 'DELETE'].includes(method) && id && ['companies', 'deals', 'tasks'].includes(kind);
  if (!create && !mutate) throw new ApiError(405, '该接口不支持此请求方法');

  if ((headers.origin && headers.origin !== 'http://' + host) ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) {
    throw new ApiError(403, '拒绝跨来源修改');
  }
  const input = await readJson(req);
  const state = store.write(method, kind, id, input);
  json(res, create && kind !== 'reset' ? 201 : 200, state);
}

export function createApp({ filename = dbFile, appointments = readAppointments } = {}) {
  const store = openStore(filename);
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      await handle(req, res, store, appointments);
    } catch (error) {
      if (error instanceof ApiError) return json(res, error.status, { error: error.message });
      console.error(error);
      json(res, 500, { error: '服务暂时不可用，请查看终端日志' });
    }
  });
  server.once('close', store.close);
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('端口必须为 0–65535 的整数');
  const app = createApp();
  app.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? '端口已被占用，请更换 PORT 后重试。' : error);
    process.exitCode = 1;
  });
  app.listen(port, '127.0.0.1', () => {
    console.log('FlowCRM 已启动 http://127.0.0.1:' + app.address().port);
    console.log('数据文件 ' + dbFile);
  });
  process.once('SIGINT', () => app.close());
  process.once('SIGTERM', () => app.close());
}
