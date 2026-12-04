-- 知返 · Supabase 增量脚本（只补两列，不动权限与策略）
--
-- 【重要】不要执行会 drop policy / revoke 的脚本。
-- 本库的 RLS 是设计的一部分：14 张表默认拒绝、匿名不授查询权、
-- 13 个 fn_* 函数只授给登录用户（见《数据字典》第九节）。
-- 重建策略会破坏这个设计。
--
-- 本脚本只做一件事：给 nodes 补两个字段
--   tags         标签（数据字典明确说不要塞进 path，另开一列）
--   is_sensitive 卡片级敏感（产品确认卡片也要能标敏感）

alter table public.nodes add column if not exists tags         text[]  not null default '{}';
alter table public.nodes add column if not exists is_sensitive boolean not null default false;

-- 自检：应看到 tags(text[]) 与 is_sensitive(boolean)
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'nodes'
  and column_name in ('tags', 'is_sensitive')
order by column_name;
