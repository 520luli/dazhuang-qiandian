// 打桩千年 v2.9.11 — Render 构建脚本：从 Gitee 拉取网关与主页面并校验 SHA-256
import fs from 'node:fs';
import crypto from 'node:crypto';
const BASE = 'https://gitee.com/liang-m/dazhuang-qiandian/raw/master/';
const FILES = [
  ['gateway.mjs', '047f0766376db14675c8e62440d9c0aadc5df1fd60a099e7b6cbd4e898810941'],
  ['bridge.js', '2a65cc4b604ea2df29311f06d10a48c0147174236951cc7fa87743c74278c837'],
  ['dazhuang-v2.9.11.html.gz', '0ea54c1f370aae5396c379f41372dce66035ecdb24c4ab92abdbbf776d4219e2'],
];
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
for (const [name, want] of FILES) {
  let lastErr;
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(BASE + name, { redirect: 'follow', headers: { 'user-agent': 'dazhuang-render-build' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      const got = sha(buf);
      if (got !== want) throw new Error('SHA-256 mismatch ' + got);
      fs.writeFileSync(name, buf);
      console.log('[fetch-deps] OK', name, buf.length, got.slice(0, 12));
      lastErr = null; break;
    } catch (e) { lastErr = e; console.warn('[fetch-deps] try', i, 'failed for', name, e.message); }
  }
  if (lastErr) { console.error('[fetch-deps] FAILED', name, lastErr.message); process.exit(1); }
}
