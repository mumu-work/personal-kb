-- ============================================================================
-- SQL #49（4.30 → 4.31）挂载 HTML · 服务端链接清单表 mount_links（批355a · 方案 A）
-- 背景：用户拍板方案 A（决策卡 7720201447782042596）——「挂载 HTML」增加服务端链接清单：
--   HTML 内容继续放 GitHub 仓库（不占 Supabase 存储），清单元数据（名称+链接+描述+分类）
--   存 Supabase；支持知返内在线增删改与分类、跨浏览器同步、点击即跳转。
-- 表结构：id / user_id(auth.uid() 印章) / name / url / description('') / category('未分类') /
--   sort(0) / created_at / updated_at；BEFORE UPDATE 触发器维持 updated_at 真值。
-- RLS：保持开启（用户铁律）；策略 owner_all_mount_links 仅本人行（using + with check 同判据）。
-- 授权：grant select,insert,update,delete to authenticated + revoke anon/public——
--   生产库授权漏部署有前科（config 表教训），grant/revoke 语句必须进 SQL 本体。
-- 执行方式：Supabase SQL Editor「Run without RLS」（橙色），整份单事务，任一失败整体回滚。
-- 幂等：版本闸接受 4.30（首跑）或 4.31（重入）；对象全部 if not exists / drop+create，重跑安全。
-- 不触碰 storage.* 模式（protect_delete 触发器，直写必 42501）。
-- ============================================================================
begin;

create temporary table if not exists _zf49_state (k text primary key, v jsonb) on commit drop;

-- §0 版本闸（v2 字符串白名单写法：只接受预期前一版或自身版本，禁大小比较）
do $$
declare v_cur text;
begin
  select trim(both '"' from value::text) into v_cur from public.config where key = 'schema_version';
  if v_cur is null then
    raise exception '[SQL#49] 版本闸中止：config.schema_version 缺失';
  end if;
  if v_cur not in ('4.30', '4.31') then
    raise exception '[SQL#49] 版本闸中止：期望 4.30（首跑）或 4.31（幂等重入），实际 %', v_cur;
  end if;
  insert into _zf49_state(k, v) values ('prev', to_jsonb(v_cur))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#49] 版本闸通过：schema_version = %', v_cur;
end $$;

-- §1 建表：链接清单（HTML 本体在 GitHub，库里只存元数据）
create table if not exists public.mount_links (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  name        text not null check (btrim(name) <> ''),
  url         text not null check (btrim(url) <> ''),
  description text not null default '',
  category    text not null default '未分类',
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- §2 RLS：开启 + 本人策略（for all，using 与 with check 同判据 user_id = auth.uid()）
alter table public.mount_links enable row level security;

drop policy if exists owner_all_mount_links on public.mount_links;
create policy owner_all_mount_links
  on public.mount_links
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- §3 授权面（进 SQL 本体，不依赖部署闸；anon 归零保持「匿名零权限」铁律）
revoke all on public.mount_links from anon;
revoke all on public.mount_links from public;
grant select, insert, update, delete on public.mount_links to authenticated;

-- §4 索引：本人清单按 sort 排序是默认读法
create index if not exists idx_mount_links_user_sort
  on public.mount_links (user_id, sort);

-- §5 updated_at 触发器：直连 UPDATE（REST PATCH）也会推进 updated_at，保持列语义为「最后修改时间」
create or replace function public.fn_mount_links_touch() returns trigger
language plpgsql
as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

drop trigger if exists trg_mount_links_touch on public.mount_links;
create trigger trg_mount_links_touch
before update on public.mount_links
for each row execute function public.fn_mount_links_touch();

-- §6 自检（夹具 user_id 固定 uuid，全程在本事务内，最后清理归零）
do $$
declare
  v_uid     uuid := '49000000-0000-4000-8000-0000000000a1';
  v_id      uuid;
  v_touched timestamptz;
  v_cols    int;
  v_rls     boolean;
  v_pol     int;
  v_priv    int;
  v_idx     int;
  v_left    int;
  v_blank   int := 0;
begin
  -- 表存在 + 9 列
  if to_regclass('public.mount_links') is null then
    raise exception '[SQL#49] §6 自检失败：public.mount_links 不存在';
  end if;
  select count(*) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'mount_links';
  if v_cols <> 9 then
    raise exception '[SQL#49] §6 自检失败：期望 9 列，实际 %', v_cols;
  end if;

  -- RLS 已开
  select c.relrowsecurity into v_rls from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'mount_links';
  if v_rls is not true then
    raise exception '[SQL#49] §6 自检失败：mount_links RLS 未开启';
  end if;

  -- 策略在（for all · authenticated · user_id = auth.uid()）
  select count(*) into v_pol from pg_policies
   where schemaname = 'public' and tablename = 'mount_links'
     and policyname = 'owner_all_mount_links';
  if v_pol <> 1 then
    raise exception '[SQL#49] §6 自检失败：owner_all_mount_links 策略缺失（pg_policies 命中 %）', v_pol;
  end if;

  -- 授权在（SELECT/INSERT/UPDATE/DELETE 四条）
  select count(distinct privilege_type) into v_priv from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'mount_links'
     and grantee = 'authenticated'
     and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE');
  if v_priv <> 4 then
    raise exception '[SQL#49] §6 自检失败：authenticated 应有 4 项表权，实际 %', v_priv;
  end if;

  -- 索引在
  select count(*) into v_idx from pg_indexes
   where schemaname = 'public' and tablename = 'mount_links'
     and indexname = 'idx_mount_links_user_sort';
  if v_idx <> 1 then
    raise exception '[SQL#49] §6 自检失败：idx_mount_links_user_sort 缺失';
  end if;

  -- 夹具往返：插（显式 user_id + 默认 id/时间戳）→ 触发器验证 → 删 → 归零
  insert into public.mount_links (user_id, name, url, description, category, sort)
    values (v_uid, '_selfcheck', 'https://example.invalid/selfcheck', '夹具', '自检', 0)
    returning id into v_id;

  update public.mount_links set updated_at = timestamptz '2020-01-01 00:00:00+00' where id = v_id;
  update public.mount_links set name = '_selfcheck2' where id = v_id;
  select updated_at into v_touched from public.mount_links where id = v_id;
  if v_touched <= timestamptz '2020-01-01 00:00:00+00' then
    raise exception '[SQL#49] §6 自检失败：trg_mount_links_touch 未推进 updated_at，实际 %', v_touched;
  end if;

  -- 空白串 CHECK 生效验证（应被拒；被拒才算通过）
  begin
    insert into public.mount_links (user_id, name, url) values (v_uid, '   ', 'x');
    v_blank := 1; -- 不应到达
  exception when check_violation then
    v_blank := 0;
  end;
  if v_blank <> 0 then
    raise exception '[SQL#49] §6 自检失败：name 空白串未被 CHECK 拦下';
  end if;

  delete from public.mount_links where id = v_id;
  select count(*) into v_left from public.mount_links where user_id = v_uid;
  if v_left <> 0 then
    raise exception '[SQL#49] §6 自检失败：夹具清理后应归零，残留 % 行', v_left;
  end if;

  insert into _zf49_state(k, v) values ('selfcheck', jsonb_build_object(
    'columns', v_cols, 'rls_enabled', v_rls, 'policy_count', v_pol,
    'grants_count', v_priv, 'index_count', v_idx,
    'updated_at_touch', v_touched is not null, 'blank_name_rejected', true,
    'fixture_cleaned', true))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#49] §6 自检通过：表在（9 列）· RLS 开 · 策略 1 · 授权 4 · 索引 1 · updated_at 触发器推进 · 空白串被拦 · 夹具归零';
end $$;

-- §7 版本记账 + 执行报告
do $$
declare
  v_prev   text;
  v_self   jsonb;
  v_new    text;
  v_report jsonb;
begin
  select (v #>> '{}') into v_prev from _zf49_state where k = 'prev';
  select v into v_self from _zf49_state where k = 'selfcheck';

  update public.config set value = to_jsonb('4.31'::text) where key = 'schema_version';
  if not found then
    raise exception '[SQL#49] §7 中止：config.schema_version 键缺失，无法记账';
  end if;

  v_report := jsonb_build_object(
    'patch', '#49',
    'applied_at', now(),
    'version_from', v_prev,
    'version_to', '4.31',
    'scope', '批355a 方案A：挂载 HTML 服务端链接清单表 mount_links（名称/链接/描述/分类/排序，RLS 开启+本人策略，表级授权进本体，updated_at 触发器）；HTML 本体继续存 GitHub 仓库不占 Supabase 存储',
    'objects', jsonb_build_array('mount_links', 'owner_all_mount_links', 'idx_mount_links_user_sort',
                                 'fn_mount_links_touch', 'trg_mount_links_touch'),
    'selfcheck', v_self
  );
  delete from public.config where key = 'sql49_report';
  insert into public.config (key, value) values ('sql49_report', v_report);

  -- 终检：版本回读必须是 4.31
  select trim(both '"' from value::text) into v_new from public.config where key = 'schema_version';
  if v_new <> '4.31' then
    raise exception '[SQL#49] §7 终检失败：schema_version 回读为 %，期望 4.31', v_new;
  end if;

  raise notice '[SQL#49] §7 记账完成：schema_version %→4.31，config.sql49_report 已写入', v_prev;
end $$;

commit;
