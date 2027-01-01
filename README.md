# 打桩千年·我挂机成仙 — 云端网关部署仓库（v2.9.18）

本仓库只部署 **云端网关**（Node 18+，零第三方依赖，HTTP API + WebSocket）。
仓库内 `gateway.mjs` 是启动器，`gateway-v2918.b64` 是 v2.9.18 网关源码的 gzip+base64 快照（与本地 `server/gateway.mjs` 一致），启动时自动解压到 `gateway-runtime.mjs` 运行。
游戏页面仍由豆包应用 `app_17mrataz14k` 托管；网关地址写入页面构建变量 `ZQ_GATEWAY_URL`。

## Zeabur 部署（推荐，使用大陆可访问的 zeabur.app 域名）

1. 用 GitHub 账号登录 Zeabur，新建项目 → 选择本仓库 `520luli/dazhuang-qiandian`，分支 `main`；区域优先选香港/新加坡/日本（不要选需要 ICP 备案的中国大陆节点）。
2. Zeabur 会自动读取 `package.json` / `zbpack.json`：
   - Build Command：`node fetch-deps.mjs`
   - Start Command：`node gateway.mjs`
   - 服务端口：由平台 `PORT` 环境变量注入（不要写死）
3. 在服务的 Variables/环境变量中填：

| 变量 | 值 | 说明 |
|---|---|---|
| `GW_SECRET` | 从 Railway 复制原来的固定 64 位十六进制密钥 | **必须与旧网关一致**，否则玩家旧登录 token 失效（重新登录可恢复） |
| `ALLOW_ORIGIN` | `https://4mj5dd5sd98fp.doubao.link` | 豆包线上页来源 |
| `GAME_HTML` | `index.html`（可不填，默认就是它） | 网关自带的状态占位页（游戏本体不在这里托管） |
| `BRIDGE_JS` | `bridge.js`（可不填，默认就是它） | 兼容旧路径 `/zq-bridge.js` |
| `DATA_DIR` | `/tmp/gw-data`（可不填） | 临时数据目录；账号同时保存在云端 Mantle，无持久盘也能恢复 |
| `MANTLE_BASE` | `https://mantledb.sh/v2/` | 默认值，可不填 |

4. 在 Networking/Domains 里生成一个 `*.zeabur.app` 公网域名。
5. 手机 Safari 打开 `https://<你的域名>/api/mantle-ping`，返回 `{"ok":true,"proxy":true,"ver":"2.9.18"}` 即成功。
6. 用新域名重新构建游戏页并覆盖发布到原应用（不要换链接）：

```bash
ZQ_GATEWAY_URL=https://<你的域名> python3 build.py
```

把 `dist/index.html` 覆盖发布到 `app_17mrataz14k`。

## 验证清单

- `GET /api/mantle-ping` → `ver: 2.9.18`
- `GET /api/time` → `{"now":...}`
- `/ws` 可完成 WebSocket 升级
- 浏览器控制台无 CORS 错误

## 说明

- 免费套餐空闲会休眠，首次打开可能有数秒冷启动；之后访问会恢复。
- 旧 Railway 域名 `*.up.railway.app` 在中国大陆受限，所以迁到 Zeabur；Railway 可保留作备用，不再作为线上默认网关。
- `start.mjs` 只是兼容旧平台的启动壳，直接 `import './gateway.mjs'`；旧 v2.9.13 包装器已移除，`/api/mantle` 的鉴权与限速由 v2.9.18 网关统一处理。
