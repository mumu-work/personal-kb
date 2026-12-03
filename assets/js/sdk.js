/**
 * 云客户端初始化：只做一次，之后 auth / database 共用同一个实例。
 */
(function () {
  var cfg = window.KB_CONFIG || {};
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
