// server/gateway.mjs — 打桩千年 v2.9.11 网关 v2（无第三方依赖，Node 18+）
// 页面托管+注入桥 / /ws 实时（在线名单+聊天+资料+公告） / 账号注册·登录·改密 / 分享码 Cookie 标记 / 服务器时间
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '..');
const PORT = Number(process.env.PORT || process.env.GW_PORT || 8787);
const GW_SECRET = process.env.GW_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.GW_SECRET) console.warn('[gateway] GW_SECRET 未设置，已生成临时密钥（重启后旧 token 失效）');
const DATA_DIR = process.env.DATA_DIR || path.join(DIR, 'gw-data');
const GAME_HTML = process.env.GAME_HTML || path.join(ROOT, 'index.html');
const BRIDGE_JS = process.env.BRIDGE_JS || path.join(DIR, 'bridge.js');
const ALLOW = (process.env.ALLOW_ORIGIN || 'https://4mj5dd5sd98fp.doubao.link,http://localhost:8787,http://127.0.0.1:8787').split(',').map(s => s.trim()).filter(Boolean);
const TOKEN_TTL = 7 * 86400000;
const MANTLE_BASE = (process.env.MANTLE_BASE || 'https://mantledb.sh/v2/').replace(/\/+$/, '') + '/';
const MANTLE_NS_RE = /^dzqn-2026-[a-z0-9-]+$/;
const UPSTREAM_TIMEOUT = 8000;
const BROWSER_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- 账号（FileStore：users.json，原子写） ---------- */
function readUsers() { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'users.json'), 'utf8')) || {}; } catch (e) { return {}; } }
function writeUsers(u) { const f = path.join(DATA_DIR, 'users.json'); const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(u)); fs.renameSync(t, f); }
const pbkdf2 = (pass, salt) => new Promise((res, rej) => crypto.pbkdf2(String(pass), salt, 120000, 32, 'sha256', (e, k) => e ? rej(e) : res(k.toString('hex'))));
const b64u = b => Buffer.from(b).toString('base64url');
function signToken(p) { const body = b64u(JSON.stringify(p)); const sig = crypto.createHmac('sha256', GW_SECRET).update(body).digest('base64url'); return body + '.' + sig; }
function verifyToken(tok) {
  try {
    const parts = String(tok || '').split('.'); if (parts.length !== 2) return null;
    const want = crypto.createHmac('sha256', GW_SECRET).update(parts[0]).digest('base64url');
    if (parts[1].length !== want.length || !crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(want))) return null;
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!p || !p.uid || !p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}
const sameHash = (a, b) => { try { return a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch (e) { return false; } };

/* ---------- HTTP 小工具 ---------- */
function cors(req, res) { const o = req.headers.origin; if (o && (ALLOW.includes('*') || ALLOW.includes(o))) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-ZQ-Uid'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS'); res.setHeader('Access-Control-Max-Age', '600'); } }
function json(req, res, code, obj) { cors(req, res); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function readBody(req) { return new Promise((res) => { let n = 0; const a = []; req.on('data', c => { n += c.length; if (n > 1e6) { try { req.destroy(); } catch (e) {} return; } a.push(c); }); req.on('end', () => { try { res(a.length ? JSON.parse(Buffer.concat(a).toString('utf8')) : {}); } catch (e) { res({}); } }); req.on('error', () => res({})); }); }
function readRawBody(req, limit) { return new Promise((res, rej) => { let n = 0; const a = []; req.on('data', c => { n += c.length; if (n > limit) { try { req.destroy(); } catch (e) {} rej(new Error('body_too_large')); return; } a.push(c); }); req.on('end', () => res(Buffer.concat(a))); req.on('error', rej); }); }
async function fetchTimed(url, opt, ms) { const c = new AbortController(); const t = setTimeout(() => { try { c.abort(); } catch (e) {} }, ms || UPSTREAM_TIMEOUT); try { return await fetch(url, Object.assign({}, opt || {}, { signal: c.signal })); } finally { clearTimeout(t); } }
async function fetchCloudAcc(usernameLower) { try { const k = 'u_' + Buffer.from(String(usernameLower || ''), 'utf8').toString('base64url'); const r = await fetchTimed(MANTLE_BASE + 'dzqn-2026-acc/' + encodeURIComponent(k), { headers: { 'user-agent': BROWSER_UA, 'accept': 'application/json, text/plain, */*' } }); if (!r.ok) return null; const d = await r.json(); return (d && d.uid && d.salt && d.hash) ? d : null; } catch (e) { return null; } }
function authP(req) { return verifyToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')); }

/* ---------- WebSocket 极简实现（RFC6455 文本帧 + ping/pong/close） ---------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const wsAccept = key => crypto.createHash('sha1').update(key + GUID).digest('base64');
function wsSend(sock, opcode, data) {
  if (!sock || sock.destroyed) return;
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data || ''), 'utf8'); const len = buf.length; let head;
  if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
  else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  head[0] = 0x80 | opcode;
  try { sock.write(Buffer.concat([head, buf])); } catch (e) {}
}
function wsSendJson(c, o) { try { const s = JSON.stringify(o); if (s.length > 400000) return; wsSend(c.sock, 1, s); } catch (e) {} }

/* ---------- 在线状态与环形历史（全内存） ---------- */
const WS = { conns: new Set(), roster: new Map(), cards: new Map(), world: [], worldIds: new Set(), pm: new Map(), sect: new Map(), ann: null, annJson: '' };
const rosterList = () => Array.from(WS.roster.values());
let rosterTimer = null;
function rosterBroadcast() {
  if (rosterTimer) return;
  rosterTimer = setTimeout(() => {
    rosterTimer = null; const list = rosterList(); const msg = { t: 'roster', count: list.length, list: list.slice(0, 60) };
    WS.conns.forEach(c => { if (c.auth) wsSendJson(c, msg); });
  }, 800);
}
function wsClose(c) { WS.conns.delete(c); if (c.uid) { let still = false; WS.conns.forEach(x => { if (x.auth && x.uid === c.uid) still = true; }); if (!still) { WS.roster.delete(c.uid); rosterBroadcast(); } } c.uid = ''; c.auth = false; }

function wsHandle(c, m) {
  const t = m.t;
  if (t === 'ping') { if (c.uid) { const r = WS.roster.get(c.uid); if (r) r.at = Date.now(); } wsSendJson(c, { t: 'pong', now: Date.now() }); return; }
  if (t === 'auth') {
    const p = verifyToken(m.token);
    if (!p || String(p.uid) !== String(m.uid || '')) { wsSendJson(c, { t: 'auth-err', error: '身份校验失败，请重新登录' }); try { c.sock.end(); } catch (e) {} return; }
    c.auth = true; c.uid = String(p.uid);
    WS.roster.set(c.uid, { uid: c.uid, nickname: String(m.nickname || '').slice(0, 24), realm: String(m.realm || '').slice(0, 24), world: Number(m.world) || 0, sectId: String(m.sectId || '').slice(0, 40), power: Number(m.power) || 0, at: Date.now() });
    const list = rosterList();
    wsSendJson(c, { t: 'auth-ok', sid: c.sid, now: Date.now(), count: list.length, roster: list.slice(0, 60), ann: WS.ann });
    rosterBroadcast(); return;
  }
  if (!c.auth) return;
  const me = c.uid;
  if (t === 'presence') {
    const cur = WS.roster.get(me) || { uid: me };
    if (m.nickname != null) cur.nickname = String(m.nickname).slice(0, 24);
    if (m.realm != null) cur.realm = String(m.realm).slice(0, 24);
    if (m.world != null) cur.world = Number(m.world) || 0;
    if (m.sectId != null) cur.sectId = String(m.sectId).slice(0, 40);
    if (m.power != null) cur.power = Number(m.power) || 0;
    cur.at = Date.now(); WS.roster.set(me, cur); rosterBroadcast(); return;
  }
  if (t === 'roster') { const list = rosterList(); wsSendJson(c, { t: 'roster', count: list.length, list: list.slice(0, 60) }); return; }
  if (t === 'chat') {
    const ch = m.ch, msg = m.msg;
    if (!msg || typeof msg !== 'object' || !msg.id || String(msg.id).length > 80) return;
    if (ch === 'world') {
      if (WS.worldIds.has(msg.id)) return;
      WS.world.push(msg); WS.worldIds.add(msg.id);
      if (WS.world.length > 200) { const old = WS.world.shift(); if (old) WS.worldIds.delete(old.id); }
      const out = { t: 'chat', ch: 'world', msg: msg };
      WS.conns.forEach(x => { if (x.auth && x !== c) wsSendJson(x, out); });
    } else if (ch === 'pm') {
      const to = String(m.to || msg.to || ''); if (!to || to === me) return;
      const key = [me, to].sort().join('_'); let arr = WS.pm.get(key); if (!arr) { arr = []; WS.pm.set(key, arr); }
      if (arr.some(x => x && x.id === msg.id)) return;
      arr.push(msg); if (arr.length > 80) arr.shift();
      if (WS.pm.size > 300) { const k0 = WS.pm.keys().next().value; WS.pm.delete(k0); }
      const out = { t: 'chat', ch: 'pm', msg: msg };
      WS.conns.forEach(x => { if (x.auth && x !== c && (x.uid === to || x.uid === me)) wsSendJson(x, out); });
    } else if (ch === 'sect') {
      const cur = WS.roster.get(me); const sid = (cur && cur.sectId) || ''; if (!sid) return;
      if (m.sectId && String(m.sectId) !== sid) return;
      let arr = WS.sect.get(sid); if (!arr) { arr = []; WS.sect.set(sid, arr); }
      if (arr.some(x => x && x.id === msg.id)) return;
      arr.push(msg); if (arr.length > 100) arr.shift();
      const out = { t: 'chat', ch: 'sect', sectId: sid, msg: msg };
      WS.conns.forEach(x => { if (x.auth && x !== c) { const r = WS.roster.get(x.uid); if (r && r.sectId === sid) wsSendJson(x, out); } });
    }
    return;
  }
  if (t === 'pull') {
    const ch = m.ch;
    if (ch === 'world') wsSendJson(c, { t: 'chat-hist', ch: 'world', items: WS.world.slice(-200) });
    else if (ch === 'pm') { const to = String(m.peer || ''); if (!to) return; const key = [me, to].sort().join('_'); wsSendJson(c, { t: 'chat-hist', ch: 'pm', peer: to, items: (WS.pm.get(key) || []).slice(-80) }); }
    else if (ch === 'sect') { const r = WS.roster.get(me); const sid = (r && r.sectId) || ''; if (!sid) return; wsSendJson(c, { t: 'chat-hist', ch: 'sect', sectId: sid, items: (WS.sect.get(sid) || []).slice(-100) }); }
    return;
  }
  if (t === 'watch') {
    const uids = Array.isArray(m.uids) ? m.uids.slice(0, 300).map(String) : [];
    c.watch = new Set(uids); return;
  }
  if (t === 'profile') {
    const card = m.card; if (!card || typeof card !== 'object' || String(card.uid || '') !== me) return;
    if (JSON.stringify(card).length > 4096) return;
    WS.cards.set(me, card);
    const mySect = (WS.roster.get(me) || {}).sectId || '';
    const out = { t: 'profile', card: card };
    WS.conns.forEach(x => { if (!x.auth || x === c) return; const xs = (WS.roster.get(x.uid) || {}).sectId || ''; if (x.watch.has(me) || (mySect && xs === mySect)) wsSendJson(x, out); });
    return;
  }
  if (t === 'ann-sync') {
    const list = Array.isArray(m.list) ? m.list.slice(0, 12) : []; const sj = JSON.stringify(list);
    if (sj.length > 30000 || sj === WS.annJson) return;
    WS.ann = list; WS.annJson = sj;
    const out = { t: 'ann', list: list };
    WS.conns.forEach(x => { if (x.auth && x !== c) wsSendJson(x, out); });
    return;
  }
}

function wsOnData(c, chunk) {
  c.buf = Buffer.concat([c.buf, chunk]);
  while (true) {
    const b = c.buf; if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 512 * 1024) { try { c.sock.destroy(); } catch (e) {} return; }
    const need = off + (masked ? 4 : 0) + len; if (b.length < need) return;
    let payload = b.subarray(off + (masked ? 4 : 0), need);
    if (masked) { const mk = b.subarray(off, off + 4); const out = Buffer.alloc(len); for (let i = 0; i < len; i++) out[i] = payload[i] ^ mk[i & 3]; payload = out; }
    c.buf = b.subarray(need);
    if (op === 8) { try { c.sock.end(); } catch (e) {} return; }
    if (op === 9) { wsSend(c.sock, 10, payload); continue; }
    if (op === 10) { c.at = Date.now(); continue; }
    if (op === 1 && fin) { let m = null; try { m = JSON.parse(payload.toString('utf8')); } catch (e) { m = null; } if (m && typeof m === 'object') { try { wsHandle(c, m); } catch (e) {} } }
  }
}

function servePage(req, res, u) {
  let html; try { const raw = fs.readFileSync(GAME_HTML); html = /\.gz$/i.test(GAME_HTML) ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8'); } catch (e) { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('GAME_HTML 不存在或无法读取: ' + GAME_HTML); return; }
  const heads = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, private', 'Vary': 'Cookie, Origin' };
  const sc = u.searchParams.get('sharecode');
  if (sc) {
    const sec = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    heads['Set-Cookie'] = 'zq_share=' + encodeURIComponent(String(sc).slice(0, 32)) + '; Path=/; Max-Age=2592000; SameSite=Lax' + sec;
  }
  const inject = '<script>window.__ZQ_CONFIG__=Object.assign(window.__ZQ_CONFIG__||{},{gateway:location.origin,ws:(location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws",mantleProxy:location.origin+"/api/mantle/",sameOrigin:true});</script><script src="/zq-bridge.js"></script>';
  html = html.includes('</head>') ? html.replace('</head>', inject + '</head>') : (html.includes('</body>') ? html.replace('</body>', inject + '</body>') : (html + inject));
  res.writeHead(200, heads); res.end(html);
}

/* ---------- HTTP 路由 ---------- */
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    const p = u.pathname;
    if (req.method === 'OPTIONS') { cors(req, res); res.writeHead(204); res.end(); return; }
    if (p === '/api/time') return json(req, res, 200, { now: Date.now() });
    if (p === '/api/mantle-ping') return json(req, res, 200, { ok: true, proxy: true, ver: '2.9.13' });
    if (p.startsWith('/api/mantle/')) {
      const m = req.method || 'GET';
      if (!['GET', 'POST', 'DELETE'].includes(m)) return json(req, res, 405, { error: 'method not allowed' });
      const segs = p.slice('/api/mantle/'.length).split('/');
      let ns = '', key = '';
      try { ns = decodeURIComponent(segs[0] || ''); key = decodeURIComponent(segs.slice(1).join('/') || ''); } catch (e) { return json(req, res, 400, { error: 'bad path' }); }
      if (!MANTLE_NS_RE.test(ns) || !key || key.length > 300 || key.indexOf('/') >= 0 || key.indexOf('..') >= 0) return json(req, res, 400, { error: 'bad namespace or key' });
      let body;
      if (m === 'POST') { try { body = await readRawBody(req, 320000); } catch (e) { return json(req, res, 413, { error: 'body too large' }); } if (body.length > 300000) return json(req, res, 413, { error: 'body too large' }); }
      try {
        const upstream = MANTLE_BASE + encodeURIComponent(ns) + '/' + encodeURIComponent(key);
        const r = await fetchTimed(upstream, { method: m, headers: Object.assign({ 'User-Agent': BROWSER_UA, 'Accept': 'application/json, text/plain, */*' }, body ? { 'Content-Type': 'application/json' } : {}), body: body && body.length ? body : undefined });
        const ab = Buffer.from(await r.arrayBuffer());
        cors(req, res);
        res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-ZQ-Proxy': '1' });
        return res.end(ab);
      } catch (e) { return json(req, res, 502, { error: 'mantle upstream failed', detail: String((e && e.message) || e).slice(0, 120) }); }
    }
    if (p === '/api/auth/register' || p === '/api/auth/import') {
      const b = await readBody(req); const uname = String(b.username || '').trim(); const pass = String(b.password || '');
      if (!/^[\u4e00-\u9fa5A-Za-z0-9_]{2,12}$/.test(uname)) return json(req, res, 400, { error: '用户名需为 2~12 位中英文、数字或下划线' });
      if (pass.length < 6 || pass.length > 20) return json(req, res, 400, { error: '密码需为 6~20 位' });
      const key = uname.toLowerCase(); const users = readUsers();
      if (users[key]) return json(req, res, 409, { error: '用户名已存在' });
      const existingCloud = await fetchCloudAcc(key); if (existingCloud) return json(req, res, 409, { error: '用户名已存在' });
      let uid = String(b.uid || '').trim();
      if (!/^[A-Za-z0-9_\-]{4,40}$/.test(uid)) uid = 'u' + crypto.randomBytes(8).toString('hex');
      if (Object.values(users).some(x => x.uid === uid)) return json(req, res, 409, { error: '账号ID冲突，请重试' });
      const salt = crypto.randomBytes(12).toString('hex'); const hash = await pbkdf2(pass, salt);
      users[key] = { uid, username: uname, salt, hash, createdAt: Date.now() }; writeUsers(users);
      return json(req, res, 200, { token: signToken({ uid, u: uname, exp: Date.now() + TOKEN_TTL }), uid, username: uname });
    }
    if (p === '/api/auth/login') {
      const b = await readBody(req); const key = String(b.username || '').trim().toLowerCase(); const pass = String(b.password || '');
      let uu = readUsers()[key];
      if (!uu) {
        const ca = await fetchCloudAcc(key);
        if (!ca) return json(req, res, 404, { error: '账号尚未迁移到网关', code: 'not_imported' });
        const hc = await pbkdf2(pass, ca.salt);
        if (!sameHash(hc, ca.hash)) return json(req, res, 401, { error: '用户名或密码错误' });
        const users = readUsers(); users[key] = { uid: ca.uid, username: ca.username || String(b.username || '').trim(), salt: ca.salt, hash: ca.hash, createdAt: ca.createdAt || Date.now(), source: 'cloud' }; writeUsers(users);
        uu = users[key];
      }
      const h = await pbkdf2(pass, uu.salt);
      if (!sameHash(h, uu.hash)) return json(req, res, 401, { error: '用户名或密码错误' });
      return json(req, res, 200, { token: signToken({ uid: uu.uid, u: uu.username, exp: Date.now() + TOKEN_TTL }), uid: uu.uid, username: uu.username });
    }
    if (p === '/api/auth/resume') {
      const b = await readBody(req); const uname = String(b.username || '').trim(); const key = uname.toLowerCase(); const uid = String(b.uid || '').trim(); const hash = String(b.hash || '').trim();
      if (!key || !uid || !hash) return json(req, res, 400, { error: '参数不完整' });
      const users = readUsers(); let uu = users[key];
      if (!uu) {
        const ca = await fetchCloudAcc(key);
        if (!ca || String(ca.uid) !== uid || !sameHash(String(ca.hash || ''), hash)) return json(req, res, 401, { error: '账号校验失败' });
        uu = users[key] = { uid: ca.uid, username: ca.username || uname, salt: ca.salt, hash: ca.hash, createdAt: ca.createdAt || Date.now(), source: 'cloud' }; writeUsers(users);
      } else if (String(uu.uid) !== uid || !sameHash(String(uu.hash || ''), hash)) return json(req, res, 401, { error: '账号校验失败' });
      return json(req, res, 200, { token: signToken({ uid: uu.uid, u: uu.username, exp: Date.now() + TOKEN_TTL }), uid: uu.uid, username: uu.username });
    }
    if (p === '/api/auth/me') { const pl = authP(req); if (!pl) return json(req, res, 401, { error: '未登录' }); return json(req, res, 200, { uid: pl.uid, username: pl.u }); }
    if (p === '/api/auth/change-pass') {
      const pl = authP(req); if (!pl) return json(req, res, 401, { error: '未登录' });
      const b = await readBody(req); const oldp = String(b.old || ''), next = String(b.next || '');
      if (next.length < 6 || next.length > 20) return json(req, res, 400, { error: '密码需为 6~20 位' });
      const users = readUsers(); const key = Object.keys(users).find(k => users[k].uid === pl.uid);
      if (!key) return json(req, res, 404, { error: '账号不存在' });
      const uu = users[key]; const h = await pbkdf2(oldp, uu.salt);
      if (!sameHash(h, uu.hash)) return json(req, res, 401, { error: '原密码错误' });
      uu.salt = crypto.randomBytes(12).toString('hex'); uu.hash = await pbkdf2(next, uu.salt); uu.updatedAt = Date.now(); writeUsers(users);
      return json(req, res, 200, { ok: true, token: signToken({ uid: uu.uid, u: uu.username, exp: Date.now() + TOKEN_TTL }) });
    }
    if (p === '/wd-bridge.js' || p === '/zq-bridge.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(BRIDGE_JS)); return; }
    if (p === '/' || p === '/index.html') return servePage(req, res, u);
    json(req, res, 404, { error: 'not found' });
  } catch (e) { try { json(req, res, 500, { error: String((e && e.message) || e) }); } catch (e2) {} }
});

server.on('upgrade', (req, socket) => {
  try {
    const u = new URL(req.url, 'http://x'); if (u.pathname !== '/ws') { socket.destroy(); return; }
    const key = req.headers['sec-websocket-key']; if (!key) { socket.destroy(); return; }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n');
    socket.setNoDelay(true);
    const c = { sock: socket, buf: Buffer.alloc(0), auth: false, uid: '', sid: 'c' + crypto.randomBytes(6).toString('hex'), at: Date.now(), watch: new Set() };
    WS.conns.add(c);
    socket.on('data', chunk => { c.at = Date.now(); try { wsOnData(c, chunk); } catch (e) {} });
    /* R2-2：连上 10 秒内没发 auth 帧（没过 token 校验）就断开，防白占连接 */
    const authTimer = setTimeout(function () { if (!c.auth) { try { c.sock.destroy(); } catch (e) {} } }, 10000);
    socket.on('close', () => { clearTimeout(authTimer); wsClose(c); }); socket.on('error', () => { clearTimeout(authTimer); wsClose(c); });
  } catch (e) { try { socket.destroy(); } catch (e2) {} }
});

setInterval(() => {
  try {
    WS.conns.forEach(c => wsSend(c.sock, 9, Buffer.from('p')));
    const t = Date.now(); let ch = false;
    WS.roster.forEach((v, k) => { if (t - (v.at || 0) > 60000) { WS.roster.delete(k); ch = true; } });
    if (ch) rosterBroadcast();
  } catch (e) {}
}, 20000);

server.listen(PORT, () => console.log('[gateway v2.9.13] listening on :' + PORT + '  page=' + GAME_HTML));
