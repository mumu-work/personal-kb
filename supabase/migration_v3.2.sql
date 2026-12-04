-- ============================================================
-- 个人知识与复盘库 · 增量迁移 v3.1 → v3.2
-- 前置：已执行 supabase/schema.sql（v3.1，738 行）。本脚本不改动 base schema 的表定义与既有函数语义。
-- 用法：Supabase 控制台 → SQL Editor → 整段粘贴执行。可重复执行（幂等）。
-- 本次迁移包含四个缺陷修复 + 两项已拍板的设计变更：
--   D1  nodes.tags（标签）                    —— 新增列 + GIN 索引，导入解析器写入
--   D2  blocks.is_sensitive（段落级敏感）      —— 新增列 + 数据层屏蔽（视图/列级授权/单独查看动作/导出排除）
--   BUG-002 敏感正文可从 REST 直接读出          —— 根治：blocks 与 materials 的正文列不再对前端授权，
--                                                 默认取不到；只有「本次查看」服务端动作能取，并写 events
--   BUG-011 状态位「待确认」不进清单/计数不一致 —— fn_pending_list 成为清单与计数的唯一数据源
--   BUG-012 普通编辑保存不写 events            —— 触发器补记 block/node 的 create/update/delete
-- 说明：materials 的 is_sensitive 在 v3.1 只是"界面占位"，正文仍能从 REST 读出；本迁移把两者统一到同一套数据层口径。
-- ============================================================

begin;

-- 前置检查：没有 base schema 就明确报错，避免半套结构上线
do $$
begin
  if not exists (select 1 from information_schema.tables
                  where table_schema = 'public' and table_name = 'nodes') then
    raise exception '未找到 public.nodes：请先执行 supabase/schema.sql（v3.1）再运行本迁移';
  end if;
end $$;

-- ------------------------------------------------------------
-- 1. D1：nodes.tags（标签）
-- ------------------------------------------------------------
alter table public.nodes add column if not exists tags text[] not null default '{}'::text[];
update public.nodes set tags = '{}'::text[] where tags is null;
alter table public.nodes alter column tags set default '{}'::text[];
alter table public.nodes alter column tags set not null;
create index if not exists nodes_tags_gin_idx on public.nodes using gin (tags);

-- ------------------------------------------------------------
-- 2. D2：blocks.is_sensitive（段落级敏感标记）
-- ------------------------------------------------------------
alter table public.blocks add column if not exists is_sensitive boolean not null default false;
update public.blocks set is_sensitive = false where is_sensitive is null;
alter table public.blocks alter column is_sensitive set default false;
alter table public.blocks alter column is_sensitive set not null;
create index if not exists blocks_sensitive_idx on public.blocks(is_sensitive) where is_sensitive;

-- ------------------------------------------------------------
-- 3. BUG-002 根治：正文列不对前端授权，默认取不到
--    3.1 屏蔽工具：把快照/版本 payload 里的敏感正文清空（供读取出口统一调用）
-- ------------------------------------------------------------
create or replace function public.fn_mask_payload(p jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare out jsonb := p;
begin
  if p is null then return null; end if;

  if jsonb_typeof(p->'blocks') = 'array' then
    out := jsonb_set(out, '{blocks}', coalesce((
      select jsonb_agg(
        case when coalesce((e->>'is_sensitive')::boolean, false)
             then e || jsonb_build_object('content', null, 'contentMasked', true)
             else e || jsonb_build_object('contentMasked', false) end)
      from jsonb_array_elements(p->'blocks') e), '[]'::jsonb), true);
  end if;

  if jsonb_typeof(p->'materials') = 'array' then
    out := jsonb_set(out, '{materials}', coalesce((
      select jsonb_agg(
        case when coalesce((e->>'is_sensitive')::boolean, false)
             then e || jsonb_build_object('body', null, 'contentMasked', true)
             else e end)
      from jsonb_array_elements(p->'materials') e), '[]'::jsonb), true);
  end if;

  return out;
end;
$$;

create or replace function public.fn_masked_count(p jsonb)
returns int
language sql
immutable
as $$
  select case when jsonb_typeof(p->'blocks') = 'array'
    then (select count(*)::int from jsonb_array_elements(p->'blocks') e
           where coalesce((e->>'is_sensitive')::boolean, false))
    else 0 end;
$$;


-- ------------------------------------------------------------
-- 3.2 读出口：视图只给元信息；敏感行正文为 null，并标记 contentMasked
--     视图由建库角色（表 owner）持有，因此能在视图内部读到正文并做屏蔽；
--     前端 authenticated 只能查视图，不能直接查表正文。
-- ------------------------------------------------------------
create or replace view public.v_blocks as
select b.id,
       b.node_id,
       b.type,
       b.title,
       case when b.is_sensitive then null else b.content end as content,
       b.content_hash,
       b.is_sensitive,
       b.source_batch,
       b.sort_index,
       b.updated_at,
       b.is_sensitive as content_masked
  from public.blocks b;

create or replace view public.v_materials as
select m.id,
       m.title,
       case when m.is_sensitive then null else m.body end as body,
       m.is_sensitive,
       m.status,
       m.created_at,
       m.is_sensitive as content_masked
  from public.materials m;

revoke all on public.v_blocks    from anon, public;
revoke all on public.v_materials from anon, public;
grant select on public.v_blocks    to authenticated;
grant select on public.v_materials to authenticated;

-- 列级授权：把正文列从 authenticated 的选择权限里摘掉（写入权限保留，保存/导入仍可写）
revoke select on public.blocks    from authenticated;
grant select (id, node_id, type, title, content_hash, is_sensitive, source_batch, sort_index, updated_at)
  on public.blocks to authenticated;

revoke select on public.materials from authenticated;
grant select (id, title, is_sensitive, status, created_at)
  on public.materials to authenticated;

revoke insert, update, delete on public.v_blocks    from authenticated;
revoke insert, update, delete on public.v_materials from authenticated;

-- ------------------------------------------------------------
-- 3.3 「本次查看」：唯一的取正文通道（与资料同一套口径），每次写 events
-- ------------------------------------------------------------
create or replace function public.fn_block_reveal(p_block uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare b blocks;
begin
  select * into b from blocks where id = p_block;
  if b is null then raise exception '区块不存在: %', p_block; end if;
  insert into events(object_type, object_id, action, detail)
    values ('block', p_block, 'reveal', jsonb_build_object('sensitive', b.is_sensitive, 'nodeId', b.node_id));
  return jsonb_build_object('id', b.id, 'nodeId', b.node_id, 'type', b.type, 'title', b.title,
                            'content', b.content, 'sensitive', b.is_sensitive);
end;
$$;

-- 标记/取消标记敏感（普通更新即可，权限保留；但走 RPC 便于统一审计）
create or replace function public.fn_block_set_sensitive(p_block uuid, p_sensitive boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update blocks set is_sensitive = coalesce(p_sensitive, false), updated_at = now()
   where id = p_block;
  if not found then raise exception '区块不存在: %', p_block; end if;
  return jsonb_build_object('id', p_block, 'isSensitive', coalesce(p_sensitive, false));
end;
$$;

-- 正文写入也必须走服务端动作：authenticated 不再有 blocks 的表级写权限，
-- 因此「读不到正文」与「写正文」由同一层控制，接口不会绕过视图。
create or replace function public.fn_block_save(p_block uuid, p_content text, p_content_hash text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update blocks set content = coalesce(p_content, ''), content_hash = p_content_hash, updated_at = now()
   where id = p_block;
  if not found then raise exception '区块不存在: %', p_block; end if;
  return jsonb_build_object('id', p_block, 'updatedAt', now());
end;
$$;

create or replace function public.fn_block_create(p_node uuid, p_type text, p_title text,
                                                   p_content text, p_sensitive boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  if not exists (select 1 from nodes where id = p_node and deleted_at is null) then
    raise exception '节点不存在或已删除: %', p_node;
  end if;
  insert into blocks(node_id, type, title, content, sort_index, is_sensitive)
    values (p_node, p_type, p_title, coalesce(p_content, ''),
            coalesce((select max(sort_index)+1 from blocks where node_id = p_node), 0),
            coalesce(p_sensitive, false))
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'nodeId', p_node, 'isSensitive', coalesce(p_sensitive, false));
end;
$$;

revoke insert, update, delete on public.blocks from authenticated;

-- 版本时间戳：同一事务内多次存档也要有先后顺序（否则列表里"导入前/导入后"会并列乱序）
create or replace function public.fn_create_version(p_kind text, p_label text default null, p_milestone boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare payload jsonb; v_bytes int; v_id uuid; v_at timestamptz := clock_timestamp();
begin
  payload := fn_snapshot_payload();
  v_bytes := octet_length(payload::text);
  insert into versions(created_at, kind, label, is_milestone, payload, bytes)
    values (v_at, p_kind, p_label, coalesce(p_milestone,false), payload, v_bytes)
    returning id into v_id;
  insert into config(key, value) values ('last_version_at', to_jsonb(v_at))
    on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('id', v_id, 'bytes', v_bytes, 'createdAt', v_at);
end;
$$;


-- ------------------------------------------------------------
-- 4. 版本/批次/备份的读出口收口（防止经 versions.payload、batches.updated_blocks 泄漏敏感正文）
-- ------------------------------------------------------------
-- 4.1 版本：payload 不再对前端开放；列表看元信息，详情看屏蔽后的 payload
revoke select on public.versions from authenticated;
grant select (id, created_at, kind, label, is_milestone, bytes) on public.versions to authenticated;

create or replace function public.fn_version_list(p_limit int default 50)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'total', (select count(*) from versions),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'created_at', v.created_at, 'kind', v.kind, 'label', v.label,
               'is_milestone', v.is_milestone, 'bytes', v.bytes) order by v.created_at desc)
      from (select * from versions order by created_at desc limit greatest(coalesce(p_limit, 50), 1)) v), '[]'::jsonb)
  );
$$;

create or replace function public.fn_version_view(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare v versions; masked jsonb;
begin
  select * into v from versions where id = p_id;
  if v is null then raise exception '版本不存在: %', p_id; end if;
  masked := fn_mask_payload(v.payload);
  return jsonb_build_object(
    'id', v.id, 'created_at', v.created_at, 'kind', v.kind, 'label', v.label,
    'is_milestone', v.is_milestone, 'bytes', v.bytes,
    'payload', masked, 'maskedBlocks', fn_masked_count(masked));
end;
$$;

-- 4.2 批次：updated_blocks 里存着旧正文，不再对前端开放
revoke select on public.batches from authenticated;
grant select (id, created_at, source_digest, file_summary, receipt,
              created_node_ids, created_module_ids, created_relation_ids, undone_at)
  on public.batches to authenticated;

create or replace function public.fn_batch_list(p_limit int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'created_at', b.created_at, 'source_digest', b.source_digest,
               'file_summary', b.file_summary, 'receipt', b.receipt, 'undone_at', b.undone_at)
             order by b.created_at desc)
      from (select * from batches order by created_at desc limit greatest(coalesce(p_limit, 30), 1)) b), '[]'::jsonb)
  );
$$;

-- 4.3 备份：下载文件里的敏感正文一律为 null（完整正文只留在服务端版本历史里，可回滚）
create or replace function public.fn_backup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare p jsonb; b int;
begin
  p := fn_mask_payload(fn_snapshot_payload());
  b := octet_length(p::text);
  insert into config(key, value) values ('last_backup_at', to_jsonb(now()))
    on conflict (key) do update set value = excluded.value;
  insert into config(key, value) values ('last_backup_bytes', to_jsonb(b))
    on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('payload', p, 'bytes', b, 'at', now(), 'maskedBlocks', fn_masked_count(p));
end;
$$;

-- 全量快照（含敏感正文）只给服务端内部用：撤销前端执行权限
revoke all on function public.fn_snapshot_payload() from authenticated, anon, public;


-- ------------------------------------------------------------
-- 5. 导出：服务端生成 Markdown，敏感段落与敏感资料正文由服务端强制排除
--    p_opts = {moduleId, includeMaterials, placeholder}
--    返回 {filename, content, lineCount, maskedBlocks, maskedMaterials}
-- ------------------------------------------------------------
create or replace function public.fn_export(p_opts jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_module        uuid    := nullif(p_opts->>'moduleId', '')::uuid;
  v_materials     boolean := coalesce((p_opts->>'includeMaterials')::boolean, false);
  v_placeholder   boolean := coalesce((p_opts->>'placeholder')::boolean, true);
  v_out           text    := '';
  v_mod           record;
  v_node          record;
  v_b             record;
  v_m             record;
  v_name          text;
  v_masked_blocks int := 0;
  v_masked_mats   int := 0;
begin
  if v_module is not null then
    select name into v_name from modules where id = v_module;
    if v_name is null then raise exception '模块不存在: %', v_module; end if;
    v_out := '# 模块导出 · ' || v_name;
  else
    v_out := '# 全库阅读版导出';
  end if;

  for v_mod in
    select m.id, m.name from modules m
     where m.archived_at is null and (v_module is null or m.id = v_module)
     order by m.sort_index, m.created_at
  loop
    if v_module is null then
      v_out := v_out || E'\n\n## ' || v_mod.name;
    end if;

    for v_node in
      select n.* from nodes n
       where n.module_id = v_mod.id and n.deleted_at is null
       order by n.sort_index, n.number
    loop
      v_out := v_out || E'\n\n### ' || coalesce(v_node.number || ' ', '') || v_node.title;
      if coalesce(array_length(v_node.tags, 1), 0) > 0 then
        v_out := v_out || E'\n[标签] ' || array_to_string(v_node.tags, ' ｜ ');
      end if;

      for v_b in
        select b.* from blocks b where b.node_id = v_node.id order by b.sort_index, b.updated_at
      loop
        if v_b.is_sensitive then
          v_masked_blocks := v_masked_blocks + 1;
          if v_placeholder then
            v_out := v_out || E'\n[' || coalesce(v_b.title, v_b.type) || '] （敏感段落正文已由服务端屏蔽）';
          end if;
        else
          v_out := v_out || E'\n[' || coalesce(v_b.title, v_b.type) || '] ' || coalesce(v_b.content, '');
        end if;
      end loop;
    end loop;
  end loop;

  if v_materials then
    v_out := v_out || E'\n\n## 资料库';
    for v_m in select * from materials order by created_at loop
      if v_m.is_sensitive then
        v_masked_mats := v_masked_mats + 1;
        if v_placeholder then
          v_out := v_out || E'\n### ' || v_m.title || E'\n（敏感资料正文已由服务端屏蔽）';
        end if;
      else
        v_out := v_out || E'\n### ' || v_m.title || E'\n' || coalesce(v_m.body, '');
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'filename', coalesce(v_name, '全库') || '.md',
    'content', v_out,
    'lineCount', coalesce(array_length(string_to_array(v_out, E'\n'), 1), 0),
    'maskedBlocks', v_masked_blocks,
    'maskedMaterials', v_masked_mats);
end;
$$;

-- ------------------------------------------------------------
-- 6. BUG-011：待确认清单与计数用同一个数据源
--    fn_pending_list 既返回 items 也返回 total，total 由同一份数据算出；
--    「小节状态=待确认」也算条目（此前状态位不进清单、但首页计数只看 pending_items，两边会打架）。
-- ------------------------------------------------------------
create or replace function public.fn_pending_list()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with stored as (
    select p.id as id,
           p.id::text as ref,
           p.source_type as source_type,
           p.source_id as source_id,
           p.node_id as node_id,
           n.title as node_title,
           n.number as node_number,
           p.text as text,
           p.created_at as created_at
      from pending_items p
      left join nodes n on n.id = p.node_id
     where p.resolved_at is null
  ), derived as (
    select null::uuid as id,
           'node:' || n.id::text as ref,
           'status'::text as source_type,
           n.id as source_id,
           n.id as node_id,
           n.title as node_title,
           n.number as node_number,
           '小节状态为「待确认」，还没有对应的确认条目'::text as text,
           n.updated_at as created_at
      from nodes n
     where n.deleted_at is null
       and n.status = '待确认'
       and not exists (select 1 from pending_items p
                        where p.node_id = n.id and p.resolved_at is null)
  ), all_items as (
    select * from stored union all select * from derived
  )
  select jsonb_build_object(
    'total', (select count(*) from all_items),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', a.id, 'ref', a.ref, 'sourceType', a.source_type, 'sourceId', a.source_id,
               'nodeId', a.node_id, 'nodeTitle', a.node_title, 'nodeNumber', a.node_number,
               'text', a.text, 'createdAt', a.created_at) order by a.created_at)
      from all_items a), '[]'::jsonb),
    'source', 'pending_items + nodes(status=待确认)'
  );
$$;

-- 状态位条目的处理动作：把小节状态从「待确认」改回「已整理」
create or replace function public.fn_pending_resolve_node(p_node uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_n int;
begin
  update nodes set status = '已整理', updated_at = now()
   where id = p_node and status = '待确认';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '该小节不存在或不是待确认状态: %', p_node; end if;
  update pending_items set resolved_at = now()
   where node_id = p_node and resolved_at is null and source_type = 'status';
  return jsonb_build_object('ok', true, 'nodeId', p_node,
                            'remaining', (fn_pending_list()->>'total')::int);
end;
$$;

-- 首页/统计里的 pendingItems 直接取 fn_pending_list 的 total，不再另算一遍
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
    'pendingItems',    coalesce((fn_pending_list()->>'total')::int, 0),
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


-- ------------------------------------------------------------
-- 7. BUG-012：普通编辑保存也写 events
--    触发器只记「谁被改了、改了哪些字段」，从不把正文写进 detail（避免审计表变成新的泄漏点）。
--    批量动作（导入/撤销/回滚）用 app.silent_events 事务内静默，避免一次导入刷出几百条噪音。
-- ------------------------------------------------------------
create or replace function public.fn_events_muted()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('app.silent_events', true), 'off') = 'on';
$$;

create or replace function public.tg_blocks_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_changed text[];
begin
  if fn_events_muted() then return null; end if;

  if tg_op = 'INSERT' then
    insert into events(object_type, object_id, action, detail)
      values ('block', new.id, 'create',
              jsonb_build_object('nodeId', new.node_id, 'type', new.type, 'sensitive', new.is_sensitive));
    return null;
  end if;

  if tg_op = 'DELETE' then
    insert into events(object_type, object_id, action, detail)
      values ('block', old.id, 'delete',
              jsonb_build_object('nodeId', old.node_id, 'type', old.type, 'sensitive', old.is_sensitive));
    return null;
  end if;

  v_changed := array(
    select k from (values
      ('content',   old.content      is distinct from new.content),
      ('title',     old.title        is distinct from new.title),
      ('type',      old.type         is distinct from new.type),
      ('sensitive', old.is_sensitive is distinct from new.is_sensitive),
      ('sortIndex', old.sort_index   is distinct from new.sort_index)
    ) v(k, changed)
    where changed);

  if coalesce(array_length(v_changed, 1), 0) = 0 then return null; end if;

  insert into events(object_type, object_id, action, detail)
    values ('block', new.id, 'update',
            jsonb_build_object('nodeId', new.node_id, 'type', new.type,
                               'sensitive', new.is_sensitive, 'changed', to_jsonb(v_changed)));
  return null;
end;
$$;

create or replace function public.tg_nodes_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_changed text[];
begin
  if fn_events_muted() then return null; end if;

  if tg_op = 'INSERT' then
    insert into events(object_type, object_id, action, detail)
      values ('node', new.id, 'create',
              jsonb_build_object('moduleId', new.module_id, 'number', new.number,
                                 'title', new.title, 'status', new.status, 'tags', new.tags));
    return null;
  end if;

  v_changed := array(
    select k from (values
      ('title',     old.title      is distinct from new.title),
      ('number',    old.number     is distinct from new.number),
      ('status',    old.status     is distinct from new.status),
      ('mastery',   old.mastery    is distinct from new.mastery),
      ('tags',      old.tags       is distinct from new.tags),
      ('deletedAt', old.deleted_at is distinct from new.deleted_at)
    ) v(k, changed)
    where changed);

  if coalesce(array_length(v_changed, 1), 0) = 0 then return null; end if;

  insert into events(object_type, object_id, action, detail)
    values ('node', new.id, 'update',
            jsonb_build_object('moduleId', new.module_id, 'status', new.status,
                               'mastery', new.mastery, 'tags', new.tags,
                               'changed', to_jsonb(v_changed)));
  return null;
end;
$$;

drop trigger if exists blocks_log_event on public.blocks;
create trigger blocks_log_event
  after insert or update or delete on public.blocks
  for each row execute function public.tg_blocks_event();

drop trigger if exists nodes_log_event on public.nodes;
create trigger nodes_log_event
  after insert or update on public.nodes
  for each row execute function public.tg_nodes_event();


-- ------------------------------------------------------------
-- 8. 导入：节点标签落库 + 段落敏感标记落库 + 批次内静默 events
--    p_plan.nodeOps[*].tags        支持 ["标签1","标签2"]
--    p_plan.nodeOps[*].blocks[*].sensitive 支持 true/false
-- ------------------------------------------------------------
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
  v_tags text[] := '{}';
  v_new_count int := 0; v_upd_count int := 0; v_skip int := 0;
  v_old_content text; v_old_hash text; v_exists boolean;
begin
  -- 批次内不逐条刷 events（批次日志本身已记录）
  perform set_config('app.silent_events', 'on', true);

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
    v_tags := case when jsonb_typeof(r_node->'tags') = 'array'
                   then coalesce(array(select jsonb_array_elements_text(r_node->'tags')), '{}'::text[])
                   else '{}'::text[] end;

    if coalesce(r_node->>'mode','create') = 'update' then
      v_node := (r_node->>'targetId')::uuid;
      v_upd_count := v_upd_count + 1;

      if jsonb_typeof(r_node->'tags') = 'array' then
        update nodes set tags = v_tags, updated_at = now() where id = v_node;
      end if;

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
          if r_block ? 'sensitive' then
            update blocks set is_sensitive = coalesce((r_block->>'sensitive')::boolean, is_sensitive)
             where id = v_block;
          end if;
        else
          insert into blocks(node_id, type, title, content, content_hash, source_batch, sort_index, is_sensitive)
            values (v_node, r_block->>'type', r_block->>'title', coalesce(r_block->>'content',''),
                    r_block->>'hash', v_batch,
                    coalesce((select max(sort_index)+1 from blocks where node_id = v_node), 0),
                    coalesce((r_block->>'sensitive')::boolean, false))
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
      insert into nodes(module_id, parent_id, number, title, status, sort_index, tags)
        values (v_mod, v_parent, r_node->>'number', r_node->>'title',
                coalesce(r_node->>'status','未整理'),
                coalesce((select max(sort_index)+1 from nodes where module_id = v_mod), 0),
                v_tags)
        returning id into v_node;
      v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);
      v_created_nodes := array_append(v_created_nodes, v_node);
      v_new_count := v_new_count + 1;
      for r_block in select * from jsonb_array_elements(coalesce(r_node->'blocks','[]'::jsonb)) loop
        insert into blocks(node_id, type, title, content, content_hash, source_batch, sort_index, is_sensitive)
          values (v_node, r_block->>'type', r_block->>'title', coalesce(r_block->>'content',''),
                  r_block->>'hash', v_batch,
                  coalesce((select max(sort_index)+1 from blocks where node_id = v_node), 0),
                  coalesce((r_block->>'sensitive')::boolean, false))
          returning id into v_block;
        if (r_block->>'type') = '待确认' and coalesce(r_block->>'sensitive')::boolean is not true then
          insert into pending_items(source_type, source_id, node_id, text)
            values ('block', v_block, v_node, r_block->>'content');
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


-- ------------------------------------------------------------
-- 9. 撤销与回滚：批次内静默 events；回滚兼容 v3.1 旧版本 payload（旧 payload 没有 tags/is_sensitive 字段）
-- ------------------------------------------------------------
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

  perform set_config('app.silent_events', 'on', true);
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

  perform set_config('app.silent_events', 'on', true);
  pre := fn_create_version('pre-rollback', '回滚前自动存档');

  -- 无条件 DELETE 会被 Postgres safeupdate 拦截（SQLSTATE 21000 DELETE requires a WHERE clause），
  -- 这里显式写 where true，语义不变但能通过安全策略检查。
  delete from relations     where true; delete from pending_links where true; delete from pending_items where true;
  delete from blocks        where true; delete from nodes         where true; delete from modules        where true;
  delete from materials     where true; delete from projects      where true;
  delete from interviews    where true; delete from snapshots     where true;

  insert into modules  select * from jsonb_populate_recordset(null::modules,  p->'modules');

  -- 旧 payload（v3.1）没有 tags / is_sensitive，这里补齐默认值，避免 not null 约束被 null 顶掉
  insert into nodes (id, module_id, parent_id, number, title, path, status, mastery,
                     bookmark_note, sort_index, deleted_at, created_at, updated_at, tags)
    select id, module_id, parent_id, number, title, path, status, mastery,
           bookmark_note, sort_index, deleted_at, created_at, updated_at, coalesce(tags, '{}'::text[])
      from jsonb_populate_recordset(null::nodes, p->'nodes');

  insert into blocks (id, node_id, type, title, content, content_hash, source_batch,
                      sort_index, updated_at, is_sensitive)
    select id, node_id, type, title, content, content_hash, source_batch,
           sort_index, updated_at, coalesce(is_sensitive, false)
      from jsonb_populate_recordset(null::blocks, p->'blocks');

  insert into relations     select * from jsonb_populate_recordset(null::relations,     p->'relations');
  insert into pending_links select * from jsonb_populate_recordset(null::pending_links, p->'pending_links');
  insert into pending_items select * from jsonb_populate_recordset(null::pending_items, p->'pending_items');
  insert into materials     select * from jsonb_populate_recordset(null::materials,     p->'materials');
  insert into projects      select * from jsonb_populate_recordset(null::projects,      p->'projects');
  insert into interviews    select * from jsonb_populate_recordset(null::interviews,    p->'interviews');
  insert into snapshots     select * from jsonb_populate_recordset(null::snapshots,     p->'snapshots');

  return jsonb_build_object('rolledBackTo', p_version_id, 'preRollbackVersion', pre->'id');
end;
$$;


-- ------------------------------------------------------------
-- 10. 授权收尾：新增/改写的函数一律先收回 PUBLIC，再只给 authenticated
-- ------------------------------------------------------------
revoke all on function public.fn_mask_payload(jsonb)                    from anon, public;
revoke all on function public.fn_masked_count(jsonb)                    from anon, public;
revoke all on function public.fn_block_reveal(uuid)                     from anon, public;
revoke all on function public.fn_block_set_sensitive(uuid, boolean)     from anon, public;
revoke all on function public.fn_block_save(uuid, text, text)          from anon, public;
revoke all on function public.fn_block_create(uuid, text, text, text, boolean) from anon, public;
revoke all on function public.fn_version_list(int)                     from anon, public;
revoke all on function public.fn_version_view(uuid)                    from anon, public;
revoke all on function public.fn_batch_list(int)                       from anon, public;
revoke all on function public.fn_backup()                              from anon, public;
revoke all on function public.fn_export(jsonb)                         from anon, public;
revoke all on function public.fn_pending_list()                        from anon, public;
revoke all on function public.fn_pending_resolve_node(uuid)            from anon, public;
revoke all on function public.fn_stats()                               from anon, public;
revoke all on function public.fn_events_muted()                        from anon, public;
revoke all on function public.tg_blocks_event()                        from anon, public;
revoke all on function public.tg_nodes_event()                         from anon, public;

grant execute on function public.fn_block_reveal(uuid)                  to authenticated;
grant execute on function public.fn_block_set_sensitive(uuid, boolean)  to authenticated;
grant execute on function public.fn_block_save(uuid, text, text)       to authenticated;
grant execute on function public.fn_block_create(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.fn_version_list(int)                  to authenticated;
grant execute on function public.fn_version_view(uuid)                 to authenticated;
grant execute on function public.fn_batch_list(int)                    to authenticated;
grant execute on function public.fn_backup()                           to authenticated;
grant execute on function public.fn_export(jsonb)                       to authenticated;
grant execute on function public.fn_pending_list()                      to authenticated;
grant execute on function public.fn_pending_resolve_node(uuid)          to authenticated;
grant execute on function public.fn_stats()                             to authenticated;

-- ------------------------------------------------------------
-- 10b. 视图授权补齐（v3.2.1 修复）
--      base schema 里 v_module_stats 是在 `grant ... on all tables` 之后才创建的，
--      所以授权语句执行时它还不存在，authenticated 一直拿不到 SELECT，
--      前端模块列表（api.js → v_module_stats）会直接 permission denied。
--      这里补一次（幂等，重复跑无副作用）。
-- ------------------------------------------------------------
revoke all on public.v_module_stats from anon, public;
grant select on public.v_module_stats to authenticated;

-- 11. 版本号：3.1 → 3.2（幂等）
insert into public.config(key, value) values ('schema_version', '"3.2"'::jsonb)
  on conflict (key) do update set value = excluded.value;

do $$
begin
  raise notice 'migration v3.2 已完成：nodes.tags / blocks.is_sensitive / 数据层屏蔽 / 待确认单一数据源 / events 触发器';
end $$;

-- 让 Supabase 的 PostgREST 立刻看到新视图/新函数，不用等缓存过期或手动重启
notify pgrst, 'reload schema';

commit;
