/* 打桩千年 v2.9.18 网关启动器
 * 源码保存在本目录 gateway-v2918.b64（gzip+base64，与本地 server/gateway.mjs 一致）；
 * 启动时解压到同目录 gateway-runtime.mjs 并运行，避免平台对导入 JSON/二进制文件的支持差异。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.GAME_HTML) process.env.GAME_HTML = path.join(dir, 'index.html');
if (!process.env.BRIDGE_JS) process.env.BRIDGE_JS = path.join(dir, 'bridge.js');
if (!process.env.DATA_DIR) process.env.DATA_DIR = path.join(dir, 'gw-data');

const b64 = fs.readFileSync(path.join(dir, 'gateway-v2918.b64'), 'utf8').replace(/\s+/g, '');
const src = zlib.gunzipSync(Buffer.from(b64, 'base64'));
fs.writeFileSync(path.join(dir, 'gateway-runtime.mjs'), src);
await import('./gateway-runtime.mjs');
