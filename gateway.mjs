/* 打桩千年 v2.9.18 网关启动器（Hostless / Zeabur / Railway 通用）
 * 网关源码保存在同目录 gateway-v2918.b64（gzip+base64，与本地 server/gateway.mjs 一致）；
 * 启动时解压到系统临时目录再加载，兼容只读文件系统。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.GAME_HTML) process.env.GAME_HTML = path.join(dir, 'index.html');
if (!process.env.BRIDGE_JS) process.env.BRIDGE_JS = path.join(dir, 'bridge.js');
if (!process.env.DATA_DIR) process.env.DATA_DIR = path.join(os.tmpdir(), 'gw-data');

const runtimePath = path.join(os.tmpdir(), 'zq-gateway-runtime-v2918.mjs');
if (!fs.existsSync(runtimePath)) {
  const b64 = fs.readFileSync(path.join(dir, 'gateway-v2918.b64'), 'utf8').replace(/\s+/g, '');
  fs.writeFileSync(runtimePath, zlib.gunzipSync(Buffer.from(b64, 'base64')));
}
await import(pathToFileURL(runtimePath).href);
