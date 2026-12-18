import { fork, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createProbe } from 'node:net';
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import config from './package.json' with { type: 'json' };

const root = fileURLToPath(new URL('./', import.meta.url));
const host = '127.0.0.1';
const port = 4172;
const url = n => 'http://' + host + ':' + n + '/';
const projects = Object.entries(config.projects);
const smoke = process.argv.includes('--smoke');
const media = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};

function showcase(directory) {
  return createServer(async (req, res) => {
    const fail = (status, text) => res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (![host + ':' + port, 'localhost:' + port].includes(req.headers.host)) return fail(403, '仅限本机访问');
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405, '此页面仅供读取');
    const path = req.url.split('?')[0];
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!path.startsWith('/') || (!['index.html', 'style.css', 'main.js'].includes(name) &&
        !/^(?:[\w-]+\/)*[\w-]+\.(?:svg|png|webp|jpe?g|ico|woff2)$/i.test(name))) {
      return fail(404, '文件不存在');
    }
    try {
      const file = await realpath(join(directory, name));
      if (!file.startsWith(directory + sep)) return fail(404, '文件不存在');
      const bytes = await readFile(file);
      res.writeHead(200, { 'Content-Type': media[extname(name).toLowerCase()], 'Content-Length': bytes.length });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      fail(404, '文件不存在');
    }
  });
}

function listen(server, number) {
  return new Promise((resolve, reject) => {
    const onError = err => reject(new Error('端口 ' + number + (err.code === 'EADDRINUSE'
      ? ' 已被占用，请先关闭对应程序后重试。' : ' 无法监听，错误码 ' + err.code)));
    server.once('error', onError);
    server.listen(number, host, () => {
      server.off('error', onError);
      resolve();
    });
  });
}

async function verify(number, stopped) {
  const deadline = Date.now() + 15000;
  while (!stopped() && Date.now() < deadline) {
    let response;
    try {
      response = await fetch(url(number), { redirect: 'manual', signal: AbortSignal.timeout(1200) });
    } catch {
      await delay(120);
      continue;
    }
    if (response.status !== 200 || !/^text\/html/i.test(response.headers.get('content-type') || '') ||
        !(await response.text()).trim()) {
      throw new Error('端口 ' + number + ' 没有返回有效的 HTML 首页，已取消打开浏览器。');
    }
    return;
  }
  if (!stopped()) throw new Error('等待首页超时 ' + url(number));
}

function openBrowser() {
  const [tool, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url(port)]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url(port)]];
  const browser = spawn(tool, args, { detached: true, stdio: 'ignore', windowsHide: true });
  browser.once('error', () => console.warn('请在浏览器手动打开 ' + url(port)));
  browser.unref();
}

async function main() {
  const children = new Set();
  let server;
  let stopping = false;

  function stop(error) {
    if (stopping) return;
    stopping = true;
    if (error) {
      console.error('启动器已停止。' + error.message);
      process.exitCode = 1;
    }
    server?.close();
    server?.closeAllConnections();
    for (const child of children) {
      if (child.connected) child.disconnect();
      else child.kill('SIGTERM');
    }
    // 先等子服务关闭数据库，仅对超时未退出的本次子进程强制回收。
    setTimeout(() => {
      for (const child of children) child.kill('SIGKILL');
    }, 3000).unref();
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop());
  process.once('uncaughtException', stop);
  try {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 17)) throw new Error('请安装 Node.js 22.17 或更高版本。');
    const directory = await realpath(join(root, 'showcase'));
    const ports = [port, ...projects.map(([, n]) => n)];
    // 先探测整组端口。遇到占用就停止，不会终止已存在的进程。
    for (const n of ports) {
      if (stopping) return;
      const probe = createProbe(socket => socket.destroy());
      await listen(probe, n);
      await new Promise(resolve => probe.close(resolve));
    }
    if (stopping) return;
    server = showcase(directory);
    await listen(server, port);
    if (stopping) return server.close();
    server.on('error', stop);
    for (const [name, number] of projects) {
      const cwd = join(root, name);
      const child = fork('server.mjs', [], {
        cwd,
        env: { ...process.env, PORT: String(number), LOCAL_SUITE_CHILD: '1' },
        execArgv: ['--import', import.meta.url],
        windowsHide: true
      });
      children.add(child);
      child.once('error', stop);
      child.once('exit', (code, signal) => {
        children.delete(child);
        if (!stopping) stop(new Error(name + ' 已意外退出，请检查端口 ' + number + ' 和上方日志。退出信息 ' + (signal || code)));
      });
    }
    await Promise.all(ports.map(n => verify(n, () => stopping)));
    if (stopping) return;
    if (children.size !== projects.length || [...children].some(child => !child.connected || child.exitCode !== null)) {
      throw new Error('部分项目启动中断，已取消打开浏览器。');
    }
    console.log('\n全部 ' + ports.length + ' 个首页检查通过。');
    if (smoke) return stop();
    console.log('打开项目导航 ' + url(port) + '  ·  按 Ctrl+C 停止所有服务。');
    if (process.argv.includes('--open')) openBrowser();
  } catch (error) {
    stop(error);
  }
}

// 只在启动器派生的子进程中预加载此分支。父进程异常退出时，IPC 断开也能触发清理。
if (process.env.LOCAL_SUITE_CHILD === '1' && process.channel) {
  process.once('disconnect', () => {
    if (!process.emit('SIGTERM', 'SIGTERM')) process.exit(0);
  });
  process.channel.unref();
} else {
  await main();
}
