-- ============================================================================
-- SQL #51（4.32 → 4.33）挂载素材私有存储：kb-materials 私有桶 + mount_links 可见性双模式
-- （批368 · 用户 2026-12-18 15:58 拍板方案 B + 17:20 拍板挂载双模式）
-- 背景：六西格玛等挂载 HTML 素材随 GitHub 仓库公开，不登录即可直连下载（实测
--   six-sigma-ch1.html 1.4MB 直连 200）。拍板：素材挪进 Supabase Storage 私有桶，
--   只有登录用户能取；同时挂载链路支持双模式——①私有上传（进私有桶，占配额）
--   ②公开链接（粘贴 URL，零配额）。列表/详情以 badge 区分公开/私有。
-- ⚠ 执行顺序铁律：本补丁版本闸只接受 4.32/4.33——必须先执行 SQL #50
--   （4.31→4.32，050_material_tags.sql，批364 草稿）。#50 未执行时本闸直接中止。
-- 内容：
--   §1 建私有桶 kb-materials（public=false，file_size_limit=50MB=52428800 字节，
--      对齐免费版单文件上限；存储总配额 1GB、月出站 5GB，前端上传链路另有尺寸守卫）。
--   §2 storage.objects 四条策略（读/写/改/删），收紧到 authenticated + 本桶。
--      单租户单账号口径（用户拍板）：不必再按路径前缀细分 owner。
--      签名 URL（storage.sign）走 SELECT 策略授权，签名后的 GET 不再过 RLS——
--      前端私有打开链路即「登录态换 300s 签名 URL」。
--   §3 mount_links 加两列：visibility（public/private，默认 public——既有行天然
--      保持公开语义不变）+ storage_path（桶内对象路径）；一致性 CHECK：私有行
--      必须带非空 storage_path；六西格玛种子行回填为私有（url 匹配即回填，
--      覆盖 b359 在 SQL 执行前以旧载荷播种的窗口期）。
--   §4 授权说明（列级随表继承，storage 授权为 Supabase 默认，本段只注释不改写）。
--   §5 自检：storage.* 只读断言（桶在且私有、策略四条）；mount_links 夹具往返
--      （公开行/私有行各一，CHECK 拒绝用例两条，清理归零）。
--   §6 版本记账 4.33 + config.sql51_report。
-- ⚠ storage 模式纪律（已知教训）：storage.* 系统表受 storage.protect_delete()
--   触发器保护，任何直写 DELETE 一律 42501——本补丁对 storage 模式只有
--   INSERT（§1 建桶）与 CREATE POLICY（§2），自检段对 storage.* 只读；
--   对象删除一律走 Storage API（前端 deleteObject），不进 SQL。
-- 体例：对齐 049/050——版本闸 v2 白名单、单事务、幂等重入（对象全部
--   if not exists / drop+create / on conflict do nothing，重跑安全）。
-- 执行方式：Supabase SQL Editor「Run without RLS」（橙色），整份单事务，任一失败整体回滚。
-- ============================================================================
begin;

create temporary table if not exists _zf51_state (k text primary key, v jsonb) on commit drop;

-- §0 版本闸（v2 字符串白名单写法：只接受预期前一版或自身版本，禁大小比较）
do $$
declare v_cur text;
begin
  select trim(both '"' from value::text) into v_cur from public.config where key = 'schema_version';
  if v_cur is null then
    raise exception '[SQL#51] 版本闸中止：config.schema_version 缺失';
  end if;
  if v_cur not in ('4.32', '4.33') then
    raise exception '[SQL#51] 版本闸中止：期望 4.32（首跑，须先执行 SQL #50）或 4.33（幂等重入），实际 %', v_cur;
  end if;
  insert into _zf51_state(k, v) values ('prev', to_jsonb(v_cur))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#51] 版本闸通过：schema_version = %', v_cur;
end $$;

-- §1 私有桶 kb-materials（public=false；50MB 单文件上限对齐免费版口径）
insert into storage.buckets (id, name, public, file_size_limit)
values ('kb-materials', 'kb-materials', false, 52428800)
on conflict (id) do nothing;

-- §2 storage.objects 策略：仅 authenticated、仅本桶（drop+create 幂等）
--    读：签名 URL 签发与认证下载的前提；写/改：x-upsert 上传；删：前端删私有素材时清对象
drop policy if exists kb_materials_read on storage.objects;
create policy kb_materials_read on storage.objects
  for select to authenticated
  using (bucket_id = 'kb-materials');

drop policy if exists kb_materials_insert on storage.objects;
create policy kb_materials_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'kb-materials');

drop policy if exists kb_materials_update on storage.objects;
create policy kb_materials_update on storage.objects
  for update to authenticated
  using (bucket_id = 'kb-materials')
  with check (bucket_id = 'kb-materials');

drop policy if exists kb_materials_delete on storage.objects;
create policy kb_materials_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'kb-materials');

-- §3 mount_links 双模式字段：visibility + storage_path + 一致性 CHECK + 种子回填
alter table public.mount_links add column if not exists visibility text not null default 'public';
alter table public.mount_links add column if not exists storage_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_mount_links_visibility') then
    alter table public.mount_links
      add constraint chk_mount_links_visibility check (visibility in ('public', 'private'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chk_mount_links_private_path') then
    alter table public.mount_links
      add constraint chk_mount_links_private_path
      check (visibility <> 'private' or (storage_path is not null and btrim(storage_path) <> ''));
  end if;
end $$;

-- 种子回填：六西格玛行（含 b359 在 SQL 执行前以旧五要素载荷播种的窗口期）默认私有，
-- 对象路径与仓库内原文件名一致（迁移时上传为桶根 six-sigma-ch1.html）
update public.mount_links
   set visibility = 'private', storage_path = 'six-sigma-ch1.html'
 where (url = 'six-sigma-ch1.html' or url ~* '(^|/)six-sigma-ch1\.html$')
   and (visibility <> 'private' or storage_path is distinct from 'six-sigma-ch1.html');

-- §4 授权说明（只注释不改写）：
--   ① mount_links 新增两列随表级授权继承（#49 已 grant select,insert,update,delete
--      to authenticated + revoke anon/public），无需重复授权；
--   ② storage.buckets / storage.objects 的 authenticated 表权为 Supabase 默认配置，
--      访问控制由 §2 的 RLS 策略收口；本补丁不改写 storage 模式授权（防破坏平台默认）。
--   ③ anon 角色对桶无任何策略——未登录直连 /storage/v1/object/kb-materials/... 恒 400/403，
--      公开桶直链 /object/public/kb-materials/... 因 public=false 恒 404。

-- §5 自检（storage.* 全程只读；mount_links 夹具固定 uuid，事务内往返后清理归零）
do $$
declare
  v_uid       uuid := '51000000-0000-4000-8000-000000000051';
  v_id        uuid;
  v_bucket    int;
  v_public    boolean;
  v_limit     bigint;
  v_pol       int;
  v_col_vis   int;
  v_col_path  int;
  v_con       int;
  v_bad_seed  int;
  v_left      int;
  v_reject    int := 0;
begin
  -- 桶在、私有、50MB 上限（只读）
  select count(*) into v_bucket from storage.buckets where id = 'kb-materials';
  if v_bucket <> 1 then
    raise exception '[SQL#51] §5 自检失败：kb-materials 桶不存在';
  end if;
  select b.public, b.file_size_limit into v_public, v_limit from storage.buckets b where b.id = 'kb-materials';
  if v_public is not false then
    raise exception '[SQL#51] §5 自检失败：kb-materials 不是私有桶（public=%）', v_public;
  end if;
  if v_limit is distinct from 52428800::bigint then
    raise exception '[SQL#51] §5 自检失败：kb-materials 单文件上限应为 52428800，实际 %', v_limit;
  end if;

  -- 四条策略在（只读 pg_policies）
  select count(*) into v_pol from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname in ('kb_materials_read', 'kb_materials_insert', 'kb_materials_update', 'kb_materials_delete');
  if v_pol <> 4 then
    raise exception '[SQL#51] §5 自检失败：kb-materials 四条策略应齐，实际命中 %', v_pol;
  end if;

  -- 新列在
  select count(*) into v_col_vis from information_schema.columns
   where table_schema = 'public' and table_name = 'mount_links' and column_name = 'visibility';
  select count(*) into v_col_path from information_schema.columns
   where table_schema = 'public' and table_name = 'mount_links' and column_name = 'storage_path';
  if v_col_vis <> 1 or v_col_path <> 1 then
    raise exception '[SQL#51] §5 自检失败：mount_links 新列缺失（visibility=% storage_path=%）', v_col_vis, v_col_path;
  end if;

  -- 两条 CHECK 在
  select count(*) into v_con from pg_constraint
   where conname in ('chk_mount_links_visibility', 'chk_mount_links_private_path');
  if v_con <> 2 then
    raise exception '[SQL#51] §5 自检失败：一致性 CHECK 应两条，实际 %', v_con;
  end if;

  -- 种子回填核验：六西格玛行若存在，必须已是私有且带对象路径
  select count(*) into v_bad_seed from public.mount_links
   where (url = 'six-sigma-ch1.html' or url ~* '(^|/)six-sigma-ch1\.html$')
     and (visibility <> 'private' or storage_path is distinct from 'six-sigma-ch1.html');
  if v_bad_seed <> 0 then
    raise exception '[SQL#51] §5 自检失败：六西格玛行回填未生效（违例 % 行）', v_bad_seed;
  end if;

  -- 夹具往返①：公开行（无 storage_path）应可插
  insert into public.mount_links (user_id, name, url, description, category, sort, visibility)
    values (v_uid, '_selfcheck51_pub', 'https://example.invalid/pub', '夹具', '自检', 0, 'public')
    returning id into v_id;
  delete from public.mount_links where id = v_id;

  -- 夹具往返②：私有行（带 storage_path）应可插
  insert into public.mount_links (user_id, name, url, description, category, sort, visibility, storage_path)
    values (v_uid, '_selfcheck51_pri', 'priv/x.html', '夹具', '自检', 0, 'private', 'priv/x.html')
    returning id into v_id;
  delete from public.mount_links where id = v_id;

  -- CHECK 拒绝①：私有行缺 storage_path 应被拦（被拦才算通过）
  begin
    insert into public.mount_links (user_id, name, url, visibility)
      values (v_uid, '_selfcheck51_bad1', 'x.html', 'private');
    v_reject := v_reject + 1; -- 不应到达
  exception when check_violation then
    null;
  end;

  -- CHECK 拒绝②：非法 visibility 值应被拦
  begin
    insert into public.mount_links (user_id, name, url, visibility)
      values (v_uid, '_selfcheck51_bad2', 'x.html', 'secret');
    v_reject := v_reject + 1; -- 不应到达
  exception when check_violation then
    null;
  end;
  if v_reject <> 0 then
    raise exception '[SQL#51] §5 自检失败：CHECK 未拦下违例行（漏拦 % 条）', v_reject;
  end if;

  -- 归零
  select count(*) into v_left from public.mount_links where user_id = v_uid;
  if v_left <> 0 then
    raise exception '[SQL#51] §5 自检失败：夹具清理后应归零，残留 % 行', v_left;
  end if;

  insert into _zf51_state(k, v) values ('selfcheck', jsonb_build_object(
    'bucket_private', (v_public is false), 'bucket_file_size_limit', v_limit,
    'policies', v_pol, 'col_visibility', v_col_vis, 'col_storage_path', v_col_path,
    'checks', v_con, 'seed_backfill_ok', true,
    'fixture_public_insert', true, 'fixture_private_insert', true,
    'check_rejected_private_without_path', true, 'check_rejected_bad_visibility', true,
    'fixture_cleaned', true))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#51] §5 自检通过：桶私有(50MB)·策略4·新列2·CHECK2·种子回填·夹具往返+双拒绝·归零';
end $$;

-- §6 版本记账 + 执行报告
do $$
declare
  v_prev   text;
  v_self   jsonb;
  v_new    text;
  v_report jsonb;
begin
  select (v #>> '{}') into v_prev from _zf51_state where k = 'prev';
  select v into v_self from _zf51_state where k = 'selfcheck';

  update public.config set value = to_jsonb('4.33'::text) where key = 'schema_version';
  if not found then
    raise exception '[SQL#51] §6 中止：config.schema_version 键缺失，无法记账';
  end if;

  v_report := jsonb_build_object(
    'patch', '#51',
    'applied_at', now(),
    'version_from', v_prev,
    'version_to', '4.33',
    'scope', '批368 方案B+双模式：kb-materials 私有桶(public=false,50MB 上限)+storage.objects 四条 authenticated 策略+mount_links 加 visibility/storage_path（私有必须带路径 CHECK）+六西格玛种子回填私有；storage 模式只 INSERT/CREATE POLICY，自检只读，未触碰 protect_delete 红线',
    'objects', jsonb_build_array('kb-materials(bucket)', 'kb_materials_read', 'kb_materials_insert',
                                 'kb_materials_update', 'kb_materials_delete',
                                 'mount_links.visibility', 'mount_links.storage_path',
                                 'chk_mount_links_visibility', 'chk_mount_links_private_path'),
    'selfcheck', v_self
  );
  delete from public.config where key = 'sql51_report';
  insert into public.config (key, value) values ('sql51_report', v_report);

  -- 终检：版本回读必须是 4.33
  select trim(both '"' from value::text) into v_new from public.config where key = 'schema_version';
  if v_new <> '4.33' then
    raise exception '[SQL#51] §6 终检失败：schema_version 回读为 %，期望 4.33', v_new;
  end if;

  raise notice '[SQL#51] §6 记账完成：schema_version %→4.33，config.sql51_report 已写入', v_prev;
end $$;

commit;
