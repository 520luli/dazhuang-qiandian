# 打桩千年·我挂机成仙 — Railway 部署仓库

仓库内已包含完整版 `gateway.mjs`（v2.9.13，含 Mantle 代理、账号续签与 WebSocket）。

Build Command：`node fetch-deps.mjs`（从 Gitee 拉取 `bridge.js` 和 `dazhuang-v2.9.11.html.gz` 并校验 SHA-256；不再拉取 `gateway.mjs`）

Start Command：`node start.mjs`

环境变量：
- `GW_SECRET`：固定的 64 位十六进制密钥
- `GAME_HTML=dazhuang-v2.9.11.html.gz`
- `BRIDGE_JS=bridge.js`
- `ALLOW_ORIGIN=https://4mj5dd5sd98fp.doubao.link`
- `PORT=8080`
