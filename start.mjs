/* 网关启动包装器 v2.9.13：在不改动已部署 gateway.mjs 的前提下，为 /api/mantle 代理与 /api/auth/resume 兜底 */
import http from 'node:http';
import crypto from 'node:crypto';

const ALLOW = (process.env.ALLOW_ORIGIN || '*').split(',').map(s => s.trim()).filter(Boolean);
const GW_SECRET = process.env.GW_SECRET || '';
const MANTLE_BASE = (process.env.MANTLE_BASE || 'https://mantledb.sh/v2/').replace(/\/+$/, '') + '/';
const MANTLE_NS_RE = /^dzqn-2026-[a-z0-9-]+$/;
const BROWSER_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
const TIMEOUT = 8000;

function cors(req, res) {
  const o = req.headers.origin;
  if (o && (ALLOW.includes('*') || ALLOW.includes(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-ZQ-Uid');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}
function sendJson(req, res, code, obj) {
  cors(req, res);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let n = 0; const a = [];
    req.on('data', c => { n += c.length; if (n > limit) { try { req.destroy(); } catch (e) {} reject(new Error('body_too_large')); return; } a.push(c); });
    req.on('end', () => resolve(Buffer.concat(a)));
    req.on('error', reject);
  });
}
async function fetchTimed(url, opt) {
  const c = new AbortController();
  const t = setTimeout(() => { try { c.abort(); } catch (e) {} }, TIMEOUT);
  try { return await fetch(url, Object.assign({}, opt || {}, { signal: c.signal })); }
  finally { clearTimeout(t); }
}
function accKey(usernameLower) { return 'u_' + Buffer.from(String(usernameLower || ''), 'utf8').toString('base64url'); }
async function fetchCloudAcc(usernameLower) {
  try {
    const r = await fetchTimed(MANTLE_BASE + 'dzqn-2026-acc/' + encodeURIComponent(accKey(usernameLower)), { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json, text/plain, */*' } });
    if (!r.ok) return null;
    const d = await r.json();
    return (d && d.uid && d.salt && d.hash) ? d : null;
  } catch (e) { return null; }
}
function sameHash(a, b) { try { return a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch (e) { return false; } }
function signToken(p) {
  if (!GW_SECRET) return '';
  const body = Buffer.from(JSON.stringify(p), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', GW_SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}

async function handleExtra(req, res) {
  let u; try { u = new URL(req.url, 'http://localhost'); } catch (e) { return false; }
  const p = u.pathname;
  const isProxy = p.indexOf('/api/mantle/') === 0;
  const isPing = p === '/api/mantle-ping';
  const isResume = p === '/api/auth/resume';
  if (!isProxy && !isResume && !isPing) return false;

  if (req.method === 'OPTIONS') { cors(req, res); res.writeHead(204); res.end(); return true; }
  if (isPing) {
    if (req.method !== 'GET') { sendJson(req, res, 405, { error: 'method not allowed' }); return true; }
    sendJson(req, res, 200, { ok: true, proxy: true, ver: '2.9.13' });
    return true;
  }
  if (isResume) {
    if (req.method !== 'POST') { sendJson(req, res, 405, { error: 'method not allowed' }); return true; }
    let b = {}; try { b = JSON.parse((await readRaw(req, 1e6)).toString('utf8') || '{}'); } catch (e) { b = {}; }
    const uname = String(b.username || '').trim(); const key = uname.toLowerCase(); const uid = String(b.uid || '').trim(); const hash = String(b.hash || '').trim();
    if (!key || !uid || !hash) { sendJson(req, res, 400, { error: '参数不完整' }); return true; }
    if (!GW_SECRET) { sendJson(req, res, 503, { error: '网关密钥未配置' }); return true; }
    const ca = await fetchCloudAcc(key);
    if (!ca || String(ca.uid) !== uid || !sameHash(String(ca.hash || ''), hash)) { sendJson(req, res, 401, { error: '账号校验失败' }); return true; }
    const token = signToken({ uid: ca.uid, u: ca.username || uname, exp: Date.now() + 7 * 86400000 });
    sendJson(req, res, 200, { token: token, uid: ca.uid, username: ca.username || uname });
    return true;
  }
  // /api/mantle/<ns>/<key>
  const m = req.method || 'GET';
  if (!['GET', 'POST', 'DELETE'].includes(m)) { sendJson(req, res, 405, { error: 'method not allowed' }); return true; }
  const segs = p.slice('/api/mantle/'.length).split('/');
  let ns = '', key = '';
  try { ns = decodeURIComponent(segs[0] || ''); key = decodeURIComponent(segs.slice(1).join('/') || ''); } catch (e) { sendJson(req, res, 400, { error: 'bad path' }); return true; }
  if (!MANTLE_NS_RE.test(ns) || !key || key.length > 300 || key.indexOf('/') >= 0 || key.indexOf('..') >= 0) { sendJson(req, res, 400, { error: 'bad namespace or key' }); return true; }
  let body;
  if (m === 'POST') {
    try { body = await readRaw(req, 320000); } catch (e) { sendJson(req, res, 413, { error: 'body too large' }); return true; }
    if (body.length > 300000) { sendJson(req, res, 413, { error: 'body too large' }); return true; }
  }
  try {
    const upstream = MANTLE_BASE + encodeURIComponent(ns) + '/' + encodeURIComponent(key);
    const r = await fetchTimed(upstream, {
      method: m,
      headers: Object.assign({ 'User-Agent': BROWSER_UA, 'Accept': 'application/json, text/plain, */*' }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body && body.length ? body : undefined
    });
    const ab = Buffer.from(await r.arrayBuffer());
    cors(req, res);
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-ZQ-Proxy': '1' });
    res.end(ab);
  } catch (e) { sendJson(req, res, 502, { error: 'mantle upstream failed' }); }
  return true;
}

const origCreateServer = http.createServer;
http.createServer = function (listener) {
  return origCreateServer.call(http, function (req, res) {
    Promise.resolve(handleExtra(req, res)).then(function (handled) {
      if (!handled) listener(req, res);
    }).catch(function () { try { sendJson(req, res, 500, { error: 'gateway wrapper error' }); } catch (e) {} });
  });
};
console.log('[gateway-wrapper v2.9.13] Mantle proxy + resume enabled');
await import('./gateway.mjs');
