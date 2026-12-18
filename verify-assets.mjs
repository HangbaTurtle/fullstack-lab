// 用法：node verify-assets.mjs。只在临时目录启动服务，不打开浏览器或读取实际业务数据库。
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cp, lstat, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';
import config from './package.json' with { type: 'json' };

const root = dirname(fileURLToPath(import.meta.url));
const projects = ['showcase', ...Object.keys(config.projects)];
const entryApi = {
  flowcrm: '/api/state', slotly: '/api/availability', pulse: '/api/surveys',
  orbit: '/api/summary', folio: '/api/resumes'
};
const mime = {
  '.html': ['text/html'], '.css': ['text/css'], '.svg': ['image/svg+xml'],
  '.js': ['text/javascript', 'application/javascript'], '.mjs': ['text/javascript', 'application/javascript'],
  '.png': ['image/png'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'],
  '.webp': ['image/webp'], '.ico': ['image/x-icon', 'image/vnd.microsoft.icon'], '.woff2': ['font/woff2']
};

// 只复制项目运行与检查所需文件。目录中即使已有数据也不使用。
async function prepare(directory) {
  const roots = [...projects, 'launch.mjs', 'check.mjs', 'verify-assets.mjs', 'package.json'];
  for (const name of roots) {
    await cp(join(root, name), join(directory, name), {
      recursive: true,
      filter: async path => {
        const file = basename(path);
        if (file.startsWith('.') || ['data', 'node_modules', 'coverage'].includes(file)) return false;
        const stat = await lstat(path);
        return stat.isDirectory() || (stat.isFile() &&
          (file === 'package.json' || extname(file) === '.sql' || Object.hasOwn(mime, extname(file))));
      }
    });
  }
  const probes = [];
  try {
    for (const name of projects) {
      const probe = createServer(socket => socket.destroy());
      await new Promise((ok, fail) => probe.once('error', fail).listen(0, '127.0.0.1', ok));
      probes.push(probe);
    }
    const ports = Object.fromEntries(projects.map((name, i) => [name, probes[i].address().port]));
    // 只替换临时副本的端口号，允许与正在使用的套件并行运行。
    const file = join(directory, 'launch.mjs');
    const launch = await readFile(file, 'utf8');
    assert.match(launch, /const port = 4172;/, '请同步导航页端口配置');
    await writeFile(file, launch.replace('const port = 4172;', 'const port = ' + ports.showcase + ';'));
    const {showcase, ...appPorts} = ports;
    await writeFile(join(directory, 'package.json'), JSON.stringify({ ...config, projects: appPorts }));
    return showcase;
  } finally {
    await Promise.all(probes.map(server => new Promise(ok => server.close(ok))));
  }
}

async function syntaxCheck() {
  const scripts = (await readdir(root, { recursive: true })).filter(path => /\.m?js$/i.test(path));
  const pending = scripts.slice();
  const check = promisify(execFile);
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (pending.length) {
      const file = pending.pop();
      await check(process.execPath, ['--check', join(root, file)], { windowsHide: true });
    }
  }));
  console.log('node --check 通过 ' + scripts.length + ' 个脚本。');
}

async function checkProject(name, port) {
  const base = 'http://127.0.0.1:' + port + '/';
  const directory = name === 'showcase' ? join(root, name) : join(root, name, 'public');
  const resources = new Map();
  const modules = new Map();
  function local(ref, parent) {
    const url = new URL(ref, parent);
    assert.equal(url.origin, new URL(base).origin, name + ' 引用了非本地资源 ' + ref);
    url.hash = '';
    return url;
  }
  async function get(url, types) {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(4500) });
    assert.equal(res.status, 200, name + ' ' + url + ' HTTP ' + res.status);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    assert(types.includes(type), name + ' ' + url + ' 类型不正确 ' + type);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert(bytes.length, name + ' ' + url + ' 为空');
    return bytes;
  }
  async function asset(ref, parent = base) {
    if (/^data:|^#/i.test(ref)) return '';
    const url = local(ref, parent);
    if (resources.has(url.href)) return resources.get(url.href);
    const path = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const ext = extname(path).toLowerCase();
    assert(mime[ext], '未知资源类型 ' + url);
    const body = await get(url, mime[ext]);
    const file = resolve(directory, path);
    assert(file.startsWith(directory + sep), '资源超出目录 ' + file);
    if (ext !== '.html') {
      const bytes = await readFile(file);
      assert(bytes.equals(body), name + ' ' + url + ' 与文件不一致');
    }
    const source = body.toString('utf8');
    resources.set(url.href, source);
    if (ext === '.svg') {
      assert(/<svg\b[\s\S]*<\/svg>/i.test(source), name + ' SVG 不完整 ' + path);
    }
    if (ext === '.css') {
      assert(source.includes('{') && source.includes('}'), name + ' 样式表无规则 ' + path);
      const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)|@import\s+["']([^"']+)["']/gi)) {
        await asset(m[1] || m[2] || m[3] || m[4], url);
      }
    }
    if (['.js', '.mjs', '.html', '.svg'].includes(ext)) {
      // 包括通过 HTML 模板字符串插入的图片，例如 Slotly 中的头像和背景。
      for (const match of source.matchAll(/<(?:img|source|image|use)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
        if (!match[1].includes('$' + '{')) await asset(match[1], base);
      }
    }
    return source;
  }

  // VM 只做静态链接，不执行依赖 DOM 的客户端代码。导入路径或导出名称错误都会让链接失败。
  async function linker(ref, from) {
    assert(/^(?:\.{0,2}\/|https?:\/\/)/.test(ref), '不支持裸模块路径 ' + ref);
    const url = local(ref, from.identifier).href;
    if (!modules.has(url)) {
      modules.set(url, asset(url).then(source => new vm.SourceTextModule(source, { identifier: url })));
    }
    return modules.get(url);
  }
  const html = await asset('/');
  assert(/<title>[^<]+<\/title>/i.test(html), name + ' 缺少有效页面标题');
  const attr = (tag, key) => tag.match(new RegExp('\\s' + key + '\\s*=\\s*["\']([^"\']+)["\']', 'i'))?.[1];
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  assert(links.some(tag => attr(tag, 'rel') === 'stylesheet'), name + ' 缺少样式表入口');
  for (const tag of links) {
    if (['stylesheet', 'icon', 'modulepreload', 'preload'].includes(attr(tag, 'rel'))) {
      await asset(attr(tag, 'href'));
    }
  }
  const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
  assert(scripts.some(tag => attr(tag, 'src')), name + ' 缺少脚本入口');
  for (const tag of scripts) {
    const ref = attr(tag, 'src');
    if (!ref) continue;
    if (attr(tag, 'type') === 'module') {
      const main = await linker(ref, { identifier: base });
      if (main.status === 'unlinked') await main.link(linker);
    } else {
      new vm.Script(await asset(ref), { filename: ref });
    }
  }
  if (entryApi[name]) {
    const response = await get(local(entryApi[name], base), ['application/json']);
    const state = JSON.parse(response);
    assert(state && typeof state === 'object' && !state.error, name + ' 初始 API 数据异常');
  }
  console.log(name.padEnd(10) + '首页及资源 ' + resources.size + ' 个，ES 模块 ' + modules.size +
    ' 个' + (entryApi[name] ? '，' + entryApi[name] + ' 通过' : ''));
  return resources.size;
}

async function run(showcasePort) {
  await syntaxCheck();
  try {
    // 复用实际启动流程，未传入 --open。
    await import('./launch.mjs');
    assert(!process.exitCode, '服务启动失败');
    let total = 0;
    for (const name of projects) total += await checkProject(name, config.projects[name] || showcasePort);
    console.log('全部通过，共 ' + total + ' 个页面及静态资源、' + Object.keys(entryApi).length + ' 个入口接口。');
  } finally {
    if (process.listenerCount('SIGTERM')) process.emit('SIGTERM', 'SIGTERM');
  }
}

async function isolate() {
  const temp = await realpath(tmpdir());
  const directory = await mkdtemp(join(temp, 'fullstack-assets-'));
  try {
    const port = await prepare(directory);
    const env = { ...process.env, VERIFY_ASSETS_ROOT: directory, VERIFY_ASSETS_PORT: String(port) };
    delete env.LOCAL_SUITE_CHILD;
    for (const project of projects) delete env[project.toUpperCase() + '_DB'];
    const child = spawnSync(process.execPath, ['--experimental-vm-modules', 'verify-assets.mjs'], {
      cwd: directory, env, stdio: 'inherit', windowsHide: true
    });
    if (child.error) throw child.error;
    if (child.status !== 0) process.exitCode = 1;
  } finally {
    assert.equal(dirname(directory), temp);
    assert(basename(directory).startsWith('fullstack-assets-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 4 });
  }
}

if (process.env.VERIFY_ASSETS_ROOT && process.env.VERIFY_ASSETS_PORT) {
  assert.equal(await realpath(root), await realpath(process.env.VERIFY_ASSETS_ROOT));
  assert(basename(root).startsWith('fullstack-assets-'));
  await run(Number(process.env.VERIFY_ASSETS_PORT));
} else {
  await isolate();
}
