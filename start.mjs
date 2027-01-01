/* v2.9.18 兼容启动器：旧平台仍执行 node start.mjs 时，直接启动新版 gateway.mjs（不再套用 v2.9.13 包装器） */
await import('./gateway.mjs');
