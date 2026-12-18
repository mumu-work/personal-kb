-- ============================================================================
-- SQL #50（4.31 → 4.32）资料标签：fn_material_add 增 p_tags + fn_material_tags_set
-- （批364 · M8-F04① 口径升级，用户 2026-12-18 14:30 拍板「要挂标签的」）
-- 背景：materials.tags 列自建库即在（9 列表结构 #39 印章版），但 fn_material_add 四参
--   不写 tags，全库 32 条资料 tags 非空 0 行——「列在、没接线」。本补丁把列接上：
--   ① fn_material_add 加可选第 5 参 p_tags text[]（默认 '{}'，向后兼容）；
--   ② 新增 fn_material_tags_set（补挂/改标签的唯一写入口——fn_material_update
--     至今未上（#28a，2026-12-13 实测 PGRST202），标签编辑不能借道它）。
-- 实测契约（批364 2026-12-18 REST 探测，探测夹具已 fn_material_delete 清理归零）：
--   fn_material_add 现行返回 jsonb {"id","type","title","isSensitive"}（camelCase 键，
--   前端 mod-b76 doToMaterial 消费 r.id）；新行 status='未拆解'、tags='{}'、
--   v_materials 10 列含 tags。本补丁重写函数保持该返回形态不变。
-- 体例：对齐 049_mount_links.sql——版本闸 v2 白名单、单事务、幂等重入、
--   §6 自检夹具往返、§7 config.sql50_report 记账。
-- 执行方式：Supabase SQL Editor「Run without RLS」（橙色），整份单事务，任一失败整体回滚。
-- ⚠ 执行前核对项（总调度）：§1b 会把现行 fn_material_add 定义备份进
--   config.sql50_report.func_body_before 并 raise notice 打印——请与 §1 新函数体逐段比对，
--   确认旧体除「写 tags」外无其他副作用（如 events 记账）被本补丁丢失；有则中止并回传。
-- 不触碰 storage.* 模式；不重建任何视图（v_materials 已带 tags 列，§6 有断言）。
-- ============================================================================
begin;

create temporary table if not exists _zf50_state (k text primary key, v jsonb) on commit drop;

-- §0 版本闸（v2 字符串白名单写法：只接受预期前一版或自身版本，禁大小比较）
do $$
declare v_cur text;
begin
  select trim(both '"' from value::text) into v_cur from public.config where key = 'schema_version';
  if v_cur is null then
    raise exception '[SQL#50] 版本闸中止：config.schema_version 缺失';
  end if;
  if v_cur not in ('4.31', '4.32') then
    raise exception '[SQL#50] 版本闸中止：期望 4.31（首跑）或 4.32（幂等重入），实际 %', v_cur;
  end if;
  insert into _zf50_state(k, v) values ('prev', to_jsonb(v_cur))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#50] 版本闸通过：schema_version = %', v_cur;
end $$;

-- §1a 备份现行 fn_material_add 定义（重入时旧四参签名已不在，跳过并保留首次备份语义）
do $$
declare v_def text;
begin
  if to_regprocedure('public.fn_material_add(text,text,boolean,text)') is not null then
    select pg_get_functiondef('public.fn_material_add(text,text,boolean,text)'::regprocedure) into v_def;
    insert into _zf50_state(k, v) values ('fn_material_add_before', to_jsonb(v_def))
      on conflict (k) do update set v = excluded.v;
    raise notice '[SQL#50] §1a 现行 fn_material_add 定义（执行侧请比对）：%', v_def;
  else
    raise notice '[SQL#50] §1a 旧四参签名不存在（重入或已替换），跳过备份';
  end if;
end $$;

-- §1 fn_material_add v2：加可选 p_tags text[]（默认 '{}'）
--   · 归一化：逐项 btrim、去空串、去重；
--   · 旧调用不传 p_tags（含 PostgREST 具名调用省参）→ 归一化结果 '{}'，行为与旧版一致
--     （新行 tags 落 '{}'，与现行实测口径相同：批364 探测行 tags=[] ）；
--   · 返回形态逐位保持 jsonb {"id","type","title","isSensitive"}；
--   · 必须先 drop 旧四参签名：同 schema 下 4 参+5 参并存会让 PostgREST 具名解析歧义。
drop function if exists public.fn_material_add(text, text, boolean, text);

create or replace function public.fn_material_add(
  p_title text,
  p_body text,
  p_is_sensitive boolean,
  p_type text,
  p_tags text[] default '{}'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_tags text[];
  v_id   uuid;
begin
  if btrim(coalesce(p_title, '')) = '' then
    raise exception '资料标题不能为空';
  end if;
  select coalesce(array(
           select distinct btrim(t)
             from unnest(coalesce(p_tags, '{}')) as t
            where btrim(t) <> ''
         ), '{}') into v_tags;
  insert into public.materials (title, body, is_sensitive, material_type, tags, user_id)
  values (btrim(p_title), p_body, coalesce(p_is_sensitive, false),
          coalesce(nullif(btrim(coalesce(p_type, '')), ''), 'doc'),
          v_tags, auth.uid())
  returning id into v_id;
  return jsonb_build_object(
    'id', v_id,
    'type', coalesce(nullif(btrim(coalesce(p_type, '')), ''), 'doc'),
    'title', btrim(p_title),
    'isSensitive', coalesce(p_is_sensitive, false)
  );
end;
$fn$;

-- §2 fn_material_tags_set：补挂/改既有资料标签（全量覆盖式，前端整份提交）
--   · 不存在/非本人 → {updated:false, already:true}（对齐 fn_material_delete v2 口径，
--     前端以 already:true 判「已不存在」，不冒充成功）；
--   · 归一化同 fn_material_add；user_id=auth.uid() 显式判据 + 存量 NULL 行按单账号
--     部署等价放行（对齐 #39 印章列口径：materials.user_id 存量为 NULL）。
create or replace function public.fn_material_tags_set(
  p_material uuid,
  p_tags text[]
) returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_tags text[];
begin
  select coalesce(array(
           select distinct btrim(t)
             from unnest(coalesce(p_tags, '{}')) as t
            where btrim(t) <> ''
         ), '{}') into v_tags;
  update public.materials
     set tags = v_tags
   where id = p_material
     and (user_id is null or user_id = auth.uid());
  if not found then
    return jsonb_build_object('updated', false, 'already', true, 'id', p_material);
  end if;
  return jsonb_build_object('updated', true, 'id', p_material, 'tags', to_jsonb(v_tags));
end;
$fn$;

-- §3 授权面（进 SQL 本体；#21 v3 动态收权会兜，但按 049 纪律显式写）
revoke all on function public.fn_material_add(text, text, boolean, text, text[]) from anon;
revoke all on function public.fn_material_add(text, text, boolean, text, text[]) from public;
grant execute on function public.fn_material_add(text, text, boolean, text, text[]) to authenticated;

revoke all on function public.fn_material_tags_set(uuid, text[]) from anon;
revoke all on function public.fn_material_tags_set(uuid, text[]) from public;
grant execute on function public.fn_material_tags_set(uuid, text[]) to authenticated;

-- §6 自检（夹具全程在本事务内，最后清理归零；执行身份为 SQL Editor 直连，越 RLS 可读表）
do $$
declare
  v_uid    uuid := '50000000-0000-4000-8000-0000000000a1';
  v_id1    uuid;
  v_id2    uuid;
  v_ret    jsonb;
  v_tags1  text[];
  v_tags2  text[];
  v_stat   text;
  v_cols   int;
  v_pronum int;
  v_left   int;
begin
  -- 函数形态：fn_material_add 五参（含 p_tags 默认）、fn_material_tags_set 二参
  select coalesce(array_length(proargnames, 1), pronargs) into v_pronum
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fn_material_add';
  if v_pronum <> 5 then
    raise exception '[SQL#50] §6 自检失败：fn_material_add 应为 5 参（含 p_tags），实际 %', v_pronum;
  end if;
  if to_regprocedure('public.fn_material_tags_set(uuid, text[])') is null then
    raise exception '[SQL#50] §6 自检失败：fn_material_tags_set 缺失';
  end if;

  -- v_materials 必须带 tags 列（前端读 v_materials select=* 消费 tags）
  select count(*) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'v_materials' and column_name = 'tags';
  if v_cols <> 1 then
    raise exception '[SQL#50] §6 自检失败：v_materials 无 tags 列，前端无法读标签——需先重建视图再重跑本补丁';
  end if;

  -- 夹具①：带 p_tags 调用（含首尾空格、空串、重复项，验归一化）
  select public.fn_material_add('_selfcheck50_a', 'x', false, 'doc',
                                array[' 甲 ', '甲', '', '乙']) into v_ret;
  v_id1 := (v_ret ->> 'id')::uuid;
  if v_id1 is null or (v_ret ->> 'type') <> 'doc' or (v_ret ->> 'title') <> '_selfcheck50_a'
     or (v_ret ->> 'isSensitive')::boolean is not false then
    raise exception '[SQL#50] §6 自检失败：fn_material_add 返回形态漂移（期望 id/type/title/isSensitive），实际 %', v_ret;
  end if;
  select tags into v_tags1 from public.materials where id = v_id1;
  if v_tags1 is distinct from array['乙', '甲'] and v_tags1 is distinct from array['甲', '乙'] then
    raise exception '[SQL#50] §6 自检失败：p_tags 归一化未落库（期望去空格/去重后 {甲,乙}），实际 %', v_tags1;
  end if;

  -- 夹具① 顺带断言 status 口径未漂移（现行实测新行 status='未拆解'）
  select status into v_stat from public.materials where id = v_id1;
  if v_stat <> '未拆解' then
    raise exception '[SQL#50] §6 自检失败：新行 status 期望 未拆解，实际 %', coalesce(v_stat, 'NULL');
  end if;

  -- 夹具②：旧式四参调用（省 p_tags）→ tags='{}'，返回形态同旧
  select public.fn_material_add('_selfcheck50_b', 'x', false, 'doc') into v_ret;
  v_id2 := (v_ret ->> 'id')::uuid;
  select tags, status into v_tags2, v_stat from public.materials where id = v_id2;
  if v_tags2 <> '{}' then
    raise exception '[SQL#50] §6 自检失败：不传 p_tags 应落空数组（向后兼容口径），实际 %', v_tags2;
  end if;
  if v_stat <> '未拆解' then
    raise exception '[SQL#50] §6 自检失败：旧式调用 status 漂移，实际 %', coalesce(v_stat, 'NULL');
  end if;

  -- fn_material_tags_set：改标签 → 回读；不存在 id → already 口径
  select public.fn_material_tags_set(v_id1, array['丙']) into v_ret;
  if (v_ret ->> 'updated')::boolean is not true then
    raise exception '[SQL#50] §6 自检失败：fn_material_tags_set 应 updated=true，实际 %', v_ret;
  end if;
  select tags into v_tags1 from public.materials where id = v_id1;
  if v_tags1 <> array['丙'] then
    raise exception '[SQL#50] §6 自检失败：tags_set 未写入 {丙}，实际 %', v_tags1;
  end if;
  select public.fn_material_tags_set('99999999-9999-4999-8999-999999999999', array['x']) into v_ret;
  if (v_ret ->> 'updated')::boolean is not false or (v_ret ->> 'already')::boolean is not true then
    raise exception '[SQL#50] §6 自检失败：不存在 id 应回 {updated:false,already:true}，实际 %', v_ret;
  end if;

  -- 清理夹具并归零
  delete from public.materials where id in (v_id1, v_id2);
  select count(*) into v_left from public.materials where title in ('_selfcheck50_a', '_selfcheck50_b');
  if v_left <> 0 then
    raise exception '[SQL#50] §6 自检失败：夹具清理后应归零，残留 % 行', v_left;
  end if;

  insert into _zf50_state(k, v) values ('selfcheck', jsonb_build_object(
    'fn_material_add_args', v_pronum, 'v_materials_tags_col', true,
    'tags_normalized', true, 'four_arg_compat', true, 'status_kept', true,
    'tags_set_roundtrip', true, 'tags_set_already', true, 'fixture_cleaned', true))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#50] §6 自检通过：五参签名在 · v_materials 带 tags · 归一化落库 · 四参兼容 · status 未漂 · tags_set 往返 · 夹具归零';
end $$;

-- §7 版本记账 + 执行报告
do $$
declare
  v_prev   text;
  v_self   jsonb;
  v_backup jsonb;
  v_new    text;
  v_report jsonb;
begin
  select (v #>> '{}') into v_prev from _zf50_state where k = 'prev';
  select v into v_self from _zf50_state where k = 'selfcheck';
  select v into v_backup from _zf50_state where k = 'fn_material_add_before';

  update public.config set value = to_jsonb('4.32'::text) where key = 'schema_version';
  if not found then
    raise exception '[SQL#50] §7 中止：config.schema_version 键缺失，无法记账';
  end if;

  v_report := jsonb_build_object(
    'patch', '#50',
    'applied_at', now(),
    'version_from', v_prev,
    'version_to', '4.32',
    'scope', '批364 M8-F04①：fn_material_add 加可选 p_tags text[]（默认 {}，归一化 trim/去空/去重，返回形态 {id,type,title,isSensitive} 不变）+ 新增 fn_material_tags_set(uuid,text[]) 全量覆盖式改标签（非本人/不存在回 {updated:false,already:true}）；v_materials 已带 tags 列未重建',
    'objects', jsonb_build_array('fn_material_add(text,text,boolean,text,text[])', 'fn_material_tags_set(uuid,text[])'),
    'selfcheck', v_self,
    'func_body_before', v_backup
  );
  delete from public.config where key = 'sql50_report';
  insert into public.config (key, value) values ('sql50_report', v_report);

  -- 终检：版本回读必须是 4.32
  select trim(both '"' from value::text) into v_new from public.config where key = 'schema_version';
  if v_new <> '4.32' then
    raise exception '[SQL#50] §7 终检失败：schema_version 回读为 %，期望 4.32', v_new;
  end if;

  raise notice '[SQL#50] §7 记账完成：schema_version %→4.32，config.sql50_report 已写入（含旧函数体备份，执行侧务必比对 func_body_before）', v_prev;
end $$;

commit;
