/**
 * 公共配置：只放可以公开在浏览器里的值（publishableKey 本身不带权限，
 * 真正的权限由服务端的 Origin 校验 + RLS 决定）。
 */
window.KB_CONFIG = {
  endpoint: 'https://zhifan-kb-67938.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_zJ8RAf6gdgunnVXxx7AfaD_bgW85xm2RXPm7ucjaoaSYnI4yBmrLs77'
};
