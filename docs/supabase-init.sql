-- 知返 · Supabase 授权与 RLS 修复（幂等，可重复执行）
--
-- 为什么需要：14 张表已建好并开启了 RLS，但 anon / authenticated 两个角色
-- 都没有 GRANT，所以任何请求都会返回 42501 permission denied —— 登录后也读不到。
--
-- 策略说明：这套库没有 owner_id 列，定位是单人私有库，因此策略按
-- 「登录用户全量读写、匿名一律拒绝」处理。若以后要多人隔离，
-- 需要给每张表加 owner_id 并按 auth.uid() 过滤，不能只改这里。

begin;

-- 1) 匿名角色一律收回（前端只有登录后才会访问数据）
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;

-- 2) 登录用户授予读写
grant select, insert, update, delete on all tables    in schema public to authenticated;
grant usage,  select                 on all sequences in schema public to authenticated;

-- 3) 每张表重建一条策略：先删掉建表时自动生成的旧策略，避免它与新策略叠加
do $$
declare
  t text;
  r record;
  tbls text[] := array[
    'batches','blocks','config','events','interviews','materials','modules',
    'nodes','pending_items','pending_links','projects','relations','snapshots','versions'
  ];
begin
  foreach t in array tbls loop
    for r in select policyname from pg_policies
              where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', r.policyname, t);
    end loop;

    execute format(
      'create policy %I on public.%I for all to authenticated using (true) with check (true)',
      t || '_app_all', t
    );
  end loop;
end $$;

commit;

-- 4) 自检：应看到 14 张表、rls 全 true、策略数 1、角色含 authenticated
select
  c.relname as "表名",
  c.relrowsecurity as "已开RLS",
  (select count(*) from pg_policies p
     where p.schemaname = 'public' and p.tablename = c.relname) as "策略数",
  (select string_agg(distinct p.roles::text, ', ') from pg_policies p
     where p.schemaname = 'public' and p.tablename = c.relname) as "适用角色"
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;
