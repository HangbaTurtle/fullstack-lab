import { isIP } from 'node:net';
import { randomBytes } from 'node:crypto';

export const HOUR = 3600000;
export const DAY = 24 * HOUR;
export const OFFSET = 8 * HOUR;
export const devices = ['桌面端', '手机', '平板', '机器人'];
export const startOfDay = t => Math.floor((t + OFFSET) / DAY) * DAY - OFFSET;
export const displayTime = t => new Date(t + OFFSET).toISOString().slice(0, 19).replace('T', ' ');

export function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export function asId(value) {
  check(/^[1-9]\d{0,14}$/.test(value), '短链编号无效');
  return Number(value);
}

export function parseRange(params, now) {
  const rawDays = params.get('days') ?? '7';
  const scope = params.get('scope') ?? 'all';
  const link = params.get('link');
  const flags = params.getAll('excludeBots');
  check(flags.length === 0 || (flags.length === 1 && ['0','1'].includes(flags[0])), '机器人筛选无效');
  check(['1', '7', '30'].includes(rawDays), '统计周期无效');
  check(['all', 'live'].includes(scope), '数据范围无效');
  const days = Number(rawDays);
  const start = startOfDay(now) - (days - 1) * DAY;
  return {
    days, start, excludeBots: flags[0] === '1', end: now + 1, previous: start - days * DAY, scope,
    linkId: link === null ? null : asId(link),
    step: days === 1 ? HOUR : DAY, buckets: days === 1 ? 24 : days
  };
}

export function sourceOf(value) {
  if (!value) return '直接访问';
  try {
    const { hostname, protocol } = new URL(value);
    const host = hostname.toLowerCase().replace(/\.$/, '');
    if (!/^https?:$/.test(protocol) || !host.includes('.') || host.length > 253 ||
        isIP(host.replace(/^\[|\]$/g, '')) || /\.(local|localhost|internal)$/.test(host) ||
        !/^[a-z0-9.-]+$/.test(host)) return '直接访问';
    return host.replace(/^www\./, '');
  } catch { return '直接访问'; }
}

export function deviceOf(ua = '') {
  if (/bot\b|spider|crawler|preview|curl\/|wget\/|headless|bot\//i.test(ua)) return '机器人';
  if (/ipad|tablet|android(?!.*mobile)/i.test(ua)) return '平板';
  if (/iphone|mobile|ipod/i.test(ua)) return '手机';
  return '桌面端';
}

export function normalizeCode(value) {
  check(typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{1,47}$/.test(value), '短码须为 2 至 48 位英文、数字、短横线或下划线，以字母或数字开头');
  return value.toLowerCase();
}

export function generatedCode() {
  return randomBytes(5).toString('hex');
}

export function validateLink(data, existing, port, now) {
  const input = { ...existing, ...data };
  check(typeof input.url === 'string' && /^https?:\/\/[^/]/i.test(input.url) &&
        input.url.length <= 2048 && !/[\s\\\x00-\x1f\x7f]/.test(input.url), '请输入完整的 HTTP 或 HTTPS 地址');
  let url;
  try { url = new URL(input.url); } catch { check(false, '目标地址无效'); }
  check(url.hostname && !url.username && !url.password && url.href.length <= 2048, '目标地址无效或含登录凭据');
  check(!(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname.replace(/\.$/, '')) &&
        Number(url.port || (url.protocol === 'https:' ? 443 : 80)) === port), '不能指向短链服务自身');
  const title = (input.title ?? '');
  check(typeof title === 'string' && title.trim().length <= 90 && !/[\x00-\x1f\x7f]/.test(title), '标题最多 90 个字符，不能包含控制字符');
  const active = input.active ?? true;
  check(active === true || active === false, '启用状态无效');
  const expiresAt = input.expiresAt ?? null;
  check(expiresAt === null || (Number.isSafeInteger(expiresAt) && expiresAt < 253402271999000 &&
    (expiresAt > now || expiresAt === existing?.expiresAt)), '失效时间需晚于当前时间');
  const code = (!existing && !('code' in data)) || (!existing && input.code === '') ? null : normalizeCode(input.code);
  return { title: title.trim() || url.hostname.slice(0, 90), url: url.href, code, active, expiresAt };
}

export function csvRow(fields) {
  return fields.map(field => {
    const value = String(field ?? '');
    const safe = /^[\s\uFEFF]*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(',') + '\r\n';
}
