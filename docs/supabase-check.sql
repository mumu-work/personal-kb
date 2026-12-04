-- 知返 · Supabase 结构自检（只读，不改任何数据）
-- 用法：Supabase Dashboard → 左侧 SQL Editor → New query → 全选粘贴 → Run
--      把整段结果复制回来给开发，就能生成精确的初始化脚本。
--
-- 为什么需要这一步：
--   anon / publishable key 只能读写数据，不能建表、不能改授权。
--   现在 4 张表都存在，但 anon 和 authenticated 都没有 GRANT，
--   所以任何人（包括登录后）读都会得到 42501 permission denied。

select
  c.relname as "表名",
  c.relrowsecurity as "已开RLS",
  (select count(*) from pg_policies p
     where p.schemaname = 'public' and p.tablename = c.relname) as "策略数",
  (select string_agg(a.attname || ' : ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum)
     from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as "列_名与类型"
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
