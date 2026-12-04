/**
 * 公共配置：只放可以公开在浏览器里的值。
 *
 * Supabase 的 publishable / anon key 按设计就是公开的（它本身不带权限，
 * 真正的门是 RLS 与 GRANT），放进前端是正常做法，不含任何笔记内容。
 *
 * backend 切换数据源：
 *   'supabase'  → 你自己的 Supabase（GitHub Pages 长期使用）
 *   'workbuddy' → 平台云（旧路径，保留以便回切）
 */
window.KB_CONFIG = {
  backend: 'supabase',

  supabaseUrl: 'https://ikpksxfhngikgcnbqger.supabase.co',
  supabaseKey: 'sb_publishable_kYNu03t2Wl3QfAlh4YBLdA__MzyJ8u3',

  // 旧路径：WorkBuddy 云（回切时把 backend 改成 'workbuddy'）
  endpoint: 'https://zhifan-kb-67938.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_zJ8RAf6gdgunnVXxx7AfaD_bgW85xm2RXPm7ucjaoaSYnI4yBmrLs77'
};
