-- 知返 · Supabase 补齐（幂等，可重复执行）
--
-- 实测结论（用真实账号登录后逐表验证）：
--   可读 10 张：modules / nodes / relations / pending_items / pending_links /
--              snapshots / config / events / projects / interviews
--   缺权限 4 张：blocks / versions / batches / materials  → 42501 permission denied
--
-- 本脚本只做两件事：补这 4 张表的 GRANT、给 nodes 补两个字段。
-- 不 drop policy、不 revoke —— 你的 RLS 设计保持原样。

begin;

-- 1) 补齐 4 张表的权限（正文区块 / 版本 / 批次 / 资料）
grant select, insert, update, delete
  on public.blocks, public.versions, public.batches, public.materials
  to authenticated;

-- 2) nodes 补两个字段
--    tags         标签（数据字典注明：不要塞进 path，另开一列）
--    is_sensitive 卡片级敏感（产品确认卡片也要能标敏感）
alter table public.nodes add column if not exists tags         text[]  not null default '{}';
alter table public.nodes add column if not exists is_sensitive boolean not null default false;

commit;

-- 3) 自检：14 张表对 authenticated 的增删改查应全部为 true
select
  c.relname as "表名",
  bool_or(g.privilege_type = 'SELECT') as "可读",
  bool_or(g.privilege_type = 'INSERT') as "可写",
  bool_or(g.privilege_type = 'UPDATE') as "可改",
  bool_or(g.privilege_type = 'DELETE') as "可删"
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join information_schema.role_table_grants g
       on g.table_name = c.relname
      and g.table_schema = 'public'
      and g.grantee = 'authenticated'
where n.nspname = 'public' and c.relkind = 'r'
group by c.relname
order by c.relname;
