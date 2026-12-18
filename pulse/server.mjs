import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve,extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './api/store.mjs';
import { AppError, plain, requireValue as ensure } from './public/schema.js';

const base = fileURLToPath(new URL('.',import.meta.url));
const files = new Map(['index.html','style.css','app.js','ui.js','schema.js','templates.js',
  'editor.js','reports.js','respond.js','logo.svg'].map(file => [
    '/'+file, readFileSync(resolve(base,'public',file))
  ]));
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml' };

async function readInput(req) {
  ensure(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''),'只接受 JSON 请求',415);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    ensure(bytes <= 512*1024, '请求过大，最多 512 KB',413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError('无法解析 JSON'); }
  ensure(plain(body),'请求内容应为对象');
  return body;
}
export function createApp({dbPath=process.env.PULSE_DB || resolve(base,'data','pulse.sqlite'),
  seed=process.env.PULSE_SEED !== '0'}={}) {
  const store = createStore({dbPath,seed});
  const server = createServer(async (req,res) => {
    const send = (code,data,type='application/json') => {
      const bytes = type === 'application/json' ? JSON.stringify(data) : data;
      res.writeHead(code,{
        'Content-Type':type+'; charset=utf-8',
        'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
      });
      res.end(bytes);
    };
    try {
      const host = req.headers.host;
      ensure(/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host ?? ''),'仅支持本机访问',403);
      const origin = 'http://' + host;
      ensure(!req.headers.origin || req.headers.origin === origin,'不接受跨站访问',403);
      const url = new URL(req.url,origin);
      ensure(url.origin === origin,'请求地址无效',400);
      const path = url.pathname;
      const method = req.method;
      if (method === 'GET') {
        const key = path === '/' || /^\/s\/[\w-]+$/.test(path) ? '/index.html' : path;
        if (files.has(key)) return send(200,files.get(key),mime[extname(key)]);
      }
      const input = ['POST','PATCH','DELETE'].includes(method) ? await readInput(req) : {};
      const query = Object.fromEntries(url.searchParams);
      if (path === '/api/surveys') {
        if (method === 'GET') return send(200,store.list());
        if (method === 'POST') return send(201,store.create(input.content));
      }
      const publicMatch = path.match(/^\/api\/public\/([\w-]+)$/);
      if (publicMatch) {
        if (method === 'GET') return send(200,store.publicForm(publicMatch[1]));
        if (method === 'POST') {
          const result = store.submit(publicMatch[1],input);
          return send(result.duplicate ? 200 : 201,result);
        }
      }
      const match = path.match(/^\/api\/surveys\/([\w-]+)(?:\/(publish|close|results|responses\.csv))?$/);
      if (match) {
        const [,id,action=''] = match;
        switch (method+' '+action) {
          case 'GET ': return send(200, store.detail(id));
          case 'PATCH ': return send(200, store.save(id,input));
          case 'DELETE ': return send(200, store.remove(id,input));
          case 'POST publish': return send(200, store.publish(id,input));
          case 'POST close': return send(200,store.close(id,input));
          case 'GET results': return send(200,store.results(id,query));
          case 'GET responses.csv': {
            const csv = store.csv(id,query.version);
            res.setHeader('Content-Disposition',`attachment; filename="pulse-${id.slice(0,8)}-v${csv.version}.csv"`);
            return send(200,csv.data,'text/csv');
          }
        }
      }
      send(404,{error:'未找到此资源'});
    } catch (err) {
      if (err instanceof AppError) return send(err.status,{error:err.message,index:err.index});
      console.error(err);
      send(500,{error:'服务暂时不可用，请检查终端日志'});
    }
  });
  server.on('close',()=>store.shutdown());
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4175);
  if (!Number.isInteger(port) || port<0 || port>65535) throw new Error('PORT 应为 0 到 65535 的整数');
  const server = createApp();
  server.on('error', err => {
    console.error(err.code === 'EADDRINUSE' ? `端口 ${port} 已占用，请设置 PORT 后重试。` : err);
    process.exitCode = 1;
  });
  server.listen(port,'127.0.0.1',()=>console.log(`Pulse 问卷  http://127.0.0.1:${server.address().port}/`));
  process.once('SIGINT',()=>server.close());
  process.once('SIGTERM',()=>server.close());
}
