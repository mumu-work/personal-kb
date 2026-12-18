-- ============================================================================
-- SQL #53（4.34 → 4.35）BUG-309：fn_node_copy 对 renames 显式改名编号补同父同模块查重
-- （批381 起草 · 只起草不执行 · 待总调度收齐后统一执行）
-- 背景：BUG-309（缺陷表 reczz28n93DGgjuF，批374 QA 复验 BUG-302 发现）——
--   fn_node_copy 对 renames 数组里【显式指定的编号】不做同父同模块查重：
--   预检（dry_run）如实报重号、改名框预填「X-副本」，但用户人为把改名框改成
--   同父同模块已存在的编号后，服务端不拦截、同号副本直接落库（批374 实测顶层
--   落第 5 个「9」，id 346c9dbb-1df7-4aa1-bbe0-04f7c21b7a9d，事后已入回收站）。
--   批381 REST 复证实锤（2026-12-19，测试账号）：
--   · dry_run 改名「9-副本B381」→ conflicts 清空（正常路径）；
--   · dry_run 改名「9」（顶层同模块已有 3 个 9）→ conflicts 同样清空 = 显式改名
--     不查重（BUG-309 本态）；
--   · 真跑无 renames → P0001「编号「9」在目标位置与「撞车探针B」重号，请为新副本
--     提供新编号（p_renames）」= BUG-028 同父重号既有拦截在位（零写入，不回归项）。
-- 修法（用户默认批准 QA 方案 A）：对 renames 里每个显式编号做查重——目标父下、
--   同 module_id、同 number、非源自身节点、非回收站（口径与既有 conflicts 检测
--   完全一致，批374/批381 dry_run 实证），命中即 raise exception（文案列出冲突
--   编号、含「重号」二字），b91 既有「重号→toast+重跑预检+按钮恢复」分支自然触发。
--   · 正常路径（预填「X-副本」无撞号）行为零变化；
--   · 跨位置同号仍允许（BUG-302 拍板口径不回归）；
--   · 只有根副本落进「既有父」才可能撞号；子孙副本的父是本次事务新建节点，
--     无既有兄弟可撞（与既有 conflicts 检测同构）；
--   · dry_run 同样生效（预检即所得；复验可 dry_run 实证、零造数）。
-- 体例：对齐 #46（pg_get_functiondef 取线上原定义原文 → 定点注入 → execute 回去，
--   不手抄函数体）+ #52（版本闸 v2 白名单 / 单事务 / 幂等重入 / 夹具自检归零 /
--   config 报告）。注入点 = 函数体首个 BEGIN 之后（查重块自带 <<zf53_rename_guard>>
--   独立声明段，不依赖函数内任何局部变量；守卫不命中即 raise，fail-closed 不盲改）。
--   RLS 保持开启；函数经 CREATE OR REPLACE 维持既有 security definer 权限模式。
--   原定义整段备份 config.sql53_fn_node_copy_backup（回滚：execute 备份 + 版本退回 4.34）。
-- 执行方式：Supabase SQL Editor「Run without RLS」（橙色）或总调度直连，整份单事务。
-- ============================================================================
begin;

create temporary table if not exists _zf53_state (k text primary key, v jsonb) on commit drop;

-- §0 版本闸（v2 字符串白名单：只接受 4.34 首跑 / 4.35 幂等重入）
do $$
declare v_cur text;
begin
  select trim(both '"' from value::text) into v_cur from public.config where key = 'schema_version';
  if v_cur is null then
    raise exception '[SQL#53] 版本闸中止：config.schema_version 缺失';
  end if;
  if v_cur not in ('4.34', '4.35') then
    raise exception '[SQL#53] 版本闸中止：期望 4.34（首跑，须先执行 #52）或 4.35（幂等重入），实际 %', v_cur;
  end if;
  insert into _zf53_state(k, v) values ('prev', to_jsonb(v_cur))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#53] 版本闸通过：schema_version = %', v_cur;
end $$;

-- §1 取线上 fn_node_copy 定义原文 + 守卫（fail-closed）+ 整段备份
do $$
declare
  v_oid oid;
  v_def text;
  v_cnt int;
begin
  select count(*), max(p.oid) into v_cnt, v_oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fn_node_copy';
  if v_cnt <> 1 then
    raise exception '[SQL#53] §1 中止：public.fn_node_copy 应恰 1 个重载，实际 %', v_cnt;
  end if;
  v_def := pg_get_functiondef(v_oid);
  if v_def is null or length(v_def) < 1000 then
    raise exception '[SQL#53] §1 中止：pg_get_functiondef 取不到定义或定义异常短（% 字节）', coalesce(length(v_def), -1);
  end if;
  /* 守卫①：#46 修复锚在位（safeupdate 修正后的形态） */
  if position('_zf30_copy_map where true' in lower(v_def)) = 0 then
    raise exception '[SQL#53] §1 守卫失败：未找到 #46 修复锚「_zf30_copy_map where true」——线上函数体漂移，停止盲改';
  end if;
  /* 守卫②：既有 conflicts 检测在位（dry_run 出参键名） */
  if position('conflictWith' in v_def) = 0 then
    raise exception '[SQL#53] §1 守卫失败：未找到 conflicts 检测锚「conflictWith」——线上函数体漂移，停止盲改';
  end if;
  insert into _zf53_state(k, v) values ('def_before', to_jsonb(v_def))
    on conflict (k) do update set v = excluded.v;
  /* 整段备份（回滚可直接 execute 备份 + 版本退回 4.34），对齐 #46 体例 */
  delete from public.config where key = 'sql53_fn_node_copy_backup';
  insert into public.config (key, value) values ('sql53_fn_node_copy_backup', to_jsonb(v_def));
  raise notice '[SQL#53] §1 通过：定义 % 字节，守卫（#46 锚 + conflicts 锚）双中，已备份 config.sql53_fn_node_copy_backup', length(v_def);
end $$;

-- §2 注入查重块：函数体首个 BEGIN 之后（regexp_replace 无 g 旗标 = 只替换第一处；
--    幂等重入时跳过注入；注入结果多重断言后才 execute）
do $$
declare
  v_def   text;
  v_new   text;
  v_block text;
begin
  select (v #>> '{}') into v_def from _zf53_state where k = 'def_before';

  if position('zf53_rename_guard' in v_def) > 0 then
    raise notice '[SQL#53] §2 幂等重入：查重块已在位，跳过注入';
    return;
  end if;

  /* 查重块（自带独立声明段 <<zf53_rename_guard>>，不依赖函数内局部变量）：
     对 p_renames 每个显式编号查重——目标父下/同 module_id/同 number/非源自身/非回收站；
     命中收集后一次 raise（文案含「重号」与冲突编号列表）。
     注：只有根副本（v_rk = p_node）落进既有父 p_target_parent 才可能撞号；
     子孙副本的父是本次新建节点，无既有兄弟可撞——与既有 conflicts 检测同构。 */
  v_block := $z53$
  -- SQL #53 BUG-309 renames 显式改名编号查重（口径与既有 conflicts 检测一致）
  <<zf53_rename_guard>>
  declare
    v_rk     text;
    v_rv     jsonb;
    v_num    text;
    v_module uuid;
    v_hits   text[] := '{}';
  begin
    if p_renames is not null and jsonb_typeof(p_renames) = 'object' then
      select n.module_id into v_module from public.nodes n
       where n.id = coalesce(p_target_parent, p_node);
      for v_rk, v_rv in select key, value from jsonb_each(p_renames) loop
        if v_rk <> p_node::text then continue; end if;
        if jsonb_typeof(v_rv) <> 'object' or not (v_rv ? 'number') then continue; end if;
        v_num := v_rv->>'number';
        if v_num is null then continue; end if;
        if v_module is not null and exists (
          select 1 from public.nodes n
           where n.module_id = v_module
             and n.number = v_num
             and ((p_target_parent is null and n.parent_id is null) or n.parent_id = p_target_parent)
             and n.id <> p_node
             and n.deleted_at is null
        ) then
          v_hits := v_hits || v_num;
        end if;
      end loop;
      if array_length(v_hits, 1) is not null then
        raise exception '编号重号：改名编号「%」在目标位置与同父同模块既有节点重号，请改用其它编号', array_to_string(v_hits, '」、「');
      end if;
    end if;
  end zf53_rename_guard;
$z53$;

  -- 总调度执行轮修正（2026-12-19）：线上 pg_get_functiondef 原文为小写「begin」，
  -- 草稿大写锚 fail-closed 拦停（事务回滚零残留）；锚改为小写对齐线上实际形态，断言①②③④不变。
  v_new := regexp_replace(v_def, E'\nbegin[ \t\r]*\n', E'\nbegin\n' || v_block);
  /* 断言①：注入发生（长度恰增一块） */
  if length(v_new) <> length(v_def) + length(v_block) then
    raise exception '[SQL#53] §2 断言失败：注入后长度 % ≠ 原 % + 块 %——首个 BEGIN 锚未命中或命中多处，停止盲改',
      length(v_new), length(v_def), length(v_block);
  end if;
  /* 断言②：标记恰出现两次（开/闭标签各一） */
  if (length(v_new) - length(replace(v_new, 'zf53_rename_guard', ''))) / length('zf53_rename_guard') <> 2 then
    raise exception '[SQL#53] §2 断言失败：zf53_rename_guard 标记出现次数异常，停止盲改';
  end if;
  /* 断言③：#46 修复锚保留 */
  if position('_zf30_copy_map where true' in lower(v_new)) = 0 then
    raise exception '[SQL#53] §2 断言失败：注入后 #46 修复锚丢失，停止盲改';
  end if;

  execute v_new;

  /* 断言④：回读线上定义，标记恰一次注入、字节数一致 */
  v_new := null;
  select pg_get_functiondef(p.oid) into v_new
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fn_node_copy';
  if v_new is null
     or (length(v_new) - length(replace(v_new, 'zf53_rename_guard', ''))) / length('zf53_rename_guard') <> 2
     or position('_zf30_copy_map where true' in lower(v_new)) = 0 then
    raise exception '[SQL#53] §2 回读断言失败：线上定义未按预期注入';
  end if;
  insert into _zf53_state(k, v) values ('def_bytes_after', to_jsonb(length(v_new)))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#53] §2 通过：查重块已注入首个 BEGIN 之后，回读定义 % 字节', length(v_new);
end $$;

-- §3 夹具自检（全部经 dry_run 或「必 raise」路径实证，夹具本段清零，单事务落定零残留）
do $$
declare
  v_mod  uuid;
  v_a    uuid;
  v_b    uuid;
  v_p    uuid;
  v_q    uuid;
  v_t    uuid;
  v_plan jsonb;
  v_err  text;
  v_left int;
begin
  insert into public.modules (name, intro) values ('_selfcheck53 模块', 'SQL#53 自检夹具') returning id into v_mod;
  insert into public.nodes (module_id, parent_id, number, title) values (v_mod, null, '9', '_selfcheck53 A') returning id into v_a;
  insert into public.nodes (module_id, parent_id, number, title) values (v_mod, null, '9', '_selfcheck53 B') returning id into v_b;
  insert into public.nodes (module_id, parent_id, number, title) values (v_mod, null, '1', '_selfcheck53 P') returning id into v_p;
  insert into public.nodes (module_id, parent_id, number, title) values (v_mod, v_p,  '8', '_selfcheck53 Q') returning id into v_q;
  insert into public.nodes (module_id, parent_id, number, title, deleted_at) values (v_mod, null, '7', '_selfcheck53 T', now()) returning id into v_t;

  /* ① 既有 conflicts 检测不回归（BUG-028 预检口径）：干跑无 renames → 恰报 1 处冲突（B），
        不含跨位置的 Q（BUG-302 口径）、不含回收站的 T */
  v_plan := public.fn_node_copy(v_a, null, 'structure', null, true);
  if jsonb_array_length(coalesce(v_plan -> 'conflicts', '[]'::jsonb)) <> 1
     or not (v_plan -> 'conflicts' -> 0 ->> 'conflictWith')::text = v_b::text then
    raise exception '[SQL#53] §3 自检失败①：既有 conflicts 检测口径漂移：%', v_plan -> 'conflicts';
  end if;

  /* ② 主验收：改名同号必须 raise，文案含「重号」与冲突编号「9」 */
  v_err := null;
  begin
    perform public.fn_node_copy(v_a, null, 'structure',
      jsonb_build_object(v_a::text, jsonb_build_object('number', '9')), true);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then
    raise exception '[SQL#53] §3 自检失败②：改名同号（9）未被拦截——查重未生效';
  end if;
  if v_err not like '%重号%' or v_err not like '%「9」%' then
    raise exception '[SQL#53] §3 自检失败②：拦截文案未列出冲突编号：%', v_err;
  end if;

  /* ③ 正常路径零变化：改名「9-副本53」无撞号 → 不 raise、conflicts 为空、计划照常 */
  v_plan := public.fn_node_copy(v_a, null, 'structure',
    jsonb_build_object(v_a::text, jsonb_build_object('number', '9-副本53')), true);
  if jsonb_array_length(coalesce(v_plan -> 'conflicts', '[]'::jsonb)) <> 0
     or coalesce((v_plan ->> 'nodeCount')::int, 0) < 1 then
    raise exception '[SQL#53] §3 自检失败③：正常改名路径行为漂移：%', v_plan;
  end if;

  /* ④ 跨位置同号放行（BUG-302 口径不回归）：改名「9」复制到 P 下（P 下只有 8）→ 不 raise */
  v_plan := public.fn_node_copy(v_a, v_p, 'structure',
    jsonb_build_object(v_a::text, jsonb_build_object('number', '9')), true);
  if coalesce((v_plan ->> 'nodeCount')::int, 0) < 1 then
    raise exception '[SQL#53] §3 自检失败④：跨位置同号被误拦：%', v_plan;
  end if;

  /* ⑤ 回收站排除：改名「7」（顶层 T=7 已软删）→ 不 raise */
  v_plan := public.fn_node_copy(v_a, null, 'structure',
    jsonb_build_object(v_a::text, jsonb_build_object('number', '7')), true);
  if coalesce((v_plan ->> 'nodeCount')::int, 0) < 1 then
    raise exception '[SQL#53] §3 自检失败⑤：回收站节点被误判为冲突：%', v_plan;
  end if;

  /* ⑥ BUG-028 既有同父重号拦截不回归：真跑（dry_run=false）无 renames → 必 raise 含「重号」；
        raise 发生在任何写入之前，零副作用 */
  v_err := null;
  begin
    perform public.fn_node_copy(v_a, null, 'structure', null, false);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then
    raise exception '[SQL#53] §3 自检失败⑥：BUG-028 既有拦截丢失（真跑无改名未报重号）';
  end if;
  if v_err not like '%重号%' then
    raise exception '[SQL#53] §3 自检失败⑥：BUG-028 拦截文案漂移：%', v_err;
  end if;

  /* 夹具清零 + 归零断言 */
  delete from public.nodes where module_id = v_mod;
  delete from public.modules where id = v_mod;
  select count(*) into v_left from public.nodes where title like '_selfcheck53%';
  if v_left <> 0 then
    raise exception '[SQL#53] §3 自检失败：节点夹具清理后应归零，残留 % 行', v_left;
  end if;
  select count(*) into v_left from public.modules where name like '_selfcheck53%';
  if v_left <> 0 then
    raise exception '[SQL#53] §3 自检失败：模块夹具清理后应归零，残留 % 行', v_left;
  end if;

  insert into _zf53_state(k, v) values ('selfcheck', jsonb_build_object(
    'conflicts_detection_kept', true,
    'rename_dup_blocked_with_number', true,
    'normal_rename_unchanged', true,
    'cross_position_same_number_allowed', true,
    'trashed_excluded', true,
    'bug028_existing_block_kept', true,
    'fixture_cleaned', true))
    on conflict (k) do update set v = excluded.v;
  raise notice '[SQL#53] §3 自检通过：conflicts 口径不回归 · 改名同号拦截（文案含编号） · 正常路径零变化 · 跨位置放行 · 回收站排除 · BUG-028 拦截在位 · 夹具归零';
end $$;

-- §4 版本记账 + 执行报告
do $$
declare
  v_prev   text;
  v_self   jsonb;
  v_bytes  int;
  v_new    text;
  v_report jsonb;
begin
  select (v #>> '{}') into v_prev from _zf53_state where k = 'prev';
  select v into v_self from _zf53_state where k = 'selfcheck';
  select (v #>> '{}')::int into v_bytes from _zf53_state where k = 'def_bytes_after';

  update public.config set value = to_jsonb('4.35'::text) where key = 'schema_version';
  if not found then
    raise exception '[SQL#53] §4 中止：config.schema_version 键缺失，无法记账';
  end if;

  v_report := jsonb_build_object(
    'patch', '#53',
    'applied_at', now(),
    'version_from', v_prev,
    'version_to', '4.35',
    'scope', 'BUG-309：fn_node_copy 对 renames 显式改名编号补同父同模块查重（目标父下/同 module_id/同 number/非源自身/非回收站，口径与既有 conflicts 检测一致），命中即 raise「编号重号」（文案列出冲突编号）；正常路径零变化、跨位置同号放行（BUG-302 不回归）、BUG-028 既有拦截不动；注入点=函数体首个 BEGIN 后（<<zf53_rename_guard>> 独立声明段），dry_run 同样生效',
    'objects', jsonb_build_array('fn_node_copy(uuid,uuid,text,jsonb,boolean) 注入 zf53_rename_guard'),
    'def_bytes_after', v_bytes,
    'backup_key', 'sql53_fn_node_copy_backup',
    'selfcheck', v_self
  );
  delete from public.config where key = 'sql53_report';
  insert into public.config (key, value) values ('sql53_report', v_report);

  select trim(both '"' from value::text) into v_new from public.config where key = 'schema_version';
  if v_new <> '4.35' then
    raise exception '[SQL#53] §4 终检失败：schema_version 回读为 %，期望 4.35', v_new;
  end if;

  raise notice '[SQL#53] §4 记账完成：schema_version %→4.35，config.sql53_report 已写入', v_prev;
end $$;

commit;
