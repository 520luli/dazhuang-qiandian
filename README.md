# 打桩千年·我挂机成仙 — 云端网关（v2.9.18）

本仓库只部署 **云端网关**（Node 18+，零第三方依赖，HTTP API + WebSocket）。
`gateway.mjs` 启动时从 `gateway-v2918.b64` 解压 v2.9.18 网关源码到系统临时目录运行（解压后与本地 `server/gateway.mjs` 一致）。
游戏页面仍由豆包应用 `app_17mrataz14k` 托管；新网关域名写入页面构建变量 `ZQ_GATEWAY_URL` 后覆盖发布原应用。

## 当前主用平台：Hostless（免费、不休眠、无需信用卡）

1. 打开 https://hostless.cloud/auth/login ，用 GitHub 账号 `520luli` 登录。
2. 新建项目/New project，再选择 Create resource → App。
3. 仓库选择 `520luli/dazhuang-qiandian`，分支 `main`；构建方式选 Auto；启动命令 `node gateway.mjs`（仓库根目录已带 `hostless.yaml`，会自动套用构建/启动/健康检查/低配资源）。
4. 在 Environment Variables 填：
   - `GW_SECRET`：固定 64 位十六进制密钥（不能每次变；换密钥只影响旧登录 token，重新登录即可，存档不丢）
   - `ALLOW_ORIGIN=https://4mj5dd5sd98fp.doubao.link`
   - 其余可留默认（`GAME_HTML=index.html`、`BRIDGE_JS=bridge.js`、`DATA_DIR` 默认系统临时目录、`MANTLE_BASE=https://mantledb.sh/v2/`）。
5. 部署成功后打开应用默认域名 `https://<app>.hostless.app`，验证 `GET /api/mantle-ping` 返回 `{"ok":true,"proxy":true,"ver":"2.9.18"}`；把域名发回对话，后续重建页面并覆盖发布 `app_17mrataz14k`。

## 备用/历史平台说明

- Railway 旧域名 `*.up.railway.app` 在中国大陆受限（移动网络 `Load failed`），仅保留作备用。
- Zeabur 已于 2026-12-31 停止运营，不再使用。
- `start.mjs` 是兼容启动壳，直接 `import './gateway.mjs'`。
- `fetch-deps.mjs` 不再依赖 Gitee，仅生成旧 Railway `GAME_HTML=dazhuang-v2.9.11.html.gz` 所需的占位页。
