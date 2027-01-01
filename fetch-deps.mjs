// 打桩千年 v2.9.18 — Zeabur/Railway 网关构建脚本
// 游戏页面由豆包应用 app_17mrataz14k 托管；本仓库只部署云端网关（API + WebSocket）。
// 不再从 Gitee 拉取已过期的 v2.9.11 页面与 bridge.js；为旧 Railway 的 GAME_HTML 环境变量生成占位页，确保 / 返回 200。
import fs from 'node:fs';
import zlib from 'node:zlib';

console.log('[fetch-deps] gateway-only v2.9.18: no external files required');
try {
  if (!fs.existsSync('dazhuang-v2.9.11.html.gz')) {
    fs.writeFileSync('dazhuang-v2.9.11.html.gz', zlib.gzipSync(fs.readFileSync('index.html')));
    console.log('[fetch-deps] wrote placeholder page for legacy GAME_HTML path');
  }
} catch (e) {
  console.warn('[fetch-deps] placeholder skipped:', e.message);
}
