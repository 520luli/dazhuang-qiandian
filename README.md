# 打桩千年·我挂机成仙 v2.9.11 — Render 部署镜像

主文件与网关源码存放在 Gitee：https://gitee.com/liang-m/dazhuang-qiandian

Render Build Command：`node fetch-deps.mjs`（自动从 Gitee 下载 gateway.mjs、bridge.js、dazhuang-v2.9.11.html.gz 并校验 SHA-256）

Render Start Command：`node gateway.mjs`

环境变量：
- GW_SECRET=固定的64位十六进制
- GAME_HTML=dazhuang-v2.9.11.html.gz
- BRIDGE_JS=bridge.js
- ALLOW_ORIGIN=https://4mj5dd5sd98fp.doubao.link
