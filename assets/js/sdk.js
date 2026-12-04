/**
 * 客户端初始化：只做一次，之后 auth / 数据层共用同一个实例。
 *
 * backend 两种：
 *   'supabase'  → 用 sb-auth.js 建认证，数据走 q-supabase.js（推荐，GitHub Pages 长期使用）
 *   'workbuddy' → 旧路径，用平台云 SDK
 */
(function () {
  var cfg = window.KB_CONFIG || {};
  var backend = cfg.backend || 'supabase';
  window.KB_BACKEND = backend;

  if (backend === 'supabase') {
    if (!window.KBAuth || typeof window.KBAuth.createAuth !== 'function') {
      window.KB_INIT_ERROR = '认证模块没有加载（sb-auth.js），请检查部署是否完整';
      return;
    }
    try {
      window.KBCloud = {
        auth: window.KBAuth.createAuth(cfg),
        database: null
      };
    } catch (e) {
      window.KB_INIT_ERROR = (e && e.message) ? e.message : String(e);
    }
    return;
  }

  // ---- 旧路径：WorkBuddy 云 ----
  if (!window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== 'function') {
    window.KB_INIT_ERROR = '云 SDK 没有加载成功，请检查网络后刷新';
    return;
  }
  try {
    window.KBCloud = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: cfg.endpoint,
      oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
      publishableKey: cfg.publishableKey
    });
  } catch (e) {
    window.KB_INIT_ERROR = (e && e.message) ? e.message : String(e);
  }
})();
