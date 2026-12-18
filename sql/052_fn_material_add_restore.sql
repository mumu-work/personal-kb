-- ============================================================================
-- SQL #52（4.33 → 4.34）补救：fn_material_add 恢复 events 记账与类型白名单
-- （总调度起草 · 追补 SQL #50 丢失的旧体副作用）
-- 背景：SQL #50（批364）重写 fn_material_add 加 p_tags 时，丢失了旧体两个副作用
--   （总调度执行 #50 时按 §1a 备份比对实锤，旧体备份存 config.sql50_report.func_body_before）：
--   ① events 记账丢失：旧体 perform fn_event_add('materials', v_id, 'material_create', …)
--      ——生产实查 object_type='materials' 的 material_create 事件 82 条、持续在写，
--        #50 后新建资料不再记账，行为回归；
--   ② 类型白名单丢失：旧体校验 v_type in ('ai','doc','image','note','other') 非法即抛错，
--      空类型默认 'other'；#50 版不校验、空类型默认 'doc'；
--   ③ 参数默认值丢失：旧签名 p_body/p_is_sensitive/p_type 均有 DEFAULT，
--      #50 版只剩 p_tags 有默认（PostgREST 具名省参调用会 400）。
-- 本补丁：fn_material_add v3 = #50 的 p_tags 能力 + 旧体全部副作用，逐位还原。
-- 体例：对齐 049/050/051——版本闸 v2 白名单、单事务、幂等重入、自检夹具往返归零、
--   config.sql52_report 记账。不触碰 storage.*；不改返回形态 {id,type,title,isSensitive}。
-- 执行方式：Supabase SQL Editor「Run without RLS」（橙色）或总调度直连，整份单事务。
-- ============================================================================
begin;

create temporary table if not exists _zf52_state (k text primary key, v jsonb) on commit drop;

-- §0 版本闸（v2 字符串白名单：只接受 4.33 首跑 / 4.34 幂等重入）
do $$
declare v_cur text;
begin
  select trim(both '"' from value::text) into v_cur from public.config where key = 'schema_version';
  if v_cur is null then
    raise exception '[SQL#52] 版本闸中止：config.schema_version 缺失';
  end if;
  if v_cur not in ('4.33', '4.34') then
    raise exception '[SQL#52] 版本闸中止：期望 4.33（首跑，须先执行 #51）或 4.34（幂等重入），实际 %', v_cur;
  end if;
  insert into _zf52_state(k, v) values ('prev', to_jsonb(v_cur))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#52] 版本闸通过：schema_version = %', v_cur;
end $$;

-- §1 fn_material_add v3：p_tags 能力保留 + 恢复旧体副作用
--   · 参数默认值还原：p_body '' / p_is_sensitive false / p_type 'other' / p_tags '{}'；
--   · 类型白名单还原：非法类型抛错（口径同旧体文案），空类型落 'other'；
--   · events 记账还原：material_create（detail 键 title/type/sensitive，同旧体）；
--   · tags 归一化保留（btrim/去空/去重）；返回形态逐位保持 {id,type,title,isSensitive}；
--   · 签名不变（五参），无需 drop——create or replace 直接改写函数体。
create or replace function public.fn_material_add(
  p_title text,
  p_body text default '',
  p_is_sensitive boolean default false,
  p_type text default 'other',
  p_tags text[] default '{}'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_tags text[];
  v_id   uuid;
  v_type text;
begin
  if btrim(coalesce(p_title, '')) = '' then
    raise exception '资料标题不能为空';
  end if;
  v_type := coalesce(nullif(btrim(coalesce(p_type, '')), ''), 'other');
  if v_type not in ('ai','doc','image','note','other') then
    raise exception '非法资料类型: %（允许 ai/doc/image/note/other）', v_type;
  end if;
  select coalesce(array(
           select distinct btrim(t)
             from unnest(coalesce(p_tags, '{}')) as t
            where btrim(t) <> ''
         ), '{}') into v_tags;
  insert into public.materials (title, body, is_sensitive, status, material_type, tags, user_id)
  values (btrim(p_title), coalesce(p_body, ''), coalesce(p_is_sensitive, false),
          '未拆解', v_type, v_tags, auth.uid())
  returning id into v_id;
  perform public.fn_event_add('materials', v_id, 'material_create',
    jsonb_build_object('title', btrim(p_title), 'type', v_type,
                       'sensitive', coalesce(p_is_sensitive, false)));
  return jsonb_build_object(
    'id', v_id,
    'type', v_type,
    'title', btrim(p_title),
    'isSensitive', coalesce(p_is_sensitive, false)
  );
end;
$fn$;

-- §2 授权面（签名未变，create or replace 继承既有 grant；按纪律显式重写一遍幂等）
revoke all on function public.fn_material_add(text, text, boolean, text, text[]) from anon;
revoke all on function public.fn_material_add(text, text, boolean, text, text[]) from public;
grant execute on function public.fn_material_add(text, text, boolean, text, text[]) to authenticated;

-- §3 自检（夹具往返：事件落账 → 断言 → 清理归零；storage.* 不涉及）
do $$
declare
  v_id1   uuid;
  v_id2   uuid;
  v_ret   jsonb;
  v_ev    int;
  v_tags  text[];
  v_stat  text;
  v_left  int;
  v_bad   int;
begin
  -- 夹具①：带 p_tags + 显式 doc → 落库 + 事件落账
  select public.fn_material_add('_selfcheck52_a', 'x', false, 'doc', array[' 甲 ', '甲', '', '乙']) into v_ret;
  v_id1 := (v_ret ->> 'id')::uuid;
  if v_id1 is null or (v_ret ->> 'type') <> 'doc' or (v_ret ->> 'title') <> '_selfcheck52_a'
     or (v_ret ->> 'isSensitive')::boolean is not false then
    raise exception '[SQL#52] §3 自检失败：返回形态漂移，实际 %', v_ret;
  end if;
  select tags, status into v_tags, v_stat from public.materials where id = v_id1;
  if (v_tags is distinct from array['乙','甲'] and v_tags is distinct from array['甲','乙'])
     or v_stat <> '未拆解' then
    raise exception '[SQL#52] §3 自检失败：tags/status 未按预期落库（tags=% status=%）', v_tags, v_stat;
  end if;
  select count(*) into v_ev from public.events
   where object_type = 'materials' and object_id = v_id1 and action = 'material_create';
  if v_ev <> 1 then
    raise exception '[SQL#52] §3 自检失败：material_create 事件应落账 1 条，实际 %', v_ev;
  end if;

  -- 夹具②：旧式省参调用（只传标题）→ 默认值链生效（type=other、tags='{}'）+ 事件落账
  select public.fn_material_add('_selfcheck52_b') into v_ret;
  v_id2 := (v_ret ->> 'id')::uuid;
  if (v_ret ->> 'type') <> 'other' then
    raise exception '[SQL#52] §3 自检失败：省参调用 type 应落 other（旧口径），实际 %', v_ret ->> 'type';
  end if;
  select tags into v_tags from public.materials where id = v_id2;
  if v_tags <> '{}' then
    raise exception '[SQL#52] §3 自检失败：省参调用 tags 应落 {}，实际 %', v_tags;
  end if;
  select count(*) into v_ev from public.events
   where object_type = 'materials' and object_id = v_id2 and action = 'material_create';
  if v_ev <> 1 then
    raise exception '[SQL#52] §3 自检失败：夹具②事件应落账 1 条，实际 %', v_ev;
  end if;

  -- 夹具③：非法类型应抛错（被拦才算通过；用旗标避免自抛自接的假阳性）
  v_bad := 0;
  begin
    perform public.fn_material_add('_selfcheck52_bad', 'x', false, 'evil');
    v_bad := 1; -- 不应到达：到达即白名单失效，随后报错并整体回滚
  exception when raise_exception then
    null;
  end;
  if v_bad = 1 then
    raise exception '[SQL#52] §3 自检失败：非法类型未被白名单拦下';
  end if;

  -- 清理夹具（含事件行）并归零
  delete from public.events where object_type = 'materials' and object_id in (v_id1, v_id2);
  delete from public.materials where id in (v_id1, v_id2);
  select count(*) into v_left from public.materials where title like '_selfcheck52%';
  if v_left <> 0 then
    raise exception '[SQL#52] §3 自检失败：夹具清理后应归零，残留 % 行', v_left;
  end if;
  select count(*) into v_left from public.events where object_type = 'materials' and object_id in (v_id1, v_id2);
  if v_left <> 0 then
    raise exception '[SQL#52] §3 自检失败：事件夹具清理后应归零，残留 % 行', v_left;
  end if;

  insert into _zf52_state(k, v) values ('selfcheck', jsonb_build_object(
    'event_logged', true, 'default_chain_restored', true, 'type_whitelist_restored', true,
    'tags_normalized_kept', true, 'return_shape_kept', true, 'fixture_cleaned', true))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#52] §3 自检通过：事件落账 · 默认值链(other/{}) · 白名单拦截 · tags 归一化保留 · 返回形态不变 · 夹具归零';
end $$;

-- §4 版本记账 + 执行报告
do $$
declare
  v_prev   text;
  v_self   jsonb;
  v_new    text;
  v_report jsonb;
begin
  select (v #>> '{}') into v_prev from _zf52_state where k = 'prev';
  select v into v_self from _zf52_state where k = 'selfcheck';

  update public.config set value = to_jsonb('4.34'::text) where key = 'schema_version';
  if not found then
    raise exception '[SQL#52] §4 中止：config.schema_version 键缺失，无法记账';
  end if;

  v_report := jsonb_build_object(
    'patch', '#52',
    'applied_at', now(),
    'version_from', v_prev,
    'version_to', '4.34',
    'scope', '总调度追补 #50 丢失副作用：fn_material_add v3 恢复 material_create 事件记账 + 类型白名单(ai/doc/image/note/other) + 参数默认值链(p_body/p_is_sensitive/p_type)，保留 p_tags 归一化与返回形态；比对依据 config.sql50_report.func_body_before',
    'objects', jsonb_build_array('fn_material_add(text,text,boolean,text,text[]) v3'),
    'selfcheck', v_self
  );
  delete from public.config where key = 'sql52_report';
  insert into public.config (key, value) values ('sql52_report', v_report);

  select trim(both '"' from value::text) into v_new from public.config where key = 'schema_version';
  if v_new <> '4.34' then
    raise exception '[SQL#52] §4 终检失败：schema_version 回读为 %，期望 4.34', v_new;
  end if;

  raise notice '[SQL#52] §4 记账完成：schema_version %→4.34，config.sql52_report 已写入', v_prev;
end $$;

commit;
