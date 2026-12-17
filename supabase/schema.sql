-- ============================================================
-- 个人知识与复盘库 · Supabase 数据层
-- 用法：Supabase 控制台 → SQL Editor → 整段粘贴执行（一次即可）
-- ⚠️ 本文件是建库基线（schema 3.1：14 表 + 13 函数 + 1 视图），**不是线上最新契约**：
--    1. 线上现状 = 本基线 + 30 余份 SQL 补丁逐份叠加，最新 schema_version 见数据字典 §一；
--    2. 本文件里查不到的列 / 函数不代表线上没有。fn_node_copy / fn_node_move /
--       fn_node_merge / fn_material_delete 在本基线中整段缺失（不是「只剩签名」），
--       由补丁 #32（move/copy/merge）、#39 / #46（copy 重写）、#47（material_delete v2）补齐；
--    3. pending_items 在本基线只有 7 列，线上为 13 列（另 #38 增 created_by），见数据字典 §三。
--    契约唯一记账处：数据字典 §一 SQL 台账 / §二 函数字典 / §三 字段字典；本文件只作历史起点。
-- 设计原则：
--   1. 所有业务数据落 Postgres，前端只做展示与解析
--   2. anon 角色零授权：未登录（未通过 Supabase Auth 校验）时 REST/PostgREST
--      对任何表都取不到数据，口令不是"只挡界面"
--   3. 写操作走 security definer 的 RPC，多表写入在单事务内完成（原子）
-- ============================================================

-- gen_random_uuid() 自 PostgreSQL 13 起是内核函数，正常不需要扩展；
-- 这里只在扩展可得时顺手装上，装不上也不阻断建表（避免在小规格 Postgres 上整段脚本报废）。
do $$ begin
  begin
    create extension if not exists pgcrypto;
  exception when others then
    raise notice '跳过 pgcrypto（本机不可得，gen_random_uuid 为内核函数，不影响）';
  end;
end $$;

-- ---------- 表结构 ----------
create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  intro text,
  note text,
  sort_index int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nodes (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.modules(id) on delete cascade,
  parent_id uuid references public.nodes(id) on delete cascade,
  number text,
  title text not null,
  path text,
  status text not null default '未整理'
    check (status in ('未整理','整理中','已整理','待补充','待确认')),
  mastery text not null default '未学'
    check (mastery in ('未学','在学','能讲清')),
  bookmark_note text,
  sort_index int not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nodes_module_idx on public.nodes(module_id);
create index if not exists nodes_parent_idx on public.nodes(parent_id);

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  node_id uuid not null references public.nodes(id) on delete cascade,
  type text not null,                -- 原大纲 / 我的理解 / 易混淆 / 例子与案例 / 回答结论 / 待确认 / 自定义
  title text,
  content text not null default '',
  content_hash text,
  source_batch uuid,
  sort_index int not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists blocks_node_idx on public.blocks(node_id);

create table if not exists public.relations (
  id uuid primary key default gen_random_uuid(),
  from_node uuid not null references public.nodes(id) on delete cascade,
  to_node uuid not null references public.nodes(id) on delete cascade,
  type text not null check (type in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决')),
  note text not null default '',
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (from_node, to_node, type)
);

create table if not exists public.pending_links (
  id uuid primary key default gen_random_uuid(),
  from_node uuid not null references public.nodes(id) on delete cascade,
  target_text text not null,
  type text not null,
  note text not null default '',
  activated_relation_id uuid references public.relations(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 注意：以下定义只有 7 列，是 schema 3.1 基线；线上 pending_items 为 13 列
-- （source_type 含 attachment 取值、source_note、deleted_at、delete_reason、
--  handled_as / handled_node_id / handled_at），另 #38 增 created_by。
-- 改动前先按数据字典 §三 核对线上列，不要以本段为准。
create table if not exists public.pending_items (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('block','status','inbox')),
  source_id uuid,
  node_id uuid references public.nodes(id) on delete cascade,
  text text not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source_digest text,
  file_summary text,
  receipt jsonb not null default '{}'::jsonb,
  created_node_ids uuid[] not null default '{}',
  created_module_ids uuid[] not null default '{}',
  created_relation_ids uuid[] not null default '{}',
  updated_blocks jsonb not null default '[]'::jsonb,
  undone_at timestamptz
);

create table if not exists public.versions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null default 'auto' check (kind in ('auto','manual','pre-rollback','pre-undo','pre-delete')),
  label text,
  is_milestone boolean not null default false,
  payload jsonb not null,
  bytes int not null
);
create index if not exists versions_created_idx on public.versions(created_at desc);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  is_sensitive boolean not null default false,
  status text not null default '未拆解',
  created_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  company text,
  role_scope text,
  landing_scope text,
  start_date date,
  end_date date,
  note text
);

create table if not exists public.interviews (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  answer text,
  note text
);

create table if not exists public.snapshots (
  id uuid primary key default gen_random_uuid(),
  module_id uuid references public.modules(id) on delete set null,
  name text not null,
  bookmark_node_id uuid,
  distribution jsonb not null default '{}'::jsonb,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  object_type text not null,
  object_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.config (
  key text primary key,
  value jsonb not null
);

-- ---------- RLS：anon 零授权，authenticated 全权 ----------
alter table public.modules       enable row level security;
alter table public.nodes         enable row level security;
alter table public.blocks        enable row level security;
alter table public.relations     enable row level security;
alter table public.pending_links enable row level security;
alter table public.pending_items enable row level security;
alter table public.batches       enable row level security;
alter table public.versions      enable row level security;
alter table public.materials     enable row level security;
alter table public.projects      enable row level security;
alter table public.interviews    enable row level security;
alter table public.snapshots     enable row level security;
alter table public.events        enable row level security;
alter table public.config        enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- 显式授予登录用户（不依赖 Supabase 控制台的"自动暴露新表"开关）
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select, update on all sequences in schema public to authenticated;

do $$
declare t text;
begin
  foreach t in array array['modules','nodes','blocks','relations','pending_links','pending_items',
                           'batches','versions','materials','projects','interviews','snapshots','events','config']
  loop
    execute format('drop policy if exists %I on public.%I', 'owner_all_'||t, t);
    execute format('create policy %I on public.%I for all to authenticated using (true) with check (true)',
                   'owner_all_'||t, t);
  end loop;
end $$;

-- ---------- 视图：所有界面计数从这里来，前端不得写死 ----------
create or replace view public.v_module_stats as
select m.id as module_id,
       m.name,
       m.intro,
       m.note,
       m.sort_index,
       m.archived_at,
       coalesce(n.node_count, 0)      as node_count,
       coalesce(n.done_count, 0)      as done_count,
       n.last_updated
from public.modules m
left join (
  select module_id,
         count(*) filter (where deleted_at is null) as node_count,
         count(*) filter (where deleted_at is null and status = '已整理') as done_count,
         max(updated_at) filter (where deleted_at is null) as last_updated
  from public.nodes
  group by module_id
) n on n.module_id = m.id;

-- ---------- 统计 RPC ----------
create or replace function public.fn_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'modules',         (select count(*) from modules where archived_at is null),
    'archivedModules', (select count(*) from modules where archived_at is not null),
    'nodes',           (select count(*) from nodes where deleted_at is null),
    'blocks',          (select count(*) from blocks),
    'relations',       (select count(*) from relations),
    'pendingLinks',    (select count(*) from pending_links where activated_relation_id is null),
    'pendingItems',    (select count(*) from pending_items where resolved_at is null),
    'versions',        (select count(*) from versions),
    'storageBytes',    (select coalesce(sum(bytes), 0) from versions),
    'mastery',         (select coalesce(jsonb_object_agg(mastery, c), '{}'::jsonb)
                          from (select mastery, count(*) c from nodes where deleted_at is null group by mastery) s),
    'statusCounts',    (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb)
                          from (select status, count(*) c from nodes where deleted_at is null group by status) s),
    'lastBackupAt',    (select value from config where key = 'last_backup_at'),
    'lastBackupBytes', (select value from config where key = 'last_backup_bytes'),
    'schemaVersion',   (select value from config where key = 'schema_version')
  );
$$;

-- ---------- 版本快照 ----------
create or replace function public.fn_snapshot_payload()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'modules',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from modules t),
    'nodes',         (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from nodes t),
    'blocks',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from blocks t),
    'relations',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from relations t),
    'pending_links', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from pending_links t),
    'pending_items', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from pending_items t),
    'materials',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from materials t),
    'projects',      (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from projects t),
    'interviews',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from interviews t),
    'snapshots',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from snapshots t)
  );
$$;

create or replace function public.fn_create_version(p_kind text, p_label text default null, p_milestone boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare payload jsonb; v_bytes int; v_id uuid;
begin
  payload := fn_snapshot_payload();
  v_bytes := octet_length(payload::text);
  insert into versions(kind, label, is_milestone, payload, bytes)
    values (p_kind, p_label, coalesce(p_milestone,false), payload, v_bytes)
    returning id into v_id;
  update config set value = to_jsonb(now()) where key = 'last_version_at';
  if not found then insert into config(key, value) values ('last_version_at', to_jsonb(now())); end if;
  return jsonb_build_object('id', v_id, 'bytes', v_bytes, 'createdAt', now());
end;
$$;

create or replace function public.fn_version_rollback(p_version_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare p jsonb; pre jsonb;
begin
  select payload into p from versions where id = p_version_id;
  if p is null then raise exception '版本不存在: %', p_version_id; end if;

  pre := fn_create_version('pre-rollback', '回滚前自动存档');

  -- 无条件 DELETE 会被 Postgres safeupdate 拦截（SQLSTATE 21000），显式 where true 语义不变
  delete from relations     where true; delete from pending_links where true; delete from pending_items where true;
  delete from blocks        where true; delete from nodes         where true; delete from modules        where true;
  delete from materials     where true; delete from projects      where true;
  delete from interviews    where true; delete from snapshots     where true;

  insert into modules        select * from jsonb_populate_recordset(null::modules,        p->'modules');
  insert into nodes          select * from jsonb_populate_recordset(null::nodes,          p->'nodes');
  insert into blocks         select * from jsonb_populate_recordset(null::blocks,         p->'blocks');
  insert into relations      select * from jsonb_populate_recordset(null::relations,      p->'relations');
  insert into pending_links  select * from jsonb_populate_recordset(null::pending_links,  p->'pending_links');
  insert into pending_items  select * from jsonb_populate_recordset(null::pending_items,  p->'pending_items');
  insert into materials      select * from jsonb_populate_recordset(null::materials,      p->'materials');
  insert into projects       select * from jsonb_populate_recordset(null::projects,       p->'projects');
  insert into interviews     select * from jsonb_populate_recordset(null::interviews,     p->'interviews');
  insert into snapshots      select * from jsonb_populate_recordset(null::snapshots,      p->'snapshots');

  return jsonb_build_object('rolledBackTo', p_version_id, 'preRollbackVersion', pre->'id');
end;
$$;

-- ---------- 导入执行（单事务，附批次日志） ----------
-- p_plan 结构（前端解析后生成，服务端只落库不做文本解析）：
-- {
--   "strategy": "append|fill|replace",
--   "createModules": [{"tmp":"m1","name":"...","intro":null}],
--   "nodeOps": [{"tmp":"n1","moduleId":null,"moduleTmp":"m1","parentId":null,"parentTmp":null,
--                "number":"2.1","title":"...","status":"未整理","mode":"create|update","targetId":null,
--                "blocks":[{"type":"我的理解","title":null,"content":"...","hash":"..."}]}],
--   "relationOps": [{"fromTmp":"n1","fromId":null,"toTmp":"n1","toId":null,"toText":"2.1.3 xx","type":"上游依赖","note":"..."}],
--   "newPending": [{"count":3,"texts":[...]}]   -- 未识别段落入收件箱待确认
-- }
create or replace function public.fn_apply_import(p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_strategy text := coalesce(p_plan->>'strategy','append');
  v_created_nodes uuid[] := '{}';
  v_created_modules uuid[] := '{}';
  v_created_relations uuid[] := '{}';
  v_updated_blocks jsonb := '[]'::jsonb;
  v_tmp_map jsonb := '{}'::jsonb;
  r_module jsonb; r_node jsonb; r_block jsonb; r_rel jsonb;
  v_mod uuid; v_parent uuid; v_node uuid; v_block uuid;
  v_new_count int := 0; v_upd_count int := 0; v_skip int := 0;
  v_old_content text; v_old_hash text; v_exists boolean;
begin
  -- 0) 导入前自动存版本
  perform fn_create_version('auto', '导入前自动存档');

  -- 1) 新建模块
  for r_module in select * from jsonb_array_elements(coalesce(p_plan->'createModules','[]'::jsonb)) loop
    insert into modules(name, intro, note, sort_index)
      values (r_module->>'name', r_module->>'intro', r_module->>'note',
              coalesce((select max(sort_index)+1 from modules), 0))
      returning id into v_mod;
    v_created_modules := array_append(v_created_modules, v_mod);
    v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_module->>'tmp',''), v_mod::text);
  end loop;

  -- 2) 节点与区块
  for r_node in select * from jsonb_array_elements(coalesce(p_plan->'nodeOps','[]'::jsonb)) loop
    if coalesce(r_node->>'mode','create') = 'update' then
      v_node := (r_node->>'targetId')::uuid;
      v_upd_count := v_upd_count + 1;
      for r_block in select * from jsonb_array_elements(coalesce(r_node->'blocks','[]'::jsonb)) loop
        select id, content, content_hash into v_block, v_old_content, v_old_hash
          from blocks where node_id = v_node and type = (r_block->>'type') and coalesce(title,'') = coalesce(r_block->>'title','')
          order by sort_index limit 1;
        if v_block is not null then
          v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
            'blockId', v_block, 'existed', true, 'oldContent', v_old_content, 'oldHash', v_old_hash));
          if v_strategy = 'fill' then
            update blocks set content = (r_block->>'content'), content_hash = (r_block->>'hash'),
                   source_batch = v_batch, updated_at = now()
             where id = v_block and coalesce(content,'') = '';
            if not found then v_skip := v_skip + 1; end if;
          elsif v_strategy = 'replace' then
            update blocks set content = (r_block->>'content'), content_hash = (r_block->>'hash'),
                   source_batch = v_batch, updated_at = now() where id = v_block;
          else
            update blocks set content = case when coalesce(content,'') = '' then (r_block->>'content')
                                             else content || E'\n\n' || (r_block->>'content') end,
                   content_hash = (r_block->>'hash'), source_batch = v_batch, updated_at = now()
             where id = v_block;
          end if;
        else
          insert into blocks(node_id, type, title, content, content_hash, source_batch, sort_index)
            values (v_node, r_block->>'type', r_block->>'title', coalesce(r_block->>'content',''),
                    r_block->>'hash', v_batch,
                    coalesce((select max(sort_index)+1 from blocks where node_id = v_node), 0))
            returning id into v_block;
          v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
            'blockId', v_block, 'existed', false));
        end if;
      end loop;
    else
      v_mod := case
        when r_node ? 'moduleId' and (r_node->>'moduleId') is not null then (r_node->>'moduleId')::uuid
        when r_node ? 'moduleTmp' then (v_tmp_map->>(r_node->>'moduleTmp'))::uuid
        else (select id from modules order by sort_index limit 1)
      end;
      v_parent := case when (r_node->>'parentId') is not null then (r_node->>'parentId')::uuid
                       when (r_node->>'parentTmp') is not null then (v_tmp_map->>(r_node->>'parentTmp'))::uuid
                       else null end;
      insert into nodes(module_id, parent_id, number, title, status, sort_index)
        values (v_mod, v_parent, r_node->>'number', r_node->>'title',
                coalesce(r_node->>'status','未整理'),
                coalesce((select max(sort_index)+1 from nodes where module_id = v_mod), 0))
        returning id into v_node;
      v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);
      v_created_nodes := array_append(v_created_nodes, v_node);
      v_new_count := v_new_count + 1;
      for r_block in select * from jsonb_array_elements(coalesce(r_node->'blocks','[]'::jsonb)) loop
        insert into blocks(node_id, type, title, content, content_hash, source_batch, sort_index)
          values (v_node, r_block->>'type', r_block->>'title', coalesce(r_block->>'content',''),
                  r_block->>'hash', v_batch,
                  coalesce((select max(sort_index)+1 from blocks where node_id = v_node), 0));
        if (r_block->>'type') = '待确认' then
          insert into pending_items(source_type, node_id, text)
            values ('block', v_node, r_block->>'content');
        end if;
      end loop;
    end if;
  end loop;

  -- 3) 关联（目标不存在则记待连接）
  for r_rel in select * from jsonb_array_elements(coalesce(p_plan->'relationOps','[]'::jsonb)) loop
    declare v_from uuid; v_to uuid;
    begin
      v_from := case when (r_rel->>'fromId') is not null then (r_rel->>'fromId')::uuid
                     else (v_tmp_map->>(r_rel->>'fromTmp'))::uuid end;
      v_to := case when (r_rel->>'toId') is not null then (r_rel->>'toId')::uuid
                   when r_rel ? 'toTmp' and (r_rel->>'toTmp') <> '' then (v_tmp_map->>(r_rel->>'toTmp'))::uuid
                   else null end;
      if v_to is null and coalesce(r_rel->>'toText','') <> '' then
        select id into v_to from nodes
         where deleted_at is null
           and (number = (r_rel->>'toText') or title = (r_rel->>'toText')
                or (coalesce(number,'') || ' ' || title) = (r_rel->>'toText'))
         order by (number = (r_rel->>'toText')) desc limit 1;
      end if;
      if v_to is null then
        insert into pending_links(from_node, target_text, type, note)
          values (v_from, coalesce(r_rel->>'toText',''), r_rel->>'type', coalesce(r_rel->>'note',''));
      else
        insert into relations(from_node, to_node, type, note)
          values (v_from, v_to, r_rel->>'type', coalesce(r_rel->>'note',''))
          on conflict (from_node, to_node, type) do nothing
          returning id into v_block;
        if v_block is not null then v_created_relations := array_append(v_created_relations, v_block); end if;
      end if;
    end;
  end loop;

  -- 4) 未识别段落 → 待确认收件箱
  for r_block in select * from jsonb_array_elements(coalesce(p_plan->'newPending','[]'::jsonb)) loop
    insert into pending_items(source_type, text) values ('inbox', r_block->>'text');
  end loop;

  -- 5) 批次日志
  insert into batches(id, created_at, source_digest, file_summary, receipt,
                      created_node_ids, created_module_ids, created_relation_ids, updated_blocks)
    values (v_batch, now(), p_plan->>'digest', p_plan->>'summary',
            jsonb_build_object('created', v_new_count, 'updated', v_upd_count, 'skipped', v_skip,
                               'strategy', v_strategy),
            v_created_nodes, v_created_modules, v_created_relations, v_updated_blocks);

  perform fn_create_version('auto', '导入后自动存档');

  return jsonb_build_object(
    'batchId', v_batch,
    'created', v_new_count,
    'updated', v_upd_count,
    'skipped', v_skip,
    'relations', array_length(v_created_relations,1),
    'strategy', v_strategy
  );
end;
$$;

create or replace function public.fn_batch_undo(p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare b batches; r jsonb; v_restored int := 0; v_deleted_nodes int := 0; v_deleted_blocks int := 0;
begin
  select * into b from batches where id = p_batch;
  if b is null then raise exception '批次不存在: %', p_batch; end if;
  if b.undone_at is not null then raise exception '该批次已于 % 撤销', b.undone_at; end if;

  perform fn_create_version('pre-undo', '撤销批次前自动存档');

  delete from relations where id = any(b.created_relation_ids);
  delete from nodes where id = any(b.created_node_ids);
  get diagnostics v_deleted_nodes = row_count;

  for r in select * from jsonb_array_elements(b.updated_blocks) loop
    if (r->>'existed')::boolean then
      update blocks set content = r->>'oldContent', content_hash = r->>'oldHash', source_batch = null, updated_at = now()
       where id = (r->>'blockId')::uuid;
      v_restored := v_restored + 1;
    else
      delete from blocks where id = (r->>'blockId')::uuid;
      v_deleted_blocks := v_deleted_blocks + 1;
    end if;
  end loop;

  delete from modules m where m.id = any(b.created_module_ids)
    and not exists (select 1 from nodes n where n.module_id = m.id);

  update batches set undone_at = now() where id = p_batch;

  return jsonb_build_object('batchId', p_batch, 'deletedNodes', v_deleted_nodes,
                            'deletedBlocks', v_deleted_blocks, 'restoredBlocks', v_restored);
end;
$$;

-- ---------- 模块管理 ----------
create or replace function public.fn_module_impact(p_module uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'nodes',      (select count(*) from nodes where module_id = p_module and deleted_at is null),
    'crossRels',  (select count(*) from relations r
                     join nodes n on n.id = r.from_node
                    where n.module_id = p_module and exists (
                      select 1 from nodes n2 where n2.id = r.to_node and n2.module_id <> p_module)),
    'snapshots',  (select count(*) from snapshots where module_id = p_module)
  );
$$;

create or replace function public.fn_module_delete(p_module uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare imp jsonb; v_snap uuid; v_nodes int;
begin
  imp := fn_module_impact(p_module);
  v_nodes := (imp->>'nodes')::int;
  if v_nodes = 0 and (select count(*) from snapshots where module_id = p_module) = 0 then
    raise exception '模块不存在或无内容';
  end if;

  perform fn_create_version('pre-delete', '删除模块前自动存档');

  insert into snapshots(module_id, name, distribution, note, created_at)
    select p_module, '删除模块前快照 · ' || (select name from modules where id = p_module),
           coalesce((select jsonb_object_agg(status, c) from (
              select status, count(*) c from nodes where module_id = p_module and deleted_at is null group by status) s), '{}'),
           '来源动作：删除模块', now()
    returning id into v_snap;

  update nodes set deleted_at = now()
    where module_id = p_module and deleted_at is null;
  update modules set archived_at = now(), updated_at = now() where id = p_module;

  return jsonb_build_object('impact', imp, 'snapshotId', v_snap, 'softDeleted', true);
end;
$$;

create or replace function public.fn_module_reorder(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare i int := 0; v uuid;
begin
  foreach v in array p_ids loop
    update modules set sort_index = i, updated_at = now() where id = v;
    i := i + 1;
  end loop;
  return jsonb_build_object('reordered', i);
end;
$$;

-- ---------- 双向关联分组（含反向条目） ----------
create or replace function public.fn_relations_for(p_node uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare out jsonb;
begin
  with fwd as (
    select r.id, r.type,
           case r.type when '上游依赖' then '→ 下游' when '下游延伸' then '← 上游'
                else case r.type when '对比辨析' then '↔ 对比' when '跨模块协同' then '↔ 跨模块'
                                 when '实战案例应用' then '★ 项目与面试' when '面试考察记录' then '★ 项目与面试'
                                 else '⚡ 矛盾待裁决' end end as grp,
           n.title as other_title, n.number as other_number, n.id as other_id,
           r.note, 'out' as direction
    from relations r join nodes n on n.id = r.to_node
    where r.from_node = p_node
  ), rev as (
    select r.id,
           case r.type when '上游依赖' then '下游延伸' when '下游延伸' then '上游依赖' else r.type end as type,
           case r.type when '上游依赖' then '← 上游' when '下游延伸' then '→ 下游'
                else case r.type when '对比辨析' then '↔ 对比' when '跨模块协同' then '↔ 跨模块'
                                 when '实战案例应用' then '★ 项目与面试' when '面试考察记录' then '★ 项目与面试'
                                 else '⚡ 矛盾待裁决' end end as grp,
           n.title as other_title, n.number as other_number, n.id as other_id,
           r.note, 'in' as direction
    from relations r join nodes n on n.id = r.from_node
    where r.to_node = p_node
  )
  select jsonb_build_object(
    'upstream',   coalesce((select jsonb_agg(to_jsonb(x)) from (select * from fwd where grp like '←%' union all select * from rev where grp like '←%') x), '[]'),
    'downstream', coalesce((select jsonb_agg(to_jsonb(x)) from (select * from fwd where grp like '→%' union all select * from rev where grp like '→%') x), '[]'),
    'cross',      coalesce((select jsonb_agg(to_jsonb(x)) from (select * from fwd where grp like '↔%' union all select * from rev where grp like '↔%') x), '[]'),
    'conflict',   coalesce((select jsonb_agg(to_jsonb(x)) from (select * from fwd where grp like '⚡%' union all select * from rev where grp like '⚡%') x), '[]'),
    'project',    coalesce((select jsonb_agg(to_jsonb(x)) from (select * from fwd where grp like '★%' union all select * from rev where grp like '★%') x), '[]'),
    'referenced', coalesce((select jsonb_agg(to_jsonb(x)) from rev x), '[]')
  ) into out;
  return out;
end;
$$;

-- ---------- 待确认 ----------
create or replace function public.fn_pending_list()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'total', (select count(*) from pending_items where resolved_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'sourceType', p.source_type,
               'nodeId', p.node_id, 'nodeTitle', n.title, 'nodeNumber', n.number, 'text', p.text,
               'createdAt', p.created_at) order by p.created_at)
      from pending_items p left join nodes n on n.id = p.node_id
      where p.resolved_at is null), '[]'::jsonb)
  );
$$;

create or replace function public.fn_pending_resolve(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare it pending_items;
begin
  select * into it from pending_items where id = p_item and resolved_at is null;
  if it is null then raise exception '待确认条目不存在或已处理: %', p_item; end if;
  update pending_items set resolved_at = now() where id = p_item;
  if it.source_type = 'block' and it.source_id is not null then
    delete from blocks where id = it.source_id;
  elsif it.source_type = 'block' and it.node_id is not null then
    delete from blocks where node_id = it.node_id and type = '待确认' and content = it.text;
    update nodes set status = '已整理', updated_at = now() where id = it.node_id and status = '待确认';
  end if;
  if it.source_type = 'status' and it.node_id is not null then
    update nodes set status = '已整理', updated_at = now() where id = it.node_id;
  end if;
  insert into events(object_type, object_id, action, detail)
    values ('pending', p_item, 'resolve', jsonb_build_object('sourceType', it.source_type));
  return jsonb_build_object('ok', true, 'id', p_item,
    'remaining', (select count(*) from pending_items where resolved_at is null));
end;
$$;

-- ---------- 敏感资料 ----------
create or replace function public.fn_material_reveal(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare m materials;
begin
  select * into m from materials where id = p_id;
  if m is null then raise exception '资料不存在: %', p_id; end if;
  insert into events(object_type, object_id, action, detail)
    values ('material', p_id, 'reveal', jsonb_build_object('sensitive', m.is_sensitive));
  return jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'sensitive', m.is_sensitive);
end;
$$;

-- ---------- 函数授权：仅 authenticated ----------
revoke all on function public.fn_stats() from anon, public;
revoke all on function public.fn_snapshot_payload() from anon, public;
revoke all on function public.fn_create_version(text, text, boolean) from anon, public;
revoke all on function public.fn_version_rollback(uuid) from anon, public;
revoke all on function public.fn_apply_import(jsonb) from anon, public;
revoke all on function public.fn_batch_undo(uuid) from anon, public;
revoke all on function public.fn_module_impact(uuid) from anon, public;
revoke all on function public.fn_module_delete(uuid) from anon, public;
revoke all on function public.fn_module_reorder(uuid[]) from anon, public;
revoke all on function public.fn_relations_for(uuid) from anon, public;
revoke all on function public.fn_pending_list() from anon, public;
revoke all on function public.fn_pending_resolve(uuid) from anon, public;
revoke all on function public.fn_material_reveal(uuid) from anon, public;

grant execute on function public.fn_stats() to authenticated;
grant execute on function public.fn_snapshot_payload() to authenticated;
grant execute on function public.fn_create_version(text, text, boolean) to authenticated;
grant execute on function public.fn_version_rollback(uuid) to authenticated;
grant execute on function public.fn_apply_import(jsonb) to authenticated;
grant execute on function public.fn_batch_undo(uuid) to authenticated;
grant execute on function public.fn_module_impact(uuid) to authenticated;
grant execute on function public.fn_module_delete(uuid) to authenticated;
grant execute on function public.fn_module_reorder(uuid[]) to authenticated;
grant execute on function public.fn_relations_for(uuid) to authenticated;
grant execute on function public.fn_pending_list() to authenticated;
grant execute on function public.fn_pending_resolve(uuid) to authenticated;
grant execute on function public.fn_material_reveal(uuid) to authenticated;

-- ---------- 初始配置 ----------
insert into public.config(key, value) values
  ('schema_version', '"3.1"'::jsonb),
  ('event_retention', '200'::jsonb)
on conflict (key) do nothing;
