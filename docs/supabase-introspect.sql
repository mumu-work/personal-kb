-- 知返 · Supabase 结构自检（只读一条 SQL，输出一个 JSON）
--
-- 目的：前端要按你设计好的视图和函数来接，而不是自己在网页里拼 SQL。
-- 需要确认四件事：函数的参数与返回、登录用户的表权限、策略现状、汇总视图的列。
--
-- 用法：SQL Editor → 粘贴 → Run → 复制结果单元格里的整段 JSON 回来。

select json_build_object(
  'functions', (
    select json_agg(json_build_object(
             'name', p.proname,
             'args', pg_get_function_arguments(p.oid),
             'returns', pg_get_function_result(p.oid)
           ) order by p.proname)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and left(p.proname, 3) = 'fn_'
  ),
  'grants_authenticated', (
    select json_agg(json_build_object('table', table_name, 'priv', privilege_type) order by table_name, privilege_type)
    from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public'
  ),
  'policies', (
    select json_agg(json_build_object(
             'table', tablename,
             'name', policyname,
             'roles', roles::text,
             'cmd', cmd,
             'qual', qual
           ) order by tablename, policyname)
    from pg_policies
    where schemaname = 'public'
  ),
  'view_module_stats_cols', (
    select json_agg(json_build_object('col', column_name, 'type', data_type) order by ordinal_position)
    from information_schema.columns
    where table_schema = 'public' and table_name = 'v_module_stats'
  )
) as "自检结果";
