/* 打桩千年 部署层接入桥 v2（不改游戏源码：只写 __ZQ_CONFIG__ 并启动 V27.WS 自动连接/重连/身份注入/首拉历史） */
(function () {
  try {
    var cfg = window.__ZQ_CONFIG__ = window.__ZQ_CONFIG__ || {};
    if (!cfg.ws) cfg.ws = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    if (!cfg.gateway) cfg.gateway = location.origin;
    var m = /[?&]sharecode=([^&#]+)/.exec(location.search || '');
    if (m) { try { localStorage.setItem('zq_share_src', decodeURIComponent(m[1]).slice(0, 32)); } catch (e) {} }
    try { var cm = /(?:^|;\s*)zq_share=([^;]+)/.exec(document.cookie || ''); if (cm) localStorage.setItem('zq_share_src', decodeURIComponent(cm[1]).slice(0, 32)); } catch (e) {}
    if (window.V27 && V27.WS && V27.WS.boot) V27.WS.boot();
  } catch (e) {}
})();
