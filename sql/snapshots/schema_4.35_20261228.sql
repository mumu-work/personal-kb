--
-- PostgreSQL database dump
--

\restrict ptdLwXgct9n83jZlicrzKc7uaSHpQmaZVBJyRwubGyMKsd5QO6kdbswtNAiVHhT

-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12 (Ubuntu 17.12-1.pgdg22.04+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: fn_action_list(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_action_list(p_scope text DEFAULT NULL::text, p_include_disabled boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_items jsonb;
begin
  if p_scope is not null and p_scope not in ('block','node','page','global') then
    raise exception '未知动作作用域: %（只允许 block/node/page/global）', p_scope;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'key', key, 'label', label, 'scope', scope, 'icon', icon,
           'sort', sort_index, 'enabled', enabled, 'handler', handler, 'requires', requires)
         order by scope, sort_index, key), '[]'::jsonb)
    into v_items
    from public.actions
   where (p_scope is null or scope = p_scope)
     and (p_include_disabled or enabled);

  return jsonb_build_object('scope', p_scope, 'count', jsonb_array_length(v_items), 'items', v_items);
end $$;


--
-- Name: fn_action_set_enabled(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_action_set_enabled(p_key text, p_enabled boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid;
begin
  update public.actions
     set enabled = coalesce(p_enabled, true), updated_at = now()
   where key = btrim(coalesce(p_key,''))
  returning id into v_id;
  if v_id is null then raise exception '动作不存在: %', p_key; end if;
  return jsonb_build_object('id', v_id, 'key', btrim(coalesce(p_key,'')),
                            'enabled', coalesce(p_enabled, true));
end $$;


--
-- Name: fn_action_upsert(text, text, text, text, integer, boolean, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_action_upsert(p_key text, p_label text, p_scope text, p_icon text DEFAULT NULL::text, p_sort integer DEFAULT 100, p_enabled boolean DEFAULT true, p_handler text DEFAULT NULL::text, p_requires jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_key text := btrim(coalesce(p_key,'')); v_id uuid; v_new int := 0;
begin
  if v_key !~ '^[a-z0-9_.-]+$' then
    raise exception '动作 key 只能是小写字母/数字/点/下划线/短横线: %', v_key;
  end if;
  if p_scope not in ('block','node','page','global') then
    raise exception '未知动作作用域: %', p_scope;
  end if;
  if p_requires is not null and jsonb_typeof(p_requires) <> 'object' then
    raise exception 'requires 必须是 JSON 对象或 null';
  end if;
  if btrim(coalesce(p_label,'')) = '' then raise exception '动作 label 不能为空'; end if;

  insert into public.actions(key, label, scope, icon, sort_index, enabled, handler, requires)
    values (v_key, btrim(p_label), p_scope, nullif(btrim(coalesce(p_icon,'')),''),
            coalesce(p_sort, 100), coalesce(p_enabled, true),
            nullif(btrim(coalesce(p_handler,'')),''), p_requires)
  on conflict (key) do update
     set label = excluded.label, scope = excluded.scope, icon = excluded.icon,
         sort_index = excluded.sort_index, enabled = excluded.enabled,
         handler = excluded.handler, requires = excluded.requires,
         updated_at = now();
  get diagnostics v_new = row_count;
  select id into v_id from public.actions where key = v_key;
  return jsonb_build_object('id', v_id, 'key', v_key, 'scope', p_scope,
                            'enabled', coalesce(p_enabled,true), 'written', (v_new > 0));
end $_$;


--
-- Name: fn_alias_add(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_alias_add(p_node uuid, p_alias text, p_sort integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid; v_alias text := btrim(coalesce(p_alias, '')); v_conf jsonb;
begin
  if v_alias = '' then raise exception '别名不能为空'; end if;
  if length(v_alias) > 80 then raise exception '别名过长（上限 80 字）'; end if;
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '节点不存在或已删除: %', p_node;
  end if;
  if exists (select 1 from public.node_alias where node_id = p_node and lower(alias) = lower(v_alias)) then
    raise exception '该节点已有同名别名: %', v_alias;
  end if;

  insert into public.node_alias(node_id, alias, sort_index)
    values (p_node, v_alias,
            coalesce(p_sort, (select coalesce(max(sort_index) + 1, 0) from public.node_alias where node_id = p_node)))
    returning id into v_id;

  select coalesce(jsonb_agg(distinct a.node_id), '[]'::jsonb) into v_conf
    from public.node_alias a join public.nodes n on n.id = a.node_id
   where lower(a.alias) = lower(v_alias) and a.node_id <> p_node and n.deleted_at is null;

  perform public.fn_event_add('node_alias', v_id, 'alias_add',
    jsonb_build_object('nodeId', p_node, 'alias', v_alias, 'conflicts', v_conf));

  return jsonb_build_object('id', v_id, 'nodeId', p_node, 'alias', v_alias,
                            'conflicts', v_conf, 'conflictCount', jsonb_array_length(v_conf));
end $$;


--
-- Name: fn_alias_list(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_alias_list(p_node uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with a as (
    select t.id, t.node_id, t.alias, t.sort_index, t.created_at,
           n.title as node_title, n.number as node_number,
           (select count(*)::int from public.node_alias b join public.nodes bn on bn.id = b.node_id
             where lower(b.alias) = lower(t.alias) and b.node_id <> t.node_id and bn.deleted_at is null) as conflict_count
      from public.node_alias t
      join public.nodes n on n.id = t.node_id
     where n.deleted_at is null
       and (p_node is null or t.node_id = p_node)
     order by t.node_id, t.sort_index, t.created_at
     limit greatest(coalesce(p_limit, 200), 1)
  )
  select jsonb_build_object(
    'total', (select count(*)::int from public.node_alias t join public.nodes n on n.id = t.node_id
               where n.deleted_at is null and (p_node is null or t.node_id = p_node)),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'nodeId', a.node_id, 'nodeTitle', a.node_title, 'nodeNumber', a.node_number,
        'alias', a.alias, 'sortIndex', a.sort_index, 'conflictCount', a.conflict_count)
      order by a.sort_index, a.created_at) from a), '[]'::jsonb));
$$;


--
-- Name: fn_alias_remove(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_alias_remove(p_alias uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.node_alias;
begin
  select * into v_row from public.node_alias where id = p_alias;
  if v_row.id is null then raise exception '别名不存在: %', p_alias; end if;
  delete from public.node_alias where id = p_alias;
  perform public.fn_event_add('node_alias', p_alias, 'alias_remove',
    jsonb_build_object('nodeId', v_row.node_id, 'alias', v_row.alias));
  return jsonb_build_object('ok', true, 'id', p_alias, 'deleted', 1, 'alias', v_row.alias);
end $$;


--
-- Name: fn_apply_import(jsonb, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_apply_import(p_plan jsonb, p_bookmark boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
  v_written int := 0; v_dup_skip int := 0;
  v_old_content text; v_old_hash text; v_old_valid boolean; v_old_prev text;
  v_first_old_hash text;
  v_num text; v_dup int; v_confirmed boolean; v_single boolean;
  v_conf jsonb := '[]'::jsonb; v_conf_n int := 0;
  v_from uuid; v_to uuid; v_hits int; v_multi int;
  v_last_node uuid; v_bookmark_written int := 0;  -- BUG-089 书签开关
begin
  perform fn_create_version('auto', '导入前自动存档');
  for r_module in select * from jsonb_array_elements(coalesce(p_plan->'createModules','[]'::jsonb)) loop
    insert into modules(name, intro, note, sort_index)
      values (r_module->>'name', r_module->>'intro', r_module->>'note',
              coalesce((select max(sort_index)+1 from modules), 0))
      returning id into v_mod;
    v_created_modules := array_append(v_created_modules, v_mod);
    v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_module->>'tmp',''), v_mod::text);
  end loop;
  for r_node in select * from jsonb_array_elements(coalesce(p_plan->'nodeOps','[]'::jsonb)) loop
    v_num := nullif(btrim(coalesce(r_node->>'number','')), '');
    v_confirmed := coalesce((r_node->>'confirmed')::boolean, false);
    v_mod := case
      when nullif(r_node->>'moduleId','') is not null then (r_node->>'moduleId')::uuid
      when nullif(r_node->>'moduleTmp','') is not null and (v_tmp_map ? (r_node->>'moduleTmp'))
        then (v_tmp_map->>(r_node->>'moduleTmp'))::uuid
      when coalesce(r_node->>'mode','create') = 'update' and nullif(r_node->>'targetId','') is not null
        then (select n.module_id from nodes n where n.id = (r_node->>'targetId')::uuid)
      else (select id from modules order by sort_index limit 1)
    end;
    if v_num is not null and v_mod is not null then
      select count(*) into v_dup from nodes
       where module_id = v_mod and deleted_at is null and number = v_num;
    else
      v_dup := 0;
    end if;
    if coalesce(r_node->>'mode','create') = 'update' then
      v_node := nullif(r_node->>'targetId','')::uuid;
      if v_node is null or not exists (select 1 from nodes where id = v_node and deleted_at is null) then
        v_skip := v_skip + 1;
        v_conf := v_conf || jsonb_build_array(jsonb_build_object(
          'number', v_num, 'title', r_node->>'title', 'reason', 'target-missing', 'count', 0));
        v_conf_n := v_conf_n + 1;
        continue;
      end if;
      if v_mod is not null and exists (select 1 from nodes where id = v_node and module_id <> v_mod) then
        v_skip := v_skip + 1;
        v_conf := v_conf || jsonb_build_array(jsonb_build_object(
          'number', v_num, 'title', r_node->>'title', 'reason', 'target-module-mismatch', 'count', 0));
        v_conf_n := v_conf_n + 1;
        continue;
      end if;
      if v_dup > 1 and not v_confirmed then
        v_skip := v_skip + 1;
        v_conf := v_conf || jsonb_build_array(jsonb_build_object(
          'number', v_num, 'title', r_node->>'title', 'reason', 'duplicate-number', 'count', v_dup));
        v_conf_n := v_conf_n + 1;
        continue;
      end if;
      v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);
      v_upd_count := v_upd_count + 1;
      v_last_node := v_node;
      for r_block in select * from jsonb_array_elements(coalesce(r_node->'blocks','[]'::jsonb)) loop
        v_single := (r_block->>'type') in ('原大纲','我的理解','易混淆','易混淆 / 对比','例子与案例','回答结论');
        v_old_valid := null; v_old_hash := null; v_old_content := null; v_old_prev := null;
        select b.id, b.content, b.content_hash, (b.content_hash_invalidated_at is null), b.content_hash_prev
          into v_block, v_old_content, v_old_hash, v_old_valid, v_old_prev
          from blocks b
         where b.node_id = v_node
           and (case when v_single and (r_block->>'type') in ('易混淆','易混淆 / 对比')
                     then b.type in ('易混淆','易混淆 / 对比')
                     else b.type = (r_block->>'type') end)
           and (v_single or coalesce(b.title,'') = coalesce(r_block->>'title',''))
         order by b.sort_index limit 1;
        if v_first_old_hash is null then v_first_old_hash := coalesce(v_old_hash, v_old_prev); end if;
        if v_block is not null then
          if public.fn_block_import_is_duplicate(v_block, r_block->>'content', r_block->>'hash') then
            v_skip := v_skip + 1; v_dup_skip := v_dup_skip + 1;
            v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
              'blockId', v_block, 'existed', true, 'skipped', true, 'reason', 'duplicate-content',
              'oldContent', v_old_content, 'oldHash', v_old_hash,
              'oldContentHash', v_old_hash, 'oldHashValid', coalesce(v_old_valid, false)));
            continue;
          end if;
          if v_strategy = 'fill' and coalesce(v_old_content,'') <> '' then
            v_skip := v_skip + 1;
            v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
              'blockId', v_block, 'existed', true, 'skipped', true, 'reason', 'fill-not-empty',
              'oldContent', v_old_content, 'oldHash', v_old_hash,
              'oldContentHash', v_old_hash, 'oldHashValid', coalesce(v_old_valid, false)));
            continue;
          end if;
          perform public.fn_block_hash_ledger_add(v_block, v_node, v_old_hash,
            r_block->>'hash', v_old_content, 'import_' || v_strategy, v_batch);
          if v_strategy = 'replace' then
            update blocks set content = (r_block->>'content'), content_hash = (r_block->>'hash'),
                   content_hash_prev = v_old_hash, content_hash_invalidated_at = null,
                   source_batch = v_batch, updated_at = now() where id = v_block;
          elsif v_strategy = 'append' then
            update blocks set content = case when coalesce(content,'') = '' then (r_block->>'content')
                                           else content || E'\n\n' || (r_block->>'content') end,
                   content_hash = (r_block->>'hash'),
                   content_hash_prev = v_old_hash, content_hash_invalidated_at = null,
                   source_batch = v_batch, updated_at = now() where id = v_block;
          else  -- fill（进来的必是空正文）
            update blocks set content = (r_block->>'content'), content_hash = (r_block->>'hash'),
                   content_hash_prev = v_old_hash, content_hash_invalidated_at = null,
                   source_batch = v_batch, updated_at = now() where id = v_block;
          end if;
          v_written := v_written + 1;
          v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
            'blockId', v_block, 'existed', true, 'skipped', false, 'reason', null,
            'oldContent', v_old_content, 'oldHash', v_old_hash,
            'oldContentHash', v_old_hash, 'oldHashValid', coalesce(v_old_valid, false)));
        else
          insert into blocks(node_id, type, title, content, content_hash, source_batch, sort_index)
            values (v_node, r_block->>'type', r_block->>'title', coalesce(r_block->>'content',''),
                    r_block->>'hash', v_batch,
                    coalesce((select max(sort_index)+1 from blocks where node_id = v_node), 0))
            returning id into v_block;
          v_written := v_written + 1;
          v_updated_blocks := v_updated_blocks || jsonb_build_array(jsonb_build_object(
            'blockId', v_block, 'existed', false, 'skipped', false));
        end if;
      end loop;
    else
      if v_num is not null and v_dup > 0 then
        v_skip := v_skip + 1;
        v_conf := v_conf || jsonb_build_array(jsonb_build_object(
          'number', v_num, 'title', r_node->>'title',
          'reason', case when v_dup > 1 then 'duplicate-number' else 'stale-match' end,
          'count', v_dup));
        v_conf_n := v_conf_n + 1;
        continue;
      end if;
      v_parent := case when nullif(r_node->>'parentId','') is not null then (r_node->>'parentId')::uuid
                       when nullif(r_node->>'parentTmp','') is not null then (v_tmp_map->>(r_node->>'parentTmp'))::uuid
                       else null end;
      insert into nodes(module_id, parent_id, number, title, status, sort_index)
        values (v_mod, v_parent, v_num, r_node->>'title',
                coalesce(r_node->>'status','未整理'),
                coalesce((select max(sort_index)+1 from nodes where module_id = v_mod), 0))
        returning id into v_node;
      v_tmp_map := v_tmp_map || jsonb_build_object(coalesce(r_node->>'tmp',''), v_node::text);
      v_created_nodes := array_append(v_created_nodes, v_node);
      v_new_count := v_new_count + 1;
      v_last_node := v_node;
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
  for r_rel in select * from jsonb_array_elements(coalesce(p_plan->'relationOps','[]'::jsonb)) loop
    declare v_rel_id uuid;
    begin
      v_multi := 0;
      v_from := case when nullif(r_rel->>'fromId','') is not null then (r_rel->>'fromId')::uuid
                     else (v_tmp_map->>(r_rel->>'fromTmp'))::uuid end;
      v_to := case when nullif(r_rel->>'toId','') is not null then (r_rel->>'toId')::uuid
                   when nullif(r_rel->>'toTmp','') is not null then (v_tmp_map->>(r_rel->>'toTmp'))::uuid
                   else null end;
      if v_to is null and coalesce(r_rel->>'toText','') <> '' then
        select count(*) into v_hits from nodes
         where deleted_at is null
           and (number = (r_rel->>'toText') or title = (r_rel->>'toText')
                or (coalesce(number,'') || ' ' || title) = (r_rel->>'toText'));
        if v_hits = 1 then
          select id into v_to from nodes
           where deleted_at is null
             and (number = (r_rel->>'toText') or title = (r_rel->>'toText')
                  or (coalesce(number,'') || ' ' || title) = (r_rel->>'toText'))
           limit 1;
        elsif v_hits > 1 then
          v_multi := v_hits;
          v_to := null;
        end if;
      end if;
      if v_to is null then
        insert into pending_links(from_node, target_text, type, note)
          values (v_from, coalesce(r_rel->>'toText',''), r_rel->>'type',
                  coalesce(r_rel->>'note','') ||
                  case when v_multi > 0 then ' 〔导入时目标命中 ' || v_multi || ' 个，需人工指定〕' else '' end);
      else
        insert into relations(from_node, to_node, type, note)
          values (v_from, v_to, r_rel->>'type', coalesce(r_rel->>'note',''))
          on conflict (from_node, to_node, type) do nothing
          returning id into v_rel_id;
        if v_rel_id is not null then v_created_relations := array_append(v_created_relations, v_rel_id); end if;
      end if;
    end;
  end loop;
  for r_block in select * from jsonb_array_elements(coalesce(p_plan->'newPending','[]'::jsonb)) loop
    insert into pending_items(source_type, text) values ('inbox', r_block->>'text');
  end loop;
  insert into batches(id, created_at, source_digest, file_summary, receipt,
                      created_node_ids, created_module_ids, created_relation_ids, updated_blocks,
                      old_content_hash)
    values (v_batch, now(), p_plan->>'digest', p_plan->>'summary',
            jsonb_build_object('created', v_new_count, 'updated', v_upd_count, 'skipped', v_skip,
                               'strategy', v_strategy, 'conflictCount', v_conf_n,
                               'duplicates', v_dup_skip, 'written', v_written),
            v_created_nodes, v_created_modules, v_created_relations, v_updated_blocks,
            v_first_old_hash);
  if coalesce(p_bookmark, false) and v_last_node is not null then
    update public.nodes
       set bookmark_note = btrim(
             case when nullif(btrim(coalesce(number, '')), '') is null then '' else btrim(number) || ' ' end
             || coalesce(title, '')),
           updated_at = now()
     where id = v_last_node and deleted_at is null;
    get diagnostics v_bookmark_written = row_count;
    if v_bookmark_written > 0 then
      perform public.fn_event_add('nodes', v_last_node, 'node_bookmark',
        jsonb_build_object('field', 'bookmark_note', 'source', 'import', 'batchId', v_batch));
    end if;
  end if;
  perform fn_create_version('auto', '导入后自动存档');
  return jsonb_build_object(
    'batchId', v_batch,
    'created', v_new_count,
    'updated', v_upd_count,
    'skipped', v_skip,
    'duplicates', v_dup_skip,
    'written', v_written,
    'conflicts', v_conf,
    'conflictCount', v_conf_n,
    'relations', coalesce(array_length(v_created_relations, 1), 0),
    'strategy', v_strategy,
    'bookmark', coalesce(p_bookmark, false),
    'bookmarkNode', v_last_node,
    'bookmarkWritten', v_bookmark_written
  );
end $$;


--
-- Name: fn_attachment_add(text, text, text, uuid, uuid, text, bigint, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_add(p_title text, p_kind text DEFAULT 'file'::text, p_url text DEFAULT ''::text, p_node uuid DEFAULT NULL::uuid, p_material uuid DEFAULT NULL::uuid, p_note text DEFAULT ''::text, p_bytes bigint DEFAULT NULL::bigint, p_to_library boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid; v_node public.nodes; v_mat public.materials;
        v_kind text := coalesce(nullif(btrim(p_kind), ''), 'file');
        v_title text := btrim(coalesce(p_title, ''));
begin
  if v_title = '' then raise exception '附件标题不能为空'; end if;
  if v_kind not in ('file','image','link') then raise exception '非法附件类型: %', v_kind; end if;

  if p_node is not null then
    select * into v_node from public.nodes where id = p_node and deleted_at is null;
    if v_node.id is null then raise exception '节点不存在或已删除: %', p_node; end if;
  end if;

  if p_material is not null then
    select * into v_mat from public.materials where id = p_material;
    if v_mat.id is null then raise exception '资料不存在: %', p_material; end if;
  elsif p_to_library then
    insert into public.materials(title, body, status) values (v_title, '', '未拆解')
      returning * into v_mat;
  end if;

  insert into public.attachments(node_id, material_id, title, kind, url, note, bytes)
    values (p_node, v_mat.id, v_title, v_kind, btrim(coalesce(p_url, '')), btrim(coalesce(p_note, '')), p_bytes)
    returning id into v_id;

  perform public.fn_event_add('attachment', v_id, 'attachment_add',
    jsonb_build_object('nodeId', p_node, 'materialId', v_mat.id, 'kind', v_kind,
                       'inLibrary', v_mat.id is not null));

  return jsonb_build_object('id', v_id, 'nodeId', p_node, 'materialId', v_mat.id,
                            'title', v_title, 'kind', v_kind, 'inLibrary', v_mat.id is not null);
end $$;


--
-- Name: fn_attachment_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_delete(p_attachment uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.attachments;
begin
  select * into v_row from public.attachments where id = p_attachment;
  if v_row.id is null then raise exception '附件不存在: %', p_attachment; end if;
  if v_row.deleted_at is not null then
    return jsonb_build_object('ok', false, 'alreadyDeleted', true, 'id', p_attachment);
  end if;
  update public.attachments set deleted_at = now() where id = p_attachment;
  perform public.fn_event_add('attachment', p_attachment, 'attachment_delete',
    jsonb_build_object('nodeId', v_row.node_id, 'title', v_row.title, 'soft', true));
  return jsonb_build_object('ok', true, 'id', p_attachment, 'deleted', true);
end $$;


--
-- Name: fn_attachment_link(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_link(p_attachment uuid, p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.attachments; v_node public.nodes; v_res int;
begin
  select * into v_row from public.attachments where id = p_attachment and deleted_at is null;
  if v_row.id is null then raise exception '附件不存在或已删除: %', p_attachment; end if;
  select * into v_node from public.nodes where id = p_node and deleted_at is null;
  if v_node.id is null then raise exception '节点不存在或已删除: %', p_node; end if;

  update public.attachments set node_id = p_node, detached_at = null where id = p_attachment;

  update public.pending_items
     set resolved_at = now(), handled_as = 'resolve', handled_at = now()
   where source_type = 'attachment' and source_id = p_attachment
     and resolved_at is null and deleted_at is null;
  get diagnostics v_res = row_count;

  perform public.fn_event_add('attachment', p_attachment, 'attachment_link',
    jsonb_build_object('nodeId', p_node, 'pendingResolved', v_res));

  return jsonb_build_object('ok', true, 'id', p_attachment, 'nodeId', p_node,
                            'pendingResolved', v_res,
                            'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_attachment_list(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_list(p_node uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with a as (
    select t.id, t.node_id, t.material_id, t.title, t.kind, t.url, t.note, t.bytes,
           t.detached_at, t.created_at, t.file_name, t.mime_type, t.storage_path, t.uploaded_by,
           n.title as node_title, n.number as node_number,
           m.title as material_title,
           case when t.storage_path is null then null::boolean
                else exists (select 1 from storage.objects o
                              where o.bucket_id = 'node-attachments' and o.name = t.storage_path)
           end as object_present
      from public.attachments t
      left join public.nodes n on n.id = t.node_id
      left join public.materials m on m.id = t.material_id
     where t.deleted_at is null
       and (p_node is null or t.node_id = p_node)
     order by t.created_at desc
     limit greatest(coalesce(p_limit, 200), 1)
  )
  select jsonb_build_object(
    'total', (select count(*)::int from public.attachments t
               where t.deleted_at is null and (p_node is null or t.node_id = p_node)),
    'storageReady', (select exists (select 1 from storage.buckets where id = 'node-attachments')),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'nodeId', a.node_id, 'nodeTitle', a.node_title, 'nodeNumber', a.node_number,
        'materialId', a.material_id, 'materialTitle', a.material_title,
        'title', a.title, 'kind', a.kind, 'url', a.url, 'note', a.note, 'bytes', a.bytes,
        'detachedAt', a.detached_at, 'createdAt', a.created_at,
        'fileName', coalesce(a.file_name, a.title),
        'mimeType', a.mime_type,
        'storagePath', a.storage_path,
        'objectPresent', a.object_present,
        'uploadedBy', a.uploaded_by) order by a.created_at desc)
      from a), '[]'::jsonb));
$$;


--
-- Name: fn_attachment_orphans(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_orphans() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_orphans jsonb; v_missing jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', o.name,
           'size', nullif(o.metadata->>'size', '')::bigint,
           'createdAt', o.created_at) order by o.created_at desc), '[]'::jsonb)
    into v_orphans
    from storage.objects o
   where o.bucket_id = 'node-attachments'
     and not exists (select 1 from public.attachments a
                      where a.storage_path = o.name and a.deleted_at is null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'nodeId', a.node_id,
           'fileName', coalesce(a.file_name, a.title),
           'storagePath', a.storage_path) order by a.created_at desc), '[]'::jsonb)
    into v_missing
    from public.attachments a
   where a.storage_path is not null and a.deleted_at is null
     and not exists (select 1 from storage.objects o
                      where o.bucket_id = 'node-attachments' and o.name = a.storage_path);

  return jsonb_build_object('orphanObjects', v_orphans, 'missingObjects', v_missing);
end $$;


--
-- Name: fn_attachment_path_ok(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_path_ok(p_path text) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_parts text[]; v_node uuid;
begin
  if p_path is null then return false; end if;
  v_parts := string_to_array(p_path, '/');
  if array_length(v_parts, 1) is distinct from 3 then return false; end if;
  if v_parts[1] <> 'nodes' then return false; end if;
  begin
    v_node := v_parts[2]::uuid;
  exception when others then return false;
  end;
  if v_parts[3] !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.[A-Za-z0-9]{1,10}$' then
    return false;
  end if;
  return exists (select 1 from public.nodes where id = v_node);
end $_$;


--
-- Name: fn_attachment_register(uuid, text, text, bigint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_attachment_register(p_node uuid, p_file_name text, p_mime_type text, p_size_bytes bigint, p_storage_path text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_name text := btrim(coalesce(p_file_name, ''));
  v_mime text := lower(btrim(coalesce(p_mime_type, '')));
  v_kind text;
  v_id uuid;
  v_cnt int;
  v_parts text[];
  c_max_size constant bigint := 20971520;  -- 20 MB，与桶 file_size_limit 一致
  c_max_per_node constant int := 50;       -- DEV-03 单节点上限
  c_mimes constant text[] := array[
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'application/pdf',
    'text/csv', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain', 'text/markdown',
    'application/zip', 'application/x-zip-compressed'
    -- 明确不含 image/svg+xml：SVG 可携带脚本，预览直开有 XSS 面
  ];
begin
  if v_name = '' then raise exception '附件文件名不能为空'; end if;
  if char_length(v_name) > 200 then raise exception '附件文件名过长（>200 字）'; end if;
  if not (v_mime = any(c_mimes)) then
    raise exception '不支持的附件类型: %（支持图片/PNG/JPG/GIF/WebP、PDF、表格、文档、压缩包）', nullif(v_mime, '');
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 then
    raise exception '附件大小不能为空文件';
  end if;
  if p_size_bytes > c_max_size then
    raise exception '文件超过 20 MB（% B），未登记', p_size_bytes;
  end if;
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '节点不存在或已删除: %', p_node;
  end if;

  select count(*) into v_cnt from public.attachments
   where node_id = p_node and deleted_at is null;
  if v_cnt >= c_max_per_node then
    raise exception '单节点附件已达 % 个上限，请先清理再上传', c_max_per_node;
  end if;

  -- 路径形状 + 与节点一致（防把 A 节点的对象登记到 B 节点名下）
  v_parts := string_to_array(coalesce(p_storage_path, ''), '/');
  if array_length(v_parts, 1) is distinct from 3
     or v_parts[1] <> 'nodes'
     or v_parts[2] <> p_node::text
     or v_parts[3] !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.[A-Za-z0-9]{1,10}$' then
    raise exception '非法存储路径（应为 nodes/%/{附件uuid}.扩展名）: %', p_node, p_storage_path;
  end if;

  v_kind := case when v_mime like 'image/%' then 'image' else 'file' end;

  begin
    insert into public.attachments(node_id, title, kind, url, bytes, meta,
                                   file_name, mime_type, storage_path, uploaded_by)
    values (p_node, v_name, v_kind, '', p_size_bytes,
            jsonb_build_object('mime', v_mime),
            v_name, v_mime, p_storage_path, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    -- 同 storage_path 活行已在：幂等回标（网络重试/双击安全）
    select id into v_id from public.attachments
     where storage_path = p_storage_path and deleted_at is null;
    if v_id is not null then
      return jsonb_build_object('ok', true, 'existed', true, 'id', v_id, 'nodeId', p_node,
                                'fileName', v_name, 'mimeType', v_mime, 'storagePath', p_storage_path);
    end if;
    raise;
  end;

  perform public.fn_event_add('attachment', v_id, 'attachment_add',
    jsonb_build_object('nodeId', p_node, 'kind', v_kind, 'mime', v_mime,
                       'bytes', p_size_bytes, 'storage', true));

  return jsonb_build_object('ok', true, 'existed', false, 'id', v_id, 'nodeId', p_node,
                            'fileName', v_name, 'mimeType', v_mime, 'storagePath', p_storage_path);
end $_$;


--
-- Name: fn_backup(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_backup() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_backup_full(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_backup_full(p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_r   jsonb;
  v_b   jsonb;
  v_ver text;
begin
  v_r := public.fn_backup_full_bak36(p_note);
  v_b := coalesce(v_r::jsonb, '{}'::jsonb);
  if jsonb_typeof(v_b -> 'manifest') <> 'object' then
    return v_r;  /* 返回形状不符原样透传（防御：宁可不注入，不弄坏备份） */
  end if;
  select value #>> '{}' into v_ver from public.config where key = 'schema_version';
  if v_ver is null then
    return v_r;
  end if;
  /* 只在原 manifest 未直带时注入，永不覆盖库侧既有值；schemaVersion/schema_version 双键
     （schemaVersion 对齐 mod-b84 客户端注入键名与验收口径，schema_version 对齐库侧命名） */
  if (v_b -> 'manifest' ->> 'schemaVersion') is null then
    v_b := jsonb_set(v_b, '{manifest,schemaVersion}', to_jsonb(v_ver), true);
  end if;
  if (v_b -> 'manifest' ->> 'schema_version') is null then
    v_b := jsonb_set(v_b, '{manifest,schema_version}', to_jsonb(v_ver), true);
  end if;
  return v_b::jsonb;
end
$$;


--
-- Name: fn_backup_full_bak36(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_backup_full_bak36(p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_payload   jsonb;
  v_bytes     int;
  v_at        timestamptz := now();
  v_tables    jsonb := '[]'::jsonb;
  v_manifest  jsonb;
  v_hash      text;
  v_payload_sha text;
  v_id        uuid;
  v_masked    int := 0;
  v_sens_blk  int := 0;
  v_sens_mat  int := 0;
  v_blk_ids   jsonb := '[]'::jsonb;
  v_mat_ids   jsonb := '[]'::jsonb;
  v_att       jsonb := '[]'::jsonb;
  t           text;
  v_arr       jsonb;
  v_rows      int;
  v_tbytes    int;
  v_tsha      text;
begin
  v_payload := public.fn_snapshot_payload();
  if v_payload is null or jsonb_typeof(v_payload) <> 'object' then
    raise exception '备份失败：fn_snapshot_payload() 未返回对象';
  end if;

  -- 兜底：清单里的表若不在快照载荷内（或只给了计数），从实表补齐成数组。
  -- 目的：备份包必须能恢复——清单条目可以对任意 JSON 值算 sha256，但非数组值还原不出行，
  --      会让「刚备份的包」预检失败；这里一律以实表为准补齐，绝不拿计数当数据。

  -- SQL #14：面试 4 张表并入 payload（右侧同键覆盖，重复执行不会叠加）
  v_payload := v_payload || jsonb_build_object(
    'interview_sessions',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)
                  from public.interview_sessions x), '[]'::jsonb),
    'interview_questions',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)
                  from public.interview_questions x), '[]'::jsonb),
    'interview_answers',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)
                  from public.interview_answers x), '[]'::jsonb),
    'interview_object_tags',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.object_type, x.object_id, x.tag_id)
                  from public.interview_object_tags x), '[]'::jsonb)
  );

  -- SQL #17：项目主表与量化结果按主键有序并入 payload（project_results 不在 fn_snapshot_payload 内，
  --           projects 显式按 id 排序，保证同一数据两次备份得到同一 payloadSha256）。
  v_payload := v_payload || jsonb_build_object(
    'projects',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.id)
                  from public.projects x), '[]'::jsonb),
    'project_results',
      coalesce((select jsonb_agg(to_jsonb(x) order by x.project_id, x.sort_index, x.id)
                  from public.project_results x), '[]'::jsonb)
  );

  foreach t in array array['modules','nodes','blocks','relations','pending_links',
                           'pending_items','materials','projects','project_results','interviews','snapshots',
                           'interview_sessions','interview_questions','interview_answers',
                           'interview_object_tags'] loop
    if jsonb_typeof(v_payload->t) is distinct from 'array' then
      execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t)
        into v_arr;
      v_payload := v_payload || jsonb_build_object(t, v_arr);
    end if;
  end loop;

  v_bytes := octet_length(v_payload::text);
  v_payload_sha := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');

  -- 环一 + 环二：逐表 rows / bytes / sha256（10 张基线表 + 4 张面试表 + SQL #17 的 project_results = 15 张）
  foreach t in array array['modules','nodes','blocks','relations','pending_links',
                           'pending_items','materials','projects','project_results','interviews','snapshots',
                           'interview_sessions','interview_questions','interview_answers',
                           'interview_object_tags'] loop
    v_rows := case when jsonb_typeof(v_payload->t) = 'array' then jsonb_array_length(v_payload->t) else 0 end;
    v_tbytes := octet_length(coalesce(v_payload->t, '[]'::jsonb)::text);
    v_tsha := encode(sha256(convert_to(coalesce(v_payload->t, '[]'::jsonb)::text, 'UTF8')), 'hex');
    v_tables := v_tables || jsonb_build_object(
      'table', t, 'rows', v_rows, 'bytes', v_tbytes, 'sha256', v_tsha
    );
  end loop;

  -- 环三：附件（文本资料）按内容哈希去重
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'title', x.title, 'bytes', x.bytes, 'sha256', x.sha,
           'sensitive', x.sens, 'duplicateOf', x.first_id, 'duplicates', x.dups
         ) order by x.ord), '[]'::jsonb)
    into v_att
    from (
      select m.id, coalesce(to_jsonb(m)->>'title', '') as title,
             octet_length(coalesce(to_jsonb(m)->>'body', '')) as bytes,
             encode(sha256(convert_to(coalesce(to_jsonb(m)->>'body', ''), 'UTF8')), 'hex') as sha,
             coalesce((to_jsonb(m)->>'is_sensitive')::boolean, false) as sens,
             coalesce((to_jsonb(m)->>'created_at')::timestamptz, now()) as ord,
             case when (row_number() over w) = 1 then null else first_value(m.id) over w end as first_id,
             (row_number() over w) - 1 as dups
        from public.materials m
      window w as (partition by encode(sha256(convert_to(coalesce(to_jsonb(m)->>'body', ''), 'UTF8')), 'hex')
                   order by m.id)
    ) x;

  -- 环三：敏感对象清单（备份含真实内容，导出仍遮蔽）
  select count(*), coalesce(jsonb_agg(b.id), '[]'::jsonb)
    into v_sens_blk, v_blk_ids
    from public.blocks b
   where coalesce((to_jsonb(b)->>'is_sensitive')::boolean, false);
  v_masked := v_sens_blk;

  select count(*), coalesce(jsonb_agg(m.id), '[]'::jsonb)
    into v_sens_mat, v_mat_ids
    from public.materials m
   where coalesce((to_jsonb(m)->>'is_sensitive')::boolean, false);

  v_manifest := jsonb_build_object(
    'schema',      'zf.backup/1',
    'at',          v_at,
    'bytes',       v_bytes,
    'payloadSha256', v_payload_sha,
    'tables',      v_tables,
    'attachments', jsonb_build_object(
                     'list', v_att,
                     'count', jsonb_array_length(v_att),
                     'deduped', coalesce((select sum((e->>'duplicates')::int) from jsonb_array_elements(v_att) e), 0),
                     'storage', jsonb_build_object(
                         'scanned', false,
                         'reason', 'Storage 二进制附件不在 base 表内，本清单未扫描，不声明已覆盖'
                       )
                   ),
    'sensitive',   jsonb_build_object(
                     'maskedBlocks', v_sens_blk,
                     'sensitiveMaterials', v_sens_mat,
                     'blockIds', v_blk_ids,
                     'materialIds', v_mat_ids,
                     'note', '备份保留真实内容以便恢复；导出与 AI 出口仍按遮蔽规则过滤'
                   ),
    'notes', jsonb_build_array(
      '文本表 15 张全量（批次六的 10 张 + SQL #14 的面试 4 张 + SQL #17 的 project_results）',
      '逐表 sha256 可按 manifest.tables 单独复核；payloadSha256 可用 payload 原文复算',
      'events/batches 不入包（操作留痕与批次回执可按 batch id 单独撤销）'
    )
  );

  -- 备份即版本（环五）：先算 hash 再落库，避免 hash 里带上自身
  v_hash := encode(sha256(convert_to(v_payload::text || (v_manifest - 'backupHash')::text, 'UTF8')), 'hex');

  insert into public.versions(kind, label, is_milestone, payload, bytes)
    values ('auto', coalesce(nullif(btrim(coalesce(p_note, '')), ''), '备份包'), false, v_payload, v_bytes)
    returning id into v_id;

  update public.config set value = to_jsonb(v_at)        where key = 'last_backup_at';
  if not found then insert into public.config(key, value) values ('last_backup_at', to_jsonb(v_at)); end if;
  update public.config set value = to_jsonb(v_bytes)     where key = 'last_backup_bytes';
  if not found then insert into public.config(key, value) values ('last_backup_bytes', to_jsonb(v_bytes)); end if;

  return jsonb_build_object(
    'at',            v_at,
    'bytes',         v_bytes,
    'payload',       v_payload,
    'maskedBlocks',  v_masked,
    'manifest',      v_manifest || jsonb_build_object('backupHash', v_hash),
    'backupHash',    v_hash,
    'versionId',     v_id,
    'restorable',    true,
    'rings', jsonb_build_object(
      'coverage',    true,
      'manifest',    true,
      'attachments', true,
      'preview',     true,
      'versioned',   true
    )
  );
end $$;


--
-- Name: fn_backup_preview(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_backup_preview(p_backup jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_payload   jsonb;
  v_manifest  jsonb;
  v_tbl       jsonb;
  v_tables    jsonb := '[]'::jsonb;
  v_notes     jsonb := '[]'::jsonb;
  v_add int := 0; v_ow int := 0; v_skip int := 0; v_abn int := 0; v_only int := 0;
  v_a int; v_o int; v_s int; v_ab int; v_ab2 int; v_cur int; v_oc int;
  v_hash_ok boolean := true;
  v_expected text; v_actual text;
  v_keyexpr text;
  v_bkkey   text;
  t text; e jsonb;
begin
  if p_backup is null then raise exception '预检失败：备份内容为空'; end if;
  if jsonb_typeof(p_backup) <> 'object' then raise exception '预检失败：备份必须是 JSON 对象'; end if;

  if p_backup ? 'payload' then
    v_payload  := p_backup->'payload';
    v_manifest := p_backup->'manifest';
  else
    v_payload  := p_backup;
    v_manifest := null;
  end if;
  if v_payload is null or jsonb_typeof(v_payload) <> 'object' then
    raise exception '预检失败：缺少 payload（既不是备份包对象也不是快照载荷）';
  end if;

  -- 整包 hash 复核
  if v_manifest is not null and v_manifest ? 'payloadSha256' then
    v_actual   := encode(sha256(convert_to(v_payload::text, 'UTF8')), 'hex');
    v_expected := lower(coalesce(v_manifest->>'payloadSha256', ''));
    if v_expected <> '' and v_expected <> v_actual then
      v_hash_ok := false;
      v_notes := v_notes || jsonb_build_array('清单 payloadSha256 与内容不符：清单 ' || left(v_expected, 12) || ' / 实际 ' || left(v_actual, 12));
    end if;
  end if;
  if v_manifest is not null and v_manifest ? 'backupHash' and v_manifest ? 'tables' then
    v_expected := lower(coalesce(v_manifest->>'backupHash', ''));
    v_actual   := encode(sha256(convert_to(v_payload::text || (v_manifest - 'backupHash')::text, 'UTF8')), 'hex');
    if v_expected <> '' and v_expected <> v_actual then
      v_hash_ok := false;
      v_notes := v_notes || jsonb_build_array('清单 backupHash 与整包不符：清单 ' || left(v_expected, 12) || ' / 实际 ' || left(v_actual, 12));
    end if;
  end if;

  foreach t in array array['modules','nodes','blocks','relations','pending_links',
                           'pending_items','materials','projects','project_results','interviews','snapshots',
                           'interview_sessions','interview_questions','interview_answers',
                           'interview_object_tags'] loop
    v_tbl := case when jsonb_typeof(v_payload->t) = 'array' then v_payload->t else '[]'::jsonb end;

    v_keyexpr := case t
      when 'interview_object_tags'
        then '(x.object_type || ''|'' || x.object_id::text || ''|'' || x.tag_id::text)'
      else 'x.id::text' end;
    v_bkkey := case t
      when 'interview_object_tags'
        then '((b.e->>''object_type'') || ''|'' || (b.e->>''object_id'') || ''|'' || (b.e->>''tag_id''))'
      else 'b.e->>''id''' end;

    execute 'drop table if exists _zf_cur';
    execute 'drop table if exists _zf_bk';
    execute format('create temp table _zf_cur as select %s as k, to_jsonb(x) as row from public.%I x', v_keyexpr, t);
    execute format('create temp table _zf_bk as select %s as k, b.e as row from jsonb_array_elements($1) b(e)', v_bkkey)
      using v_tbl;

    execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from _zf_cur c where c.k = b.k)' into v_a;
    execute 'select count(*) from _zf_bk b join _zf_cur c on c.k = b.k where b.row is distinct from c.row' into v_o;
    execute 'select count(*) from _zf_bk b join _zf_cur c on c.k = b.k where b.row = c.row' into v_s;
    execute 'select count(*) from _zf_bk b where b.k is null' into v_ab;
    execute 'select count(*) from _zf_cur c where c.k not in (select b.k from _zf_bk b where b.k is not null)' into v_oc;
    execute format('select count(*) from public.%I', t) into v_cur;

    -- 逐表清单校验
    if v_manifest is not null and jsonb_typeof(v_manifest->'tables') = 'array' then
      select tb into e from jsonb_array_elements(v_manifest->'tables') tb where tb->>'table' = t limit 1;
      if e is not null then
        if coalesce((e->>'rows')::int, -1) <> jsonb_array_length(v_tbl) then
          v_hash_ok := false; v_ab := v_ab + 1;
          v_notes := v_notes || jsonb_build_array('清单 ' || t || ' 行数不符：清单 ' || (e->>'rows') || ' / 实际 ' || jsonb_array_length(v_tbl)::text);
        end if;
        if lower(coalesce(e->>'sha256', '')) <> encode(sha256(convert_to(v_tbl::text, 'UTF8')), 'hex') then
          v_hash_ok := false; v_ab := v_ab + 1;
          v_notes := v_notes || jsonb_build_array('清单 ' || t || ' sha256 不符');
        end if;
      end if;
    end if;

    -- 表内引用完整性（备份行落到当前库时会违反外键的情形）
    if t = 'nodes' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.modules m where m.id::text = b.row->>''module_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('nodes 有 ' || v_ab2 || ' 行上级模块不存在，无法安全落库');
      end if;
    elsif t = 'blocks' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.nodes n where n.id::text = b.row->>''node_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('blocks 有 ' || v_ab2 || ' 行所属节点不存在，无法安全落库');
      end if;
    elsif t = 'interview_questions' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.interview_sessions s where s.id::text = b.row->>''session_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('interview_questions 有 ' || v_ab2 || ' 行所属场次不存在，无法安全落库');
      end if;
    elsif t = 'interview_answers' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.interview_questions q where q.id::text = b.row->>''question_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('interview_answers 有 ' || v_ab2 || ' 行所属问题不存在，无法安全落库');
      end if;
    elsif t = 'interview_object_tags' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.tags g where g.id::text = b.row->>''tag_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('interview_object_tags 有 ' || v_ab2 || ' 行标签不存在，无法安全落库');
      end if;
    elsif t = 'project_results' then
      execute 'select count(*) from _zf_bk b where b.k is not null and not exists (select 1 from public.projects p where p.id::text = b.row->>''project_id'')' into v_ab2;
      if coalesce(v_ab2, 0) > 0 then
        v_ab := v_ab + v_ab2;
        v_notes := v_notes || jsonb_build_array('project_results 有 ' || v_ab2 || ' 行所属项目不存在，无法安全落库');
      end if;
    end if;

    v_add := v_add + v_a; v_ow := v_ow + v_o; v_skip := v_skip + v_s; v_abn := v_abn + v_ab; v_only := v_only + v_oc;
    v_tables := v_tables || jsonb_build_object('table', t, 'current', v_cur,
      'backup', jsonb_array_length(v_tbl), 'add', v_a, 'overwrite', v_o, 'skip', v_s,
      'onlyCurrent', v_oc, 'abnormal', v_ab);
  end loop;

  if v_only > 0 then
    v_notes := v_notes || jsonb_build_array(
      '备份比当前库少 ' || v_only || ' 行（onlyCurrent）：恢复是叠加式、不删除，这些行会保留下来，请核对是否漏备份');
  end if;

  return jsonb_build_object(
    'add', v_add, 'overwrite', v_ow, 'skip', v_skip, 'abnormal', v_abn, 'onlyCurrent', v_only,
    'tables', v_tables,
    'hashOk', v_hash_ok,
    'restorable', (v_hash_ok and v_abn = 0),
    'blockedReason', case
        when not v_hash_ok then '清单与备份内容不符（哈希或行数不一致），按约定拒绝写入'
        when v_abn > 0 then '存在 ' || v_abn || ' 行无法安全落库（缺 id / 上级不存在 / 清单不符），拒绝整包写入'
        else null end,
    'notes', v_notes
  );
end $_$;


--
-- Name: fn_batch_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_batch_delete(p_batch uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare b_row public.batches; v_nodes int;
begin
  if p_batch is null then
    raise exception '批次 id 不能为空';
  end if;

  select * into b_row from public.batches where id = p_batch;

  if b_row.id is null then
    return jsonb_build_object('id', p_batch, 'deleted', false,
                              'reason', '批次不存在或已删除');
  end if;

  v_nodes := coalesce(array_length(b_row.created_node_ids, 1), 0);

  -- 未撤销且还挂着新建节点的批次不许直接删，否则节点会变成孤儿
  if b_row.undone_at is null and v_nodes > 0 then
    raise exception '该批次尚未撤销（还挂着 % 个新建节点），请先调用 fn_batch_undo 再删除', v_nodes;
  end if;

  delete from public.batches where id = p_batch;

  insert into public.events(object_type, object_id, action, detail)
    values ('batch', p_batch, 'delete',
            jsonb_build_object('created', coalesce((b_row.receipt ->> 'created')::int, 0),
                               'updated', coalesce((b_row.receipt ->> 'updated')::int, 0),
                               'skipped', coalesce((b_row.receipt ->> 'skipped')::int, 0),
                               'undo', b_row.undone_at is not null,
                               'createdAt', b_row.created_at));

  return jsonb_build_object('id', p_batch, 'deleted', true,
                            'undo', b_row.undone_at is not null, 'nodes', v_nodes);
end $$;


--
-- Name: fn_batch_list(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_batch_list(p_limit integer DEFAULT 30) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'created_at', b.created_at, 'source_digest', b.source_digest,
               'file_summary', b.file_summary, 'receipt', b.receipt, 'undone_at', b.undone_at,
               'template_version', b.template_version)
             order by b.created_at desc)
      from (select * from batches order by created_at desc limit greatest(coalesce(p_limit, 30), 1)) b), '[]'::jsonb)
  );
$$;


--
-- Name: fn_batch_template_set(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_batch_template_set(p_batch uuid, p_version text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_old public.batches; v text; v_eid uuid;
begin
  select * into v_old from public.batches where id = p_batch;
  if v_old.id is null then raise exception '批次不存在: %', p_batch; end if;

  v := btrim(coalesce(p_version, ''));
  if v <> '' and v !~ '^v[0-9]+(\.[0-9]+)*$' then
    raise exception '模板版本格式非法: %（示例 v1 / v1.2）', p_version;
  end if;
  v := nullif(v, '');

  update public.batches
     set template_version = v,
         receipt = coalesce(receipt, '{}'::jsonb)
                   || jsonb_build_object('template_version', v, 'templateVersion', v)
   where id = p_batch;

  insert into public.events(object_type, object_id, action, detail)
  values ('batches', p_batch, 'batch_template_set',
          jsonb_build_object('field', 'template_version', 'old', v_old.template_version, 'new', v,
                             'via', 'fn_batch_template_set'))
  returning id into v_eid;

  return jsonb_build_object('ok', true, 'id', p_batch, 'templateVersion', v);
end $_$;


--
-- Name: fn_batch_undo(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_batch_undo(p_batch uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_b public.batches;
  e jsonb;
  v_block uuid; v_nid uuid; v_cur_hash text; v_cur_content text;
  v_oldc text; v_oldh text; v_valid boolean;
  v_restored int := 0; v_rewound int := 0; v_skipped int := 0; v_missing int := 0;
  v_rel int := 0; v_node int := 0; v_mod int := 0; v_t uuid;
begin
  select * into v_b from public.batches where id = p_batch;
  if v_b.id is null then raise exception '批次不存在: %', p_batch; end if;
  if (v_b.receipt ? 'undoneAt') then
    return jsonb_build_object('batchId', p_batch, 'undone', false, 'alreadyUndone', true,
      'restoredBlocks', 0, 'rewoundBlocks', 0, 'skippedEntries', 0,
      'trashedNodes', 0, 'archivedModules', 0, 'deletedRelations', 0);
  end if;

  for e in select * from jsonb_array_elements(coalesce(v_b.updated_blocks, '[]'::jsonb)) loop
    if coalesce((e->>'skipped')::boolean, false) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_block := nullif(e->>'blockId','')::uuid;
    if v_block is null then continue; end if;
    if not exists (select 1 from public.blocks where id = v_block) then
      v_missing := v_missing + 1;
      continue;
    end if;

    if coalesce((e->>'existed')::boolean, false) then
      v_oldc := e->>'oldContent';
      v_oldh := e->>'oldHash';
      v_valid := coalesce((e->>'oldHashValid')::boolean, true);
      select content_hash, content into v_cur_hash, v_cur_content
        from public.blocks where id = v_block;
      perform public.fn_block_hash_ledger_add(v_block, null, v_cur_hash, v_oldh,
                                              v_cur_content, 'batch_undo', p_batch);
      update public.blocks
         set content = coalesce(v_oldc, content),
             content_hash_prev = v_cur_hash,
             content_hash = v_oldh,
             content_hash_invalidated_at = case when v_valid then null else now() end,
             updated_at = now()
       where id = v_block;
      v_restored := v_restored + 1;
    else
      insert into public.blocks_trash(block_id, node_id, type, title, content, is_sensitive,
                                      sort_index, reason, payload)
        select b.id, b.node_id, b.type, b.title, b.content, coalesce(b.is_sensitive, false),
               b.sort_index, 'batch_undo', to_jsonb(b)
          from public.blocks b where b.id = v_block
        returning id into v_t;
      if v_t is not null then
        delete from public.blocks where id = v_block;
        v_rewound := v_rewound + 1;
      end if;
    end if;
  end loop;

  if coalesce(array_length(v_b.created_relation_ids, 1), 0) > 0 then
    delete from public.relations where id = any(v_b.created_relation_ids);
    get diagnostics v_rel = row_count;
  end if;

  if coalesce(array_length(v_b.created_node_ids, 1), 0) > 0 then
    for v_nid in select n.id from public.nodes n
                where n.id = any(v_b.created_node_ids) and n.deleted_at is null
    loop
      begin
        perform public.fn_node_trash(v_nid);
        v_node := v_node + 1;
      exception when others then
        null;  -- 已被手工删除/已在回收站：不阻断整批撤销
      end;
    end loop;
  end if;

  if coalesce(array_length(v_b.created_module_ids, 1), 0) > 0 then
    update public.modules set archived_at = now(), updated_at = now()
     where id = any(v_b.created_module_ids) and archived_at is null;
    get diagnostics v_mod = row_count;
  end if;

  update public.batches
     set receipt = coalesce(receipt, '{}'::jsonb) || jsonb_build_object('undoneAt', now())
   where id = p_batch;

  return jsonb_build_object('batchId', p_batch, 'undone', true, 'alreadyUndone', false,
    'restoredBlocks', v_restored, 'rewoundBlocks', v_rewound, 'skippedEntries', v_skipped,
    'missingBlocks', v_missing, 'trashedNodes', v_node,
    'archivedModules', v_mod, 'deletedRelations', v_rel);
end $$;


--
-- Name: fn_block_copy(uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_copy(p_block uuid, p_node uuid, p_sort integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_new uuid; v_src public.blocks;
begin
  select * into v_src from public.blocks where id = p_block;
  if v_src.id is null then raise exception '源区块不存在: %', p_block; end if;
  if not exists (select 1 from public.nodes n where n.id = p_node and n.deleted_at is null) then
    raise exception '目标节点不存在或已删除: %', p_node;
  end if;

  insert into public.blocks(node_id, type, title, content, content_hash, source_batch, sort_index, extra)
  values (p_node, v_src.type, v_src.title, v_src.content, v_src.content_hash, v_src.source_batch,
          coalesce(p_sort, (select coalesce(max(sort_index), -1) + 1 from public.blocks where node_id = p_node)),
          v_src.extra)
  returning id into v_new;

  return jsonb_build_object('id', v_new, 'from', p_block, 'node', p_node,
                            'extraKeys', coalesce((select count(*) from jsonb_object_keys(v_src.extra)), 0));
end $$;


--
-- Name: fn_block_create(uuid, text, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_create(p_node uuid, p_type text, p_title text, p_content text, p_sensitive boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_id uuid; v_label text;
begin
  if not exists (select 1 from nodes where id = p_node and deleted_at is null) then raise exception '节点不存在或已删除: %', p_node; end if;
  if coalesce(p_content,'') ~ '^[[:space:]]*$' then
    raise exception '区块内容不能为空：%', coalesce(nullif(btrim(coalesce(p_title,'')),''), p_type);
  end if;
  if coalesce(p_type,'') in ('原大纲','我的理解','易混淆','易混淆 / 对比','例子与案例','回答结论') then
    if exists (select 1 from blocks b
                where b.node_id = p_node
                  and (case when p_type in ('易混淆','易混淆 / 对比') then b.type in ('易混淆','易混淆 / 对比')
                            else b.type = p_type end)) then
      v_label := case when p_type in ('易混淆','易混淆 / 对比') then '易混淆 / 对比' else p_type end;
      raise exception '该类型仅支持一条：% 已有区块，请在原区块上继续编辑，不再新建第二条', v_label;
    end if;
  end if;
  insert into blocks(node_id,type,title,content,sort_index,is_sensitive)
  values (p_node,p_type,p_title,btrim(p_content),
          coalesce((select max(sort_index)+1 from blocks where node_id=p_node),0),coalesce(p_sensitive,false))
  returning id into v_id;
  if coalesce(p_type,'') = '待确认' then
    insert into pending_items(source_type,source_id,node_id,text) values ('block',v_id,p_node,btrim(p_content));
  end if;
  return jsonb_build_object('id',v_id,'nodeId',p_node,'isSensitive',coalesce(p_sensitive,false));
end $_$;


--
-- Name: fn_block_delete(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_delete(p_block uuid, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.blocks; v_trash uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select * into v_row from public.blocks where id = p_block;
  if v_row.id is null then raise exception '区块不存在'; end if;

  insert into public.blocks_trash(block_id, node_id, type, title, content, is_sensitive,
                                  sort_index, reason, payload)
  values (v_row.id, v_row.node_id, v_row.type, v_row.title, v_row.content,
          coalesce(v_row.is_sensitive, false), v_row.sort_index, 'delete', to_jsonb(v_row))
  returning id into v_trash;

  delete from public.blocks where id = p_block;

  update public.pending_items set resolved_at = now()
   where resolved_at is null and source_type = 'block'
     and (source_id = p_block or (source_id is null and node_id = v_row.node_id and text = v_row.content));

  perform public.fn_event_add('blocks', v_row.id, 'block_delete',
    jsonb_build_object('nodeId', v_row.node_id, 'type', v_row.type, 'trashId', v_trash));

  return jsonb_build_object('id', v_row.id, 'nodeId', v_row.node_id, 'deleted', true,
                            'trashId', v_trash, 'recoverableDays', 30);
end $$;


--
-- Name: fn_block_extra_clear(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_extra_clear(p_block uuid, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  if not exists (select 1 from public.blocks b where b.id = p_block) then
    raise exception '区块不存在: %', p_block;
  end if;
  update public.blocks set extra = null, updated_at = now() where id = p_block;
  return jsonb_build_object('id', p_block, 'keys', 0, 'extra', null);
end $$;


--
-- Name: fn_block_extra_set(uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_extra_set(p_block uuid, p_extra jsonb, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_k text; v_v jsonb; v_n int := 0;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  if not exists (select 1 from public.blocks b where b.id = p_block) then
    raise exception '区块不存在: %', p_block;
  end if;
  if p_extra is null then
    update public.blocks set extra = null, updated_at = now() where id = p_block;
    return jsonb_build_object('id', p_block, 'keys', 0, 'extra', null);
  end if;
  if jsonb_typeof(p_extra) <> 'object' then
    raise exception '属性必须是 {"名":"值"} 形式的对象，收到 %', jsonb_typeof(p_extra);
  end if;

  for v_k, v_v in select key, value from jsonb_each(p_extra) loop
    v_n := v_n + 1;
    if length(btrim(v_k)) = 0 or length(v_k) > 40 then
      raise exception '属性名长度必须在 1–40 字之间: %', v_k;
    end if;
    if jsonb_typeof(v_v) not in ('string','number','boolean','null') then
      raise exception '属性「%」的值必须是字符串/数字/布尔/null，不接受 %', v_k, jsonb_typeof(v_v);
    end if;
  end loop;

  if v_n > 32 then
    raise exception '单个区块最多 32 条属性，收到 % 条', v_n;
  end if;

  update public.blocks set extra = p_extra, updated_at = now() where id = p_block;
  return jsonb_build_object('id', p_block, 'keys', v_n, 'extra', p_extra);
end $$;


--
-- Name: fn_block_hash_history(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_hash_history(p_block uuid, p_limit integer DEFAULT 20) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', h.id, 'kind', h.kind,
           'oldContentHash', h.old_content_hash,
           'newContentHash', h.new_content_hash,
           'hasOldContent', (h.old_content is not null),
           'batchId', h.batch_id, 'createdAt', h.created_at)
         order by h.created_at desc), '[]'::jsonb)
    from (select * from public.content_hash_ledger
           where block_id = p_block
           order by created_at desc
           limit greatest(coalesce(p_limit, 20), 1)) h;
$$;


--
-- Name: fn_block_hash_ledger_add(uuid, uuid, text, text, text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_hash_ledger_add(p_block uuid, p_node uuid, p_old_hash text, p_new_hash text, p_old_content text, p_kind text DEFAULT 'manual_save'::text, p_batch uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid;
begin
  insert into public.content_hash_ledger(block_id, node_id, old_content_hash, new_content_hash,
                                         old_content, kind, batch_id)
  values (p_block, p_node, p_old_hash, p_new_hash, p_old_content,
          coalesce(nullif(btrim(p_kind), ''), 'manual_save'), p_batch)
  returning id into v_id;
  return v_id;
end $$;


--
-- Name: fn_block_hash_restore(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_hash_restore(p_block uuid, p_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_led public.content_hash_ledger; v_cur public.blocks;
begin
  if coalesce(btrim(p_hash), '') = '' then
    raise exception '要恢复的指纹不能为空';
  end if;
  select * into v_cur from public.blocks where id = p_block;
  if v_cur.id is null then raise exception '区块不存在: %', p_block; end if;

  select * into v_led from public.content_hash_ledger
   where block_id = p_block and old_content_hash = p_hash and old_content is not null
   order by created_at desc limit 1;
  if v_led.id is null then
    raise exception '指纹 % 不在该区块的内容账本里，无法恢复（拒绝伪造历史）', p_hash;
  end if;

  if v_led.old_content = v_cur.content
     and coalesce(v_cur.content_hash, '') = p_hash
     and v_cur.content_hash_invalidated_at is null then
    return jsonb_build_object('id', p_block, 'restored', false, 'alreadyCurrent', true,
                              'contentHash', p_hash, 'ledgerId', v_led.id);
  end if;

  perform public.fn_block_hash_ledger_add(p_block, v_cur.node_id, v_cur.content_hash, p_hash,
                                          v_cur.content, 'hash_restore', v_led.batch_id);

  update public.blocks
     set content = v_led.old_content,
         content_hash_prev = v_cur.content_hash,
         content_hash = p_hash,
         content_hash_invalidated_at = null,
         updated_at = now()
   where id = p_block;

  perform public.fn_event_add('blocks', p_block, 'block_hash_restore',
    jsonb_build_object('contentHash', p_hash, 'ledgerId', v_led.id));

  return jsonb_build_object('id', p_block, 'restored', true,
                            'contentHash', p_hash, 'ledgerId', v_led.id,
                            'previousContentHash', v_cur.content_hash);
end $$;


--
-- Name: fn_block_import_is_duplicate(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_import_is_duplicate(p_block uuid, p_content text, p_hash text) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_content text; v_hash text; v_inv timestamptz; v_frag text; v_body text;
begin
  if p_block is null then return false; end if;

  select b.content, b.content_hash, b.content_hash_invalidated_at
    into v_content, v_hash, v_inv
    from public.blocks b where b.id = p_block;
  if not found then return false; end if;

  v_frag := btrim(coalesce(p_content, ''));
  if v_frag = '' then return false; end if;
  v_body := btrim(coalesce(v_content, ''));

  -- ① 指纹仍有效且一致 ⇒ 该片段确实已导入过（幂等命中）
  if v_inv is null and v_hash is not null and p_hash is not null and v_hash = p_hash then
    return true;
  end if;
  -- ② 正文整段相同
  if v_body = v_frag then return true; end if;
  -- ③ 正文里已含该片段（append 语义下的重复）。手动改写常把内容留在中间，
  --    只看「尾部相等」会漏判成重复 → 再追加一遍，所以用包含判定；
  --    但片段过短（<8 字符）容易误命中，宁可不判重也不吞内容。
  if length(v_frag) >= 8 and strpos(v_body, v_frag) > 0 then
    return true;
  end if;
  return false;
end $$;


--
-- Name: fn_block_items_set(uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_items_set(p_block uuid, p_items jsonb, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_exists boolean; v_item jsonb; v_keys text[] := array[]::text[]; v_key text;
  v_n int := 0; v_id uuid; v_nid uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select true, b.node_id into v_exists, v_nid from public.blocks b where b.id = p_block;
  if v_exists is null then raise exception '区块不存在: %', p_block; end if;

  p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'items 必须是数组（收到 %）', jsonb_typeof(p_items);
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception '问答对单块最多 100 条（收到 %）', jsonb_array_length(p_items);
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception '第 % 条不是对象', v_n;
    end if;
    v_key := btrim(coalesce(v_item->>'item_key', ''));
    if v_key = '' then raise exception '第 % 条缺 item_key', v_n; end if;
    if v_key = any (v_keys) then raise exception 'item_key 重复: %', v_key; end if;
    v_keys := v_keys || v_key;
    if btrim(coalesce(v_item->>'question', '')) = '' then
      raise exception '第 % 条（%）缺 question', v_n, v_key;
    end if;
    if btrim(coalesce(v_item->>'answer', '')) = '' then
      raise exception '第 % 条（%）缺 answer', v_n, v_key;
    end if;
    if v_item ? 'card_enabled' and jsonb_typeof(v_item->'card_enabled') <> 'boolean' then
      raise exception '第 % 条（%）card_enabled 必须是布尔（默认 false）', v_n, v_key;
    end if;
    if v_item ? 'answer_ref' and jsonb_typeof(v_item->'answer_ref') <> 'string' then
      raise exception '第 % 条（%）answer_ref 必须是字符串', v_n, v_key;
    end if;
  end loop;

  update public.blocks b set items = p_items, updated_at = now() where b.id = p_block
    returning b.id into v_id;

  return jsonb_build_object('id', v_id, 'nodeId', v_nid, 'count', v_n,
                            'keys', to_jsonb(v_keys));
end $$;


--
-- Name: fn_block_move(uuid, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_move(p_block uuid, p_dir integer, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.blocks; v_other public.blocks; v_pos int;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  if p_dir is null or p_dir not in (-1, 1) then
    raise exception '移动方向必须是 ±1（上移 -1 / 下移 +1），收到 %', coalesce(p_dir::text, 'NULL');
  end if;
  select * into v_row from public.blocks where id = p_block;
  if v_row.id is null then raise exception '区块不存在: %', p_block; end if;

  -- 历史数据 sort_index 可能重复（手工导入常见），先按稳定顺序归一为 10,20,30…，再按 ±10 找邻居
  with ranked as (
    select id, row_number() over (order by sort_index, updated_at, id) as rn
      from public.blocks where node_id = v_row.node_id
  )
  update public.blocks b set sort_index = r.rn * 10
    from ranked r where b.id = r.id;

  select sort_index into v_pos from public.blocks where id = p_block;
  select * into v_other from public.blocks
   where node_id = v_row.node_id and sort_index = v_pos + p_dir * 10;

  if v_other.id is null then
    return jsonb_build_object('id', p_block, 'moved', false, 'atBoundary', true,
      'position', case when p_dir < 0 then 'top' else 'bottom' end, 'sortIndex', v_pos);
  end if;

  update public.blocks
     set sort_index = case when id = p_block then v_other.sort_index else v_pos end
   where id in (p_block, v_other.id);

  perform public.fn_event_add('blocks', p_block, 'block_move',
    jsonb_build_object('direction', case when p_dir < 0 then 'up' else 'down' end,
                       'from', v_pos, 'to', v_other.sort_index, 'swappedWith', v_other.id));

  select sort_index into v_pos from public.blocks where id = p_block;
  return jsonb_build_object('id', p_block, 'moved', true, 'atBoundary', false,
                            'sortIndex', v_pos, 'swappedWith', v_other.id);
end $$;


--
-- Name: fn_block_purge(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_purge(p_block uuid, p_confirm text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_node_id  uuid;
  v_title    text;
  v_block_n  int := 0;
  v_trash_n  int := 0;
  v_event_id uuid;
begin
  if p_confirm is distinct from 'PURGE' then
    raise exception '确认参数不正确：p_confirm 必须为 PURGE（本次传入 %）', coalesce(p_confirm, '空');
  end if;

  select node_id, title into v_node_id, v_title
    from public.blocks where id = p_block;

  if v_node_id is not null then
    if not exists (select 1 from public.nodes where id = v_node_id and deleted_at is not null) then
      raise exception '只能物理清理软删对象：区块「%」所在节点仍在正式区，请先用 fn_block_delete 软删',
                      coalesce(v_title, p_block::text);
    end if;
    delete from public.blocks where id = p_block;
    get diagnostics v_block_n = row_count;
  end if;

  delete from public.blocks_trash where block_id = p_block;
  get diagnostics v_trash_n = row_count;

  if v_block_n = 0 and v_trash_n = 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'id', p_block);
  end if;

  insert into public.events(object_type, object_id, action, detail)
  values ('block', p_block, 'purge',
          jsonb_build_object('nodeId', v_node_id, 'title', v_title,
                             'blocksPurged', v_block_n, 'blocksTrashPurged', v_trash_n,
                             'confirm', p_confirm, 'via', 'fn_block_purge', 'at', now()))
  returning id into v_event_id;

  return jsonb_build_object('ok', true, 'id', p_block,
                            'blocksPurged', v_block_n, 'blocksTrashPurged', v_trash_n,
                            'eventId', v_event_id);
end $$;


--
-- Name: fn_block_relocate(uuid, uuid, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_relocate(p_block uuid, p_node uuid, p_sort integer DEFAULT NULL::integer, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_from uuid; v_keys int;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select node_id into v_from from public.blocks where id = p_block;
  if v_from is null then raise exception '区块不存在: %', p_block; end if;
  if not exists (select 1 from public.nodes n where n.id = p_node and n.deleted_at is null) then
    raise exception '目标节点不存在或已删除: %', p_node;
  end if;

  update public.blocks
     set node_id = p_node,
         sort_index = coalesce(p_sort, (select coalesce(max(sort_index), -1) + 1
                                          from public.blocks where node_id = p_node and id <> p_block)),
         updated_at = now()
   where id = p_block;

  select coalesce((select count(*) from jsonb_object_keys(extra)), 0) into v_keys
    from public.blocks where id = p_block;

  return jsonb_build_object('id', p_block, 'from', v_from, 'node', p_node, 'extraKeys', v_keys);
end $$;


--
-- Name: fn_block_rename(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_rename(p_block uuid, p_title text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old public.blocks; v_new public.blocks;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select * into v_old from public.blocks where id = p_block;
  if v_old.id is null then raise exception '区块不存在'; end if;
  if btrim(coalesce(p_title, '')) = '' then raise exception '区块标题不能为空'; end if;
  update public.blocks set title = btrim(p_title), updated_at = now()
   where id = p_block returning * into v_new;
  perform public.fn_event_add('blocks', p_block, 'block_rename',
    jsonb_build_object('old', v_old.title, 'new', v_new.title));
  return jsonb_build_object('id', v_new.id, 'title', v_new.title, 'updatedAt', v_new.updated_at);
end $$;


--
-- Name: fn_block_render_mode_set(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_render_mode_set(p_block uuid, p_mode text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_mode text := lower(btrim(coalesce(p_mode, ''))); v_sens boolean := false;
        v_nid uuid; v_id uuid; v_has_col boolean;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  if v_mode not in ('link', 'summary', 'full') then
    raise exception '引用形态只接受 link / summary / full（收到 %）', coalesce(p_mode, 'null');
  end if;

  select b.node_id into v_nid from public.blocks b where b.id = p_block;
  if v_nid is null then raise exception '区块不存在: %', p_block; end if;

  select exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'blocks' and column_name = 'is_sensitive')
    into v_has_col;
  if v_has_col then
    execute 'select coalesce(is_sensitive, false) from public.blocks where id = $1' into v_sens using p_block;
  end if;

  if v_sens and v_mode = 'full' then
    raise exception '敏感区块不提供「嵌入全文」，只可用跳转或嵌入摘要';
  end if;

  update public.blocks b set render_mode = v_mode, updated_at = now()
   where b.id = p_block returning b.id into v_id;

  return jsonb_build_object('id', v_id, 'nodeId', v_nid, 'renderMode', v_mode,
                            'sensitive', v_sens);
end $_$;


--
-- Name: fn_block_restore(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_restore(p_trash uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare t public.blocks_trash;
begin
  select * into t from public.blocks_trash where id = p_trash;
  if t.id is null then raise exception '回收站记录不存在'; end if;
  if exists (select 1 from public.blocks where id = t.block_id) then
    raise exception '该区块已存在，不能重复恢复';
  end if;
  if not exists (select 1 from public.nodes where id = t.node_id) then
    raise exception '原节点已删除：请先在节点回收站恢复节点，再恢复该区块';
  end if;
  if coalesce(t.reason, '') = 'merged' then
    raise exception '该区块已被合并进另一条来源区块（merged_into=%），不再单独恢复', coalesce(t.merged_into::text, '—');
  end if;

  insert into public.blocks
  select * from jsonb_populate_record(null::public.blocks, t.payload);

  delete from public.blocks_trash where id = p_trash;
  perform public.fn_event_add('blocks', t.block_id, 'block_restore',
    jsonb_build_object('nodeId', t.node_id, 'type', t.type, 'trashId', p_trash));

  return jsonb_build_object('id', t.block_id, 'nodeId', t.node_id, 'restored', true);
end $$;


--
-- Name: fn_block_reveal(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_reveal(p_block uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_block_save(uuid, text, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_save(p_block uuid, p_content text, p_content_hash text DEFAULT NULL::text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_row public.blocks; v_new text; v_changed boolean; v_inv boolean;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  if coalesce(p_content, '') ~ '^[[:space:]]*$' then
    raise exception '区块内容不能为空：已取消本次保存。请补内容；确需清空请用「删除区块」，删除后 30 天内可在回收站找回';
  end if;

  select * into v_row from public.blocks where id = p_block;
  if v_row.id is null then raise exception '区块不存在: %', p_block; end if;

  v_new := btrim(p_content);
  v_changed := (v_new is distinct from coalesce(v_row.content, ''));

  -- 内容与指纹都没变：不写库（避免无意义失效与账本膨胀）
  if not v_changed and (p_content_hash is not distinct from v_row.content_hash) then
    return jsonb_build_object('id', p_block, 'updatedAt', v_row.updated_at,
      'contentChanged', false, 'oldContentHash', v_row.content_hash, 'hashInvalidated', false);
  end if;

  if v_changed then
    perform public.fn_block_hash_ledger_add(p_block, v_row.node_id, v_row.content_hash,
      p_content_hash, v_row.content, 'manual_save', null);
  end if;

  -- 手动保存传 null ⇒ 旧指纹失效；显式传新指纹 ⇒ 视为可信写入（清失效态）
  v_inv := (p_content_hash is null);

  update public.blocks
     set content      = v_new,
         content_hash_prev = case when v_changed or p_content_hash is distinct from v_row.content_hash
                                  then v_row.content_hash else content_hash_prev end,
         content_hash = p_content_hash,
         content_hash_invalidated_at = case when v_inv then now() else null end,
         updated_at   = now()
   where id = p_block;

  return jsonb_build_object('id', p_block, 'updatedAt', now(),
    'contentChanged', v_changed,
    'oldContentHash', v_row.content_hash,
    'newContentHash', p_content_hash,
    'hashInvalidated', v_inv);
end $_$;


--
-- Name: fn_block_set_sensitive(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_set_sensitive(p_block uuid, p_sensitive boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update blocks set is_sensitive = coalesce(p_sensitive, false), updated_at = now()
   where id = p_block;
  if not found then raise exception '区块不存在: %', p_block; end if;
  return jsonb_build_object('id', p_block, 'isSensitive', coalesce(p_sensitive, false));
end;
$$;


--
-- Name: fn_block_source_anchor_set(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_source_anchor_set(p_block uuid, p_anchor text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_anchor text := nullif(btrim(coalesce(p_anchor, '')), ''); v_nid uuid; v_id uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select b.node_id into v_nid from public.blocks b where b.id = p_block;
  if v_nid is null then raise exception '区块不存在: %', p_block; end if;
  if v_anchor is not null and char_length(v_anchor) > 200 then
    raise exception 'source_anchor 最长 200 字（收到 % 字）', char_length(v_anchor);
  end if;

  update public.blocks b set source_anchor = v_anchor, updated_at = now()
   where b.id = p_block returning b.id into v_id;

  return jsonb_build_object('id', v_id, 'nodeId', v_nid, 'sourceAnchor', v_anchor);
end $$;


--
-- Name: fn_block_source_page_set(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_source_page_set(p_block uuid, p_page text DEFAULT NULL::text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old public.blocks; v_new_page text; v_mute text; v_eid uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks t where t.id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select * into v_old from public.blocks where id = p_block;
  if v_old.id is null then raise exception '区块不存在: %', p_block; end if;

  v_new_page := nullif(btrim(coalesce(p_page, '')), '');

  v_mute := current_setting('app.silent_events', true);
  begin
    perform set_config('app.silent_events', 'on', true);
    update public.blocks
       set source_page = v_new_page
     where id = p_block;
  exception when others then
    perform set_config('app.silent_events', coalesce(v_mute, ''), true);
    raise;
  end;
  perform set_config('app.silent_events', coalesce(v_mute, ''), true);

  if v_old.source_page is distinct from v_new_page then
    insert into public.events(object_type, object_id, action, detail)
    values ('blocks', p_block, 'block_source_page',
            jsonb_build_object('field', 'source_page', 'old', v_old.source_page, 'new', v_new_page,
                               'nodeId', v_old.node_id, 'via', 'fn_block_source_page_set'))
    returning id into v_eid;
  end if;

  return jsonb_build_object('ok', true, 'id', p_block, 'sourcePage', v_new_page,
                            'nodeId', v_old.node_id, 'eventId', v_eid);
end $$;


--
-- Name: fn_block_source_set(uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_source_set(p_block uuid, p_patch jsonb, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.blocks;
  v_k text;
  v_allowed constant text[] := array['source_type','source_ref','source_time','source_credibility'];
  v_max constant int[] := array[40, 500, 60, 40];
  v_i int;
  v_val text;
  v_new_type text; v_new_ref text; v_new_time text; v_new_cred text;
  v_changed text[] := '{}'::text[];
begin
  -- IT-09 乐观锁（SQL #20 同范式）：p_expect_rev 非空 → 锁行比对，不匹配回 {conflict, currentRev} 不写入
  if p_expect_rev is not null then
    if not exists (select 1 from public.blocks where id = p_block) then
      raise exception '区块不存在: %', p_block;
    end if;
    perform 1 from public.blocks where id = p_block and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_block, 'conflict', true, 'currentRev',
        (select rev from public.blocks where id = p_block));
    end if;
  end if;

  select * into v_row from public.blocks where id = p_block;
  if v_row.id is null then raise exception '区块不存在: %', p_block; end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception '来源补丁必须是 JSON 对象，允许键: %', array_to_string(v_allowed, '/');
  end if;

  -- 白名单 + 值类型 + 长度护栏
  for v_k in select k from jsonb_object_keys(p_patch) as k loop
    if not (v_k = any(v_allowed)) then
      raise exception '不允许的来源字段: %（允许 %）', v_k, array_to_string(v_allowed, '/');
    end if;
    if jsonb_typeof(p_patch -> v_k) not in ('string', 'null') then
      raise exception '来源字段「%」的值必须是字符串或 null，不接受 %', v_k, jsonb_typeof(p_patch -> v_k);
    end if;
    v_i := array_position(v_allowed, v_k);
    v_val := nullif(btrim(coalesce(p_patch ->> v_k, '')), '');
    if v_val is not null and length(v_val) > v_max[v_i] then
      raise exception '来源字段「%」最长 % 字，收到 % 字', v_k, v_max[v_i], length(v_val);
    end if;
  end loop;

  -- 缺键保持原值；键在则按归一值覆盖（空串/null → null，四字段独立可选）
  v_new_type := case when p_patch ? 'source_type'        then nullif(btrim(coalesce(p_patch ->> 'source_type','')), '')        else v_row.source_type end;
  v_new_ref  := case when p_patch ? 'source_ref'         then nullif(btrim(coalesce(p_patch ->> 'source_ref','')), '')         else v_row.source_ref end;
  v_new_time := case when p_patch ? 'source_time'        then nullif(btrim(coalesce(p_patch ->> 'source_time','')), '')        else v_row.source_time end;
  v_new_cred := case when p_patch ? 'source_credibility' then nullif(btrim(coalesce(p_patch ->> 'source_credibility','')), '') else v_row.source_credibility end;

  if v_new_type is distinct from v_row.source_type        then v_changed := array_append(v_changed, 'source_type'); end if;
  if v_new_ref  is distinct from v_row.source_ref         then v_changed := array_append(v_changed, 'source_ref'); end if;
  if v_new_time is distinct from v_row.source_time        then v_changed := array_append(v_changed, 'source_time'); end if;
  if v_new_cred is distinct from v_row.source_credibility then v_changed := array_append(v_changed, 'source_credibility'); end if;

  -- 四字段全未变：不写库（避免无意义 rev/updated_at 膨胀）
  if coalesce(array_length(v_changed, 1), 0) = 0 then
    return jsonb_build_object('id', p_block, 'changed', '[]'::jsonb, 'rev', v_row.rev,
      'source', jsonb_build_object('source_type', v_row.source_type, 'source_ref', v_row.source_ref,
        'source_time', v_row.source_time, 'source_credibility', v_row.source_credibility));
  end if;

  update public.blocks
     set source_type = v_new_type, source_ref = v_new_ref,
         source_time = v_new_time, source_credibility = v_new_cred,
         updated_at = now()
   where id = p_block;

  return jsonb_build_object('id', p_block, 'changed', to_jsonb(v_changed),
    'rev', (select rev from public.blocks where id = p_block),
    'source', jsonb_build_object('source_type', v_new_type, 'source_ref', v_new_ref,
      'source_time', v_new_time, 'source_credibility', v_new_cred));
end $$;


--
-- Name: fn_block_trash_purge(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_trash_purge(p_trash uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_n int;
begin
  delete from public.blocks_trash where id = p_trash;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '回收站记录不存在'; end if;
  return jsonb_build_object('purged', v_n, 'trashId', p_trash);
end $$;


--
-- Name: fn_blocks_position_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_blocks_position_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_node uuid;
begin
  v_node := coalesce(new.node_id, old.node_id);
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.type = '位置说明' and new.type is distinct from '位置说明') then
    update public.nodes
       set position_note = (select nullif(btrim(b.content), '')
                              from public.blocks b
                             where b.node_id = v_node and b.type = '位置说明'
                             order by b.sort_index desc, b.updated_at desc limit 1)
     where id = v_node;
  elsif tg_op in ('INSERT', 'UPDATE') and new.type = '位置说明' then
    update public.nodes
       set position_note = nullif(btrim(new.content), '')
     where id = new.node_id;
  end if;
  return null;
end $$;


--
-- Name: fn_blocks_source_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_blocks_source_sync() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare v jsonb;
begin
  if new.type = '来源' then
    v := public.fn_source_parse(new.content);
    new.source_type        := coalesce(v->>'type', new.source_type);
    new.source_ref         := coalesce(v->>'ref',  new.source_ref);
    new.source_time        := coalesce(v->>'time', new.source_time);
    new.source_credibility := coalesce(nullif(btrim(coalesce(new.source_credibility, '')), ''),
                                       v->>'cred', '待核实');
  elsif old.type = '来源' and new.type is distinct from '来源' then
    new.source_type := null; new.source_ref := null;
    new.source_time := null; new.source_credibility := null;
  end if;
  return new;
end $$;


--
-- Name: fn_compliance_bad_keys(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_compliance_bad_keys(p jsonb) RETURNS text[]
    LANGUAGE plpgsql IMMUTABLE
    AS $$
declare
  v_out text[] := '{}';
  k text;
  v jsonb;
begin
  if p is null then return v_out; end if;
  if jsonb_typeof(p) = 'object' then
    for k, v in select e.key, e.value from jsonb_each(p) e loop
      if public.fn_compliance_is_scoring_key(k) then v_out := v_out || k; end if;
      v_out := v_out || public.fn_compliance_bad_keys(v);
    end loop;
  elsif jsonb_typeof(p) = 'array' then
    for v in select e.value from jsonb_array_elements(p) e loop
      v_out := v_out || public.fn_compliance_bad_keys(v);
    end loop;
  end if;
  return v_out;
end $$;


--
-- Name: fn_compliance_is_scoring_key(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_compliance_is_scoring_key(p_key text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $_$
  select coalesce(lower(btrim(p_key)), '') ~
           '^(score|scores|grade|grades|rating|ratings|rank|ranking|level|stars?|point|points|pass_rate|correct_rate|accuracy|percentile)$'
      or position('评分' in coalesce(p_key, '')) > 0
      or position('得分' in coalesce(p_key, '')) > 0
      or position('分数' in coalesce(p_key, '')) > 0
      or position('评级' in coalesce(p_key, '')) > 0
      or position('等级' in coalesce(p_key, '')) > 0
      or position('排行' in coalesce(p_key, '')) > 0
      or position('排名' in coalesce(p_key, '')) > 0
      or position('通过率' in coalesce(p_key, '')) > 0
      or position('正确率' in coalesce(p_key, '')) > 0;
$_$;


--
-- Name: FUNCTION fn_compliance_is_scoring_key(p_key text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_compliance_is_scoring_key(p_key text) IS 'M7-C01 判定器：列名或 JSON 键名是否属于评分/等级/排名类。注意标准答案列 standard_answer_id 不含 star 子串，不会被误判。';


--
-- Name: fn_compliance_no_scoring(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_compliance_no_scoring(p_payload jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_scope_tables text[];
  v_cols  int;
  v_hits  text[] := '{}';
  v_badk  text[] := '{}';
  v_tbl   text;
  v_col   text;
begin
  -- 范围：public 下 interview% 与 v_interview%（含历史遗留的 interviews 表，一并纳入）
  select coalesce(array_agg(distinct c.table_name order by c.table_name), '{}')
    into v_scope_tables
    from information_schema.columns c
   where c.table_schema = 'public'
     and (c.table_name like 'interview%' or c.table_name like 'v_interview%');

  select count(*) into v_cols
    from information_schema.columns c
   where c.table_schema = 'public'
     and (c.table_name like 'interview%' or c.table_name like 'v_interview%');

  for v_tbl, v_col in
    select c.table_name, c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and (c.table_name like 'interview%' or c.table_name like 'v_interview%')
       and public.fn_compliance_is_scoring_key(c.column_name)
     order by c.table_name, c.column_name
  loop
    v_hits := v_hits || (v_tbl || '.' || v_col);
  end loop;

  if p_payload is not null and jsonb_typeof(p_payload) in ('object', 'array') then
    v_badk := public.fn_compliance_bad_keys(p_payload);
  end if;

  return jsonb_build_object(
    'ok',              coalesce(array_length(v_hits, 1), 0) = 0
                       and coalesce(array_length(v_badk, 1), 0) = 0,
    'rule',            'M7-C01 面试库不出现评分/等级/排名',
    'scope',           'public 下 interview% 与 v_interview% 的表与视图',
    'tablesScanned',   to_jsonb(v_scope_tables),
    'columnsChecked',  v_cols,
    'forbiddenColumnHits', to_jsonb(v_hits),
    'payloadChecked',  p_payload is not null,
    'payloadHits',     to_jsonb(v_badk),
    'checkedAt',       now());
end $$;


--
-- Name: FUNCTION fn_compliance_no_scoring(p_payload jsonb); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_compliance_no_scoring(p_payload jsonb) IS 'M7-C01 质检入口。返回 ok/columnsChecked/forbiddenColumnHits；传 payload 时额外扫描 JSON 键名。质检可随时调用，不依赖补丁执行时刻。';


--
-- Name: fn_create_version(text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_create_version(p_kind text, p_label text DEFAULT NULL::text, p_milestone boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_event_add(text, uuid, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_event_add(p_object text, p_id uuid, p_action text, p_detail jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid;
begin
  if not public.fn_event_write_enabled(p_object) then
    return jsonb_build_object('skipped', true, 'reason', 'external_trigger_on_' || p_object);
  end if;
  insert into public.events(object_type, object_id, action, detail)
  values (p_object, p_id, p_action, coalesce(p_detail, '{}'::jsonb))
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;


--
-- Name: fn_event_write_enabled(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_event_write_enabled(p_table text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select not exists (
    select 1 from pg_trigger t
     where t.tgrelid = to_regclass('public.' || p_table)
       and not t.tgisinternal
       and t.tgenabled <> 'D'
       and t.tgname not like 'trg\_%\_event%'
       -- 本补丁自带的同步/事件触发器不算「外部已有」，否则会把自己也挡掉
       and coalesce((select p.proname from pg_proc p where p.oid = t.tgfoid), '')
           not in ('fn_blocks_source_sync','fn_blocks_position_sync','fn_relations_event')
       -- 只有函数体真正写 events 的触发器才算「外部事件写入」；
       -- 批次九 trg_tags_sync、批次七 trg_materials_type_fill 这类字典/类型补齐触发器不算
       and coalesce((select p.prosrc from pg_proc p where p.oid = t.tgfoid), '')
           ~* 'insert\s+into\s+(public\.)?events'
  );
$$;


--
-- Name: fn_events_muted(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_events_muted() RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select coalesce(current_setting('app.silent_events', true), 'off') = 'on';
$$;


--
-- Name: fn_events_prune_open(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_events_prune_open() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
declare
  v_keep int := 200;
  v_raw  text;
begin
  if NEW.action not in ('node_open', 'project_open', 'interview_open') then
    return null;
  end if;
  select trim(both '"' from value::text) into v_raw from public.config where key = 'event_retention';
  if v_raw ~ '^[0-9]+$' and v_raw::int > 0 then
    v_keep := v_raw::int;
  end if;
  delete from public.events
   where id in (
     select id from (
       select id, row_number() over (order by created_at desc, id desc) as rn
         from public.events
        where object_type = NEW.object_type
          and object_id is not distinct from NEW.object_id
          and action = NEW.action
     ) ranked
    where rn > v_keep
   );
  return null;
end;
$_$;


--
-- Name: fn_events_source_page_fill(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_events_source_page_fill() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if NEW.source_page is null or btrim(NEW.source_page) = '' then
    NEW.source_page := coalesce(
      nullif(btrim(NEW.detail->>'source_page'), ''),
      nullif(btrim(NEW.detail->>'route'), '')
    );
  end if;
  return NEW;
end;
$$;


--
-- Name: fn_export(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_export(p_opts jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_title_mask    constant text := '（敏感标题已屏蔽）';
  v_body_mask     constant text := '（敏感段落正文已由服务端屏蔽）';
  v_mat_body_mask constant text := '（敏感资料正文已由服务端屏蔽）';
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
        if v_b.is_sensitive and v_placeholder then
          -- 渲染占位 = 本次确实隐藏了一条
          v_masked_blocks := v_masked_blocks + 1;
          v_out := v_out || E'\n[' || v_title_mask || '] ' || v_body_mask;
        else
          -- 非敏感，或用户关掉了「排除敏感内容」→ 标题与正文原样导出
          v_out := v_out || E'\n[' || coalesce(v_b.title, v_b.type) || '] ' || coalesce(v_b.content, '');
        end if;
      end loop;
    end loop;
  end loop;

  if v_materials then
    v_out := v_out || E'\n\n## 资料库';
    for v_m in select * from materials order by created_at loop
      if v_m.is_sensitive and v_placeholder then
        v_masked_mats := v_masked_mats + 1;
        v_out := v_out || E'\n### ' || v_title_mask || E'\n' || v_mat_body_mask;
      else
        v_out := v_out || E'\n### ' || v_m.title || E'\n' || coalesce(v_m.body, '');
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'filename',        coalesce(v_name, '全库') || '.md',
    'content',         v_out,
    'lineCount',       coalesce(array_length(string_to_array(v_out, E'\n'), 1), 0),
    'maskedBlocks',    v_masked_blocks,
    'maskedMaterials', v_masked_mats,
    'placeholder',     v_placeholder);
end;
$$;


--
-- Name: fn_import_version_check(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_import_version_check(p_version text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_in int; v_cur text; v_cur_rank int;
begin
  v_in := public.fn_version_rank(coalesce(p_version, ''));
  if v_in is null then raise exception '导入包模板版本格式非法: %（示例 v1 / v1.2）', p_version; end if;
  v_cur := coalesce((select value #>> '{}' from public.config where key = 'template_version'), 'v1');
  v_cur_rank := coalesce(public.fn_version_rank(v_cur), 0);
  return jsonb_build_object(
    'current', v_cur, 'incoming', btrim(p_version), 'ok', v_in >= v_cur_rank,
    'action', case when v_in >= v_cur_rank then 'pass' else 'warn' end,
    'message', case when v_in >= v_cur_rank then '模板版本不低于当前库，可直接导入'
                    else '导入包模板版本低于当前库（' || v_cur || '），导入前请先核对字段差异' end);
end $$;


--
-- Name: fn_inbox_add(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_inbox_add(p_text text, p_source_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid; v_note text := nullif(btrim(coalesce(p_source_note, '')), '');
begin
  if coalesce(btrim(p_text), '') = '' then raise exception '内容不能为空'; end if;
  insert into public.pending_items(source_type, text, source_note)
    values ('inbox', btrim(p_text), v_note)
    returning id into v_id;
  perform public.fn_event_add('pending', v_id, 'inbox_add',
    jsonb_build_object('chars', length(btrim(p_text)), 'hasNote', v_note is not null));
  return jsonb_build_object('id', v_id, 'sourceType', 'inbox',
                            'note', v_note, 'hasNote', v_note is not null,
                            'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_inbox_list(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_inbox_list(p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'total', (select count(*)::int from public.v_pending_live where source_type = 'inbox'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'text', l.text, 'note', l.source_note, 'sourceNote', l.source_note,
        'createdAt', l.created_at) order by l.created_at desc)
      from (select * from public.v_pending_live where source_type = 'inbox'
             order by created_at desc limit greatest(coalesce(p_limit, 200), 1)) l), '[]'::jsonb));
$$;


--
-- Name: fn_interview_compare(text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_compare(p_tag text, p_cols integer DEFAULT 3, p_max integer DEFAULT 4) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_tag   public.tags;
  v_n     int;
  v_mode  text;
  v_cols  int;
  v_items jsonb := '[]'::jsonb;
begin
  select * into v_tag from public.tags
   where name = btrim(coalesce(p_tag, '')) or id::text = btrim(coalesce(p_tag, ''))
   limit 1;
  if v_tag.id is null then
    return jsonb_build_object('tag', p_tag, 'count', 0, 'mode', 'tag_not_found', 'columns', '[]'::jsonb, 'timeline', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(x order by x->>'happenedAt' desc), '[]'::jsonb) into v_items
    from (
      select jsonb_build_object(
               'sessionId',  s.id,
               'company',    s.company,
               'position',   s.position,
               'round',      s.round,
               'happenedAt', s.happened_at,
               'result',     s.result,
               'items', coalesce((
                  select jsonb_agg(jsonb_build_object(
                           'questionId',      q2.id,
                           'seq',             q2.seq,
                           'question',        q2.question,
                           'originalAnswer',  (select a.content from public.interview_answers a
                                                where a.question_id = q2.id and a.version_type = '原始'
                                                order by a.created_at desc limit 1),
                           'upgradeAnswer',   (select a.content from public.interview_answers a
                                                where a.question_id = q2.id and a.version_type = '升级'
                                                order by a.created_at desc limit 1),
                           'standardAnswerId',(select a.id from public.interview_answers a
                                                where a.question_id = q2.id and a.is_standard limit 1),
                           -- SQL #17 追加：两段正文各自的回答 id 与标准答案版本
                           'originalAnswerId',(select a.id from public.interview_answers a
                                                where a.question_id = q2.id and a.version_type = '原始'
                                                order by a.created_at desc limit 1),
                           'upgradeAnswerId', (select a.id from public.interview_answers a
                                                where a.question_id = q2.id and a.version_type = '升级'
                                                order by a.created_at desc limit 1),
                           'standardAnswerVersion', (select a.version_type from public.interview_answers a
                                                where a.question_id = q2.id and a.is_standard limit 1))
                           order by q2.seq, q2.created_at)
                    from public.interview_questions q2
                   where q2.session_id = s.id and q2.deleted_at is null
                     and exists (select 1 from public.interview_object_tags ot
                                  where ot.object_type = 'question' and ot.object_id = q2.id
                                    and ot.tag_id = v_tag.id)
                 ), '[]'::jsonb)
             ) as x
        from public.interview_sessions s
       where s.deleted_at is null
         and exists (select 1 from public.interview_questions q
                      where q.session_id = s.id and q.deleted_at is null
                        and exists (select 1 from public.interview_object_tags ot
                                     where ot.object_type = 'question' and ot.object_id = q.id
                                       and ot.tag_id = v_tag.id))
    ) z;

  v_n := jsonb_array_length(v_items);
  if v_n = 0 then
    return jsonb_build_object('tag', v_tag.name, 'tagId', v_tag.id, 'count', 0,
                              'mode', 'empty', 'columns', '[]'::jsonb, 'timeline', '[]'::jsonb);
  end if;

  if v_n > greatest(p_max, 1) then
    v_mode := 'timeline';
    v_cols := 0;
    return jsonb_build_object('tag', v_tag.name, 'tagId', v_tag.id, 'count', v_n,
                              'mode', v_mode, 'maxColumns', p_max,
                              'columns', '[]'::jsonb, 'timeline', v_items);
  end if;

  v_cols := least(v_n, greatest(p_cols, 1));
  v_mode := 'columns';
  return jsonb_build_object('tag', v_tag.name, 'tagId', v_tag.id, 'count', v_n,
                            'mode', v_mode, 'columnsShown', v_cols, 'maxColumns', p_max,
                            'columns', v_items, 'timeline', '[]'::jsonb);
end $$;


--
-- Name: fn_interview_delete(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_delete(p_object text, p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_ts      timestamptz := now();
  v_sess    public.interview_sessions;
  v_qids    uuid[] := '{}';
  v_rel_n   int := 0;
  v_q_n     int := 0;
begin
  if p_object not in ('session','question') then
    raise exception 'object 只能是 session / question：%', p_object;
  end if;

  if p_object = 'session' then
    select * into v_sess from public.interview_sessions where id = p_id;
    if v_sess.id is null then raise exception '场次不存在：%', p_id; end if;
    if v_sess.deleted_at is not null then
      return jsonb_build_object('ok', true, 'already', true, 'id', p_id, 'recoverableDays', 30);
    end if;

    with upd as (
      update public.interview_questions q
         set deleted_at = v_ts, updated_at = v_ts
       where q.session_id = p_id and q.deleted_at is null
      returning q.id)
    select coalesce(array_agg(id), '{}'::uuid[]) into v_qids from upd;
    v_q_n := coalesce(array_length(v_qids, 1), 0);

    update public.relations r
       set invalidated_at = v_ts, invalidated_reason = 'interview_question_trash'
     where r.subject_type = 'interview_question'
       and r.from_node = any(v_qids)
       and r.invalidated_at is null;
    get diagnostics v_rel_n = row_count;

    update public.interview_sessions
       set deleted_at = v_ts, updated_at = v_ts
     where id = p_id;

    perform public.fn_event_add('interview', p_id, 'interview_session_trash',
              jsonb_build_object('kind', 'session', 'questions', v_q_n,
                                 'relationsInvalidated', v_rel_n, 'at', v_ts));

    return jsonb_build_object('ok', true, 'id', p_id, 'questionsTrashed', v_q_n,
                              'relationsInvalidated', v_rel_n,
                              'deletedAt', v_ts, 'recoverableDays', 30);
  end if;

  if not exists (select 1 from public.interview_questions where id = p_id) then
    raise exception '问题不存在：%', p_id;
  end if;
  if exists (select 1 from public.interview_questions where id = p_id and deleted_at is not null) then
    return jsonb_build_object('ok', true, 'already', true, 'id', p_id, 'recoverableDays', 30);
  end if;

  update public.relations r
     set invalidated_at = v_ts, invalidated_reason = 'interview_question_trash'
   where r.subject_type = 'interview_question' and r.from_node = p_id and r.invalidated_at is null;
  get diagnostics v_rel_n = row_count;

  update public.interview_questions
     set deleted_at = v_ts, updated_at = v_ts
   where id = p_id;

  perform public.fn_event_add('interview', p_id, 'interview_question_trash',
            jsonb_build_object('kind', 'question', 'relationsInvalidated', v_rel_n, 'at', v_ts));

  return jsonb_build_object('ok', true, 'id', p_id, 'relationsInvalidated', v_rel_n,
                            'deletedAt', v_ts, 'recoverableDays', 30);
end $$;


--
-- Name: fn_interview_export(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_export(p_session uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_s       public.interview_sessions;
  v_questions jsonb := '[]'::jsonb;
  v_tags    jsonb := '[]'::jsonb;
  v_rel     jsonb := '[]'::jsonb;
  v_qn      int := 0;
  v_an      int := 0;
  v_rn      int := 0;
  v_std     int := 0;
  v_file    text;
begin
  select * into v_s from public.interview_sessions where id = p_session;
  if v_s.id is null then raise exception '场次不存在：%', p_session; end if;
  if v_s.deleted_at is not null then raise exception '场次已删除，无法导出：%', p_session; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name), '[]'::jsonb)
    into v_tags
    from public.interview_object_tags ot
    join public.tags t on t.id = ot.tag_id
   where ot.object_type = 'session' and ot.object_id = p_session;

  select coalesce(jsonb_agg(x order by ord), '[]'::jsonb) into v_questions
    from (
      select jsonb_build_object(
        'id', q.id, 'seq', q.seq, 'question', q.question, 'intent', q.intent,
        'speakable', q.speakable, 'threadTopic', q.thread_topic, 'prevQuestionId', q.prev_question_id,
        'createdAt', q.created_at, 'updatedAt', q.updated_at,
        'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name)
                            from public.interview_object_tags ot
                            join public.tags t on t.id = ot.tag_id
                           where ot.object_type = 'question' and ot.object_id = q.id), '[]'::jsonb),
        'answers', coalesce((select jsonb_agg(jsonb_build_object(
                              'id', a.id, 'versionType', a.version_type, 'content', a.content,
                              'isStandard', a.is_standard, 'createdAt', a.created_at, 'updatedAt', a.updated_at)
                            order by case a.version_type when '原始' then 1 when '升级' then 2 else 3 end, a.created_at)
                            from public.interview_answers a where a.question_id = q.id), '[]'::jsonb),
        'relations', coalesce((select jsonb_agg(jsonb_build_object(
                              'relationId', r.id, 'type', r.type, 'note', r.note,
                              'toType', coalesce(r.to_type,'node'), 'invalidatedAt', r.invalidated_at,
                              'nodeId', case when coalesce(r.to_type,'node') = 'node' then r.to_node end,
                              'nodeTitle', (select n.title from public.nodes n where n.id = r.to_node and coalesce(r.to_type,'node') = 'node'),
                              'projectId', case when r.to_type = 'project' then r.to_node end,
                              'projectName', (select p.name from public.projects p where p.id = r.to_node and r.to_type = 'project'))
                            order by r.created_at)
                            from public.relations r
                           where r.from_node = q.id and r.subject_type = 'interview_question'
                             and r.invalidated_at is null), '[]'::jsonb)
      ) as x,
      q.seq as ord
        from public.interview_questions q
       where q.session_id = p_session and q.deleted_at is null
    ) z;

  select coalesce(jsonb_agg(jsonb_build_object(
                    'relationId', r.id, 'questionId', r.from_node, 'type', r.type, 'note', r.note,
                    'toType', coalesce(r.to_type,'node'),
                    'nodeId', case when coalesce(r.to_type,'node') = 'node' then r.to_node end,
                    'nodeTitle', (select n.title from public.nodes n where n.id = r.to_node and coalesce(r.to_type,'node') = 'node'),
                    'projectId', case when r.to_type = 'project' then r.to_node end,
                    'projectName', (select p.name from public.projects p where p.id = r.to_node and r.to_type = 'project'))
                  order by r.created_at), '[]'::jsonb)
    into v_rel
    from public.relations r
    join public.interview_questions q on q.id = r.from_node
   where q.session_id = p_session and q.deleted_at is null
     and r.subject_type = 'interview_question' and r.invalidated_at is null;

  v_qn := jsonb_array_length(v_questions);
  select coalesce(sum(jsonb_array_length(x->'answers')), 0) into v_an
    from jsonb_array_elements(v_questions) x;
  select count(*) into v_std
    from public.interview_answers a
    join public.interview_questions q on q.id = a.question_id
   where q.session_id = p_session and q.deleted_at is null and a.is_standard;

  v_rn := jsonb_array_length(v_rel);
  v_file := '面试归档_' || coalesce(nullif(btrim(v_s.company),''), '未知公司') || '_' ||
            to_char(v_s.happened_at, 'YYYYMMDD') || '.json';

  return jsonb_build_object(
    'ok', true,
    'schemaVersion', 'sql17',
    'exportedAt', now(),
    'sessionId', p_session,
    'suggestedFileName', v_file,
    'session', jsonb_build_object(
      'id', v_s.id, 'company', v_s.company, 'industry', v_s.industry, 'position', v_s.position,
      'round', v_s.round, 'happenedAt', v_s.happened_at, 'result', v_s.result, 'myChoice', v_s.my_choice,
      'reviewFocus', v_s.review_focus, 'reviewHighlight', v_s.review_highlight,
      'reviewWeak', v_s.review_weak, 'reviewFit', v_s.review_fit,
      'createdAt', v_s.created_at, 'updatedAt', v_s.updated_at),
    'tags', v_tags,
    'questions', v_questions,
    'relations', v_rel,
    'summary', jsonb_build_object(
      'questionCount', v_qn, 'answerCount', v_an, 'relationCount', v_rn, 'standardAnswerCount', v_std,
      'versionsIncluded', jsonb_build_array('原始','升级','迭代'))
  );
end $$;


--
-- Name: fn_interview_export_session(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_export_session(p_session uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select public.fn_interview_export(p_session);
$$;


--
-- Name: fn_interview_no_scoring_ddl(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_no_scoring_ddl() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  r record;
  v_name text;
  v_touched boolean := false;
  v_hits text[] := '{}';
begin
  for r in select * from pg_event_trigger_ddl_commands() loop
    v_name := null;
    begin
      v_name := (select c.relname::text from pg_class c where c.oid = r.objid);
    exception when others then
      v_name := null;   -- 非关系对象（约束/类型等）没有 relname，忽略
    end;
    if v_name is not null and v_name like 'interview%' then v_touched := true; end if;
    if coalesce(r.object_identity, '') like 'public.interview%'   then v_touched := true; end if;
    if coalesce(r.object_identity, '') like 'public.v_interview%' then v_touched := true; end if;
  end loop;

  if not v_touched then return; end if;

  select coalesce(array_agg(c.table_name || '.' || c.column_name order by c.table_name, c.column_name), '{}')
    into v_hits
    from information_schema.columns c
   where c.table_schema = 'public'
     and (c.table_name like 'interview%' or c.table_name like 'v_interview%')
     and public.fn_compliance_is_scoring_key(c.column_name);

  if coalesce(array_length(v_hits, 1), 0) > 0 then
    raise exception 'M7-C01 面试库禁止评分/等级/排名类列，本次 DDL 已回滚：%', array_to_string(v_hits, '；')
      using errcode = 'insufficient_privilege',
            hint = '只记录事实（问题/回答/结果枚举/可讲状态）。确需量化分析请另建独立分析表并先走评审，不要加在 interview_* 上';
  end if;
end $$;


--
-- Name: fn_interview_purge(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_purge(p_object text, p_id uuid, p_confirm text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_del   timestamptz;
  v_qids  uuid[] := '{}';
  v_q_n int := 0; v_a_n int := 0; v_t_n int := 0; v_r_n int := 0;
begin
  if p_confirm is distinct from 'PURGE' then
    raise exception '确认参数不正确：p_confirm 必须为 PURGE（本次传入 %）', coalesce(p_confirm, '空');
  end if;
  if p_object not in ('session','question') then
    raise exception 'object 只能是 session / question：%', p_object;
  end if;

  if p_object = 'session' then
    select deleted_at into v_del from public.interview_sessions where id = p_id;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found', 'id', p_id); end if;
    if v_del is null then raise exception '只能物理清理已软删的场次：%', p_id; end if;
    if v_del > now() - interval '30 days' then
      raise exception '该场次未满 30 天保留期，不能物理清理';
    end if;

    select coalesce(array_agg(id), '{}'::uuid[]) into v_qids
      from public.interview_questions where session_id = p_id;
    v_q_n := coalesce(array_length(v_qids, 1), 0);

    select count(*) into v_a_n from public.interview_answers where question_id = any(v_qids);
    select count(*) into v_r_n from public.relations
      where subject_type = 'interview_question' and from_node = any(v_qids);
    select count(*) into v_t_n from public.interview_object_tags
      where (object_type = 'session' and object_id = p_id)
         or (object_type = 'question' and object_id = any(v_qids));

    delete from public.relations
      where subject_type = 'interview_question' and from_node = any(v_qids);
    delete from public.interview_object_tags
      where (object_type = 'session' and object_id = p_id)
         or (object_type = 'question' and object_id = any(v_qids));
    delete from public.interview_sessions where id = p_id;   -- 问题/回答由外键级联删除

    perform public.fn_event_add('interview', p_id, 'interview_session_purge',
              jsonb_build_object('kind', 'session', 'questions', v_q_n, 'answers', v_a_n,
                                 'tags', v_t_n, 'relations', v_r_n, 'at', now()));
    return jsonb_build_object('ok', true, 'id', p_id, 'questionsPurged', v_q_n,
                              'answersPurged', v_a_n, 'tagsPurged', v_t_n, 'relationsPurged', v_r_n);
  end if;

  select deleted_at into v_del from public.interview_questions where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found', 'id', p_id); end if;
  if v_del is null then raise exception '只能物理清理已软删的问题：%', p_id; end if;
  if v_del > now() - interval '30 days' then
    raise exception '该问题未满 30 天保留期，不能物理清理';
  end if;

  select count(*) into v_a_n from public.interview_answers where question_id = p_id;
  select count(*) into v_r_n from public.relations
    where subject_type = 'interview_question' and from_node = p_id;
  select count(*) into v_t_n from public.interview_object_tags
    where object_type = 'question' and object_id = p_id;

  delete from public.relations
    where subject_type = 'interview_question' and from_node = p_id;
  delete from public.interview_object_tags
    where object_type = 'question' and object_id = p_id;
  delete from public.interview_answers where question_id = p_id;
  delete from public.interview_questions where id = p_id;

  perform public.fn_event_add('interview', p_id, 'interview_question_purge',
            jsonb_build_object('kind', 'question', 'answers', v_a_n, 'tags', v_t_n,
                               'relations', v_r_n, 'at', now()));
  return jsonb_build_object('ok', true, 'id', p_id, 'answersPurged', v_a_n,
                            'tagsPurged', v_t_n, 'relationsPurged', v_r_n);
end $$;


--
-- Name: fn_interview_relation_create(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_relation_create(p_question uuid, p_node uuid, p_type text, p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row public.relations;
  v_dup boolean := false;
begin
  if p_type not in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决') then
    raise exception '非法关联类型: %', p_type;
  end if;
  if coalesce(btrim(coalesce(p_note, '')), '') = '' then
    raise exception '关联说明不能为空（必填）：请用一句话说明这条关联';
  end if;
  if not exists (select 1 from public.interview_questions where id = p_question and deleted_at is null) then
    raise exception '面试问题不存在或已删除：%', p_question;
  end if;
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '目标节点不存在或已删除：%', p_node;
  end if;

  insert into public.relations(from_node, to_node, type, note, subject_type)
  values (p_question, p_node, p_type, btrim(p_note), 'interview_question')
  on conflict (from_node, to_node, type) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.relations
     where from_node = p_question and to_node = p_node and type = p_type;
    v_dup := true;
    -- 重复建立时不覆盖已有说明（说明只存一份，改一端即改整条）
  end if;

  return to_jsonb(v_row) || jsonb_build_object('duplicate', v_dup);
end $$;


--
-- Name: fn_interview_relation_remove(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_relation_remove(p_relation uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_row public.relations;
begin
  select * into v_row from public.relations
   where id = p_relation and subject_type = 'interview_question';
  if v_row.id is null then
    raise exception '面试问题关联不存在：%', p_relation;
  end if;
  delete from public.relations where id = p_relation;
  return jsonb_build_object('ok', true, 'id', p_relation,
                            'questionId', v_row.from_node, 'nodeId', v_row.to_node, 'type', v_row.type);
end $$;


--
-- Name: fn_interview_reorder_questions(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_reorder_questions(p_session uuid, p_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_n     int := coalesce(array_length(p_ids, 1), 0);
  v_bad   int;
  v_dup   int;
  v_i     int := 0;
  v_id    uuid;
begin
  if v_n = 0 then raise exception 'p_ids 不能为空'; end if;
  if not exists (select 1 from public.interview_sessions where id = p_session and deleted_at is null) then
    raise exception '场次不存在或已删除：%', p_session;
  end if;

  select count(*) into v_bad from unnest(p_ids) u(id)
   where not exists (select 1 from public.interview_questions q
                      where q.id = u.id and q.session_id = p_session and q.deleted_at is null);
  if v_bad > 0 then
    raise exception '有 % 个 id 不属于本场次或已删除，整批拒绝', v_bad;
  end if;

  select count(*) into v_dup from (
    select id from unnest(p_ids) u(id) group by id having count(*) > 1) d;
  if v_dup > 0 then raise exception 'p_ids 含重复 id，整批拒绝'; end if;

  foreach v_id in array p_ids loop
    v_i := v_i + 1;
    update public.interview_questions
       set seq = v_i, updated_at = now()
     where id = v_id and session_id = p_session;
  end loop;

  insert into public.events(object_type, object_id, action, detail)
  values ('interview', p_session, 'interview_reorder_questions',
          jsonb_build_object('count', v_n, 'via', 'fn_interview_reorder_questions', 'at', now()));

  return jsonb_build_object('ok', true, 'sessionId', p_session, 'reordered', v_n);
end $$;


--
-- Name: fn_interview_restore(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_restore(p_object text, p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_ts     timestamptz;
  v_qids   uuid[] := '{}';
  v_q_n    int := 0;
  v_rel_n  int := 0;
  v_reason text;
begin
  if p_object not in ('session','question') then
    raise exception 'object 只能是 session / question：%', p_object;
  end if;

  if p_object = 'session' then
    select deleted_at into v_ts from public.interview_sessions where id = p_id;
    if not found then raise exception '场次不存在：%', p_id; end if;
    if v_ts is null then
      return jsonb_build_object('ok', true, 'already', true, 'id', p_id, 'reason', 'not_deleted');
    end if;
    if v_ts < now() - interval '30 days' then
      raise exception '该场次已超过 30 天保留期，无法恢复（请重新创建）';
    end if;

    update public.interview_sessions set deleted_at = null, updated_at = now() where id = p_id;

    with upd as (
      update public.interview_questions q
         set deleted_at = null, updated_at = now()
       where q.session_id = p_id and q.deleted_at = v_ts
      returning q.id)
    select coalesce(array_agg(id), '{}'::uuid[]) into v_qids from upd;
    v_q_n := coalesce(array_length(v_qids, 1), 0);

    update public.relations r
       set invalidated_at = null, invalidated_reason = null
     where r.subject_type = 'interview_question'
       and r.from_node = any(v_qids)
       and r.invalidated_reason = 'interview_question_trash'
       and r.invalidated_at is not null;
    get diagnostics v_rel_n = row_count;

    perform public.fn_event_add('interview', p_id, 'interview_session_restore',
              jsonb_build_object('kind', 'session', 'questions', v_q_n,
                                 'relationsRevived', v_rel_n, 'at', now()));

    return jsonb_build_object('ok', true, 'id', p_id, 'questionsRestored', v_q_n,
                              'relationsRevived', v_rel_n);
  end if;

  select deleted_at into v_ts from public.interview_questions where id = p_id;
  if not found then raise exception '问题不存在：%', p_id; end if;
  if v_ts is null then
    return jsonb_build_object('ok', true, 'already', true, 'id', p_id, 'reason', 'not_deleted');
  end if;
  if v_ts < now() - interval '30 days' then
    raise exception '该问题已超过 30 天保留期，无法恢复（请重新创建）';
  end if;

  update public.interview_questions set deleted_at = null, updated_at = now() where id = p_id;

  update public.relations r
     set invalidated_at = null, invalidated_reason = null
   where r.subject_type = 'interview_question'
     and r.from_node = p_id
     and r.invalidated_reason = 'interview_question_trash'
     and r.invalidated_at is not null;
  get diagnostics v_rel_n = row_count;

  perform public.fn_event_add('interview', p_id, 'interview_question_restore',
            jsonb_build_object('kind', 'question', 'relationsRevived', v_rel_n, 'at', now()));

  return jsonb_build_object('ok', true, 'id', p_id, 'relationsRevived', v_rel_n);
end $$;


--
-- Name: fn_interview_search(text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_search(p_query text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_raw   text := btrim(coalesce(p_query, ''));
  v_q     text := '%' || btrim(coalesce(p_query, '')) || '%';
  v_limit int  := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_off   int  := greatest(coalesce(p_offset, 0), 0);
  v_total int;
  v_items jsonb := '[]'::jsonb;
begin
  if v_raw = '' then
    return jsonb_build_object('query', '', 'total', 0, 'items', '[]'::jsonb);
  end if;

  select count(*) into v_total
    from public.interview_questions q
    join public.interview_sessions s on s.id = q.session_id
   where q.deleted_at is null and s.deleted_at is null
     and (q.question ilike v_q
       or coalesce(q.intent, '') ilike v_q
       or coalesce(q.thread_topic, '') ilike v_q
       or s.company ilike v_q
       or s.position ilike v_q
       or exists (select 1 from public.interview_answers a
                   where a.question_id = q.id and coalesce(a.content, '') ilike v_q));

  select coalesce(jsonb_agg(x order by x->>'happenedAt' desc, (x->>'seq')::int), '[]'::jsonb) into v_items
    from (
      select jsonb_build_object(
               'type',       '面试问题',
               'id',         q.id,
               'sessionId',  s.id,
               'route',      'interview-question',
               'company',    s.company,
               'position',   s.position,
               'round',      s.round,
               'happenedAt', s.happened_at,
               'question',   q.question,
               'seq',        q.seq,
               'field',      case when q.question ilike v_q then '问题正文'
                                  when coalesce(q.intent, '') ilike v_q then '考察意图'
                                  when coalesce(q.thread_topic, '') ilike v_q then '追问主题'
                                  when s.company ilike v_q then '公司'
                                  when s.position ilike v_q then '岗位'
                                  else '回答正文' end,
               'snippet',    left(coalesce(
                               (select a.content from public.interview_answers a
                                 where a.question_id = q.id and coalesce(a.content, '') ilike v_q
                                 order by a.created_at desc limit 1),
                               nullif(q.intent, ''), q.question), 80)
             ) as x
        from public.interview_questions q
        join public.interview_sessions s on s.id = q.session_id
       where q.deleted_at is null and s.deleted_at is null
         and (q.question ilike v_q
           or coalesce(q.intent, '') ilike v_q
           or coalesce(q.thread_topic, '') ilike v_q
           or s.company ilike v_q
           or s.position ilike v_q
           or exists (select 1 from public.interview_answers a
                       where a.question_id = q.id and coalesce(a.content, '') ilike v_q))
       order by s.happened_at desc, q.seq
       limit v_limit offset v_off
    ) z;

  return jsonb_build_object('query', v_raw, 'total', v_total,
                            'limit', v_limit, 'offset', v_off, 'items', v_items,
                            'route', '/interviews/q/{id}');
end $$;


--
-- Name: fn_interview_session_summary_set(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_session_summary_set(p_session uuid, p_summary text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_txt  text;
  v_gate jsonb;
  v_row  public.interview_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception '未登录，不能写入整场复盘总结';
  end if;

  if p_session is null then
    raise exception '缺少场次 id';
  end if;

  v_txt := nullif(btrim(coalesce(p_summary, '')), '');

  if v_txt is not null and char_length(v_txt) > 4000 then
    raise exception '整场复盘总结最多 4000 字（当前 % 字）', char_length(v_txt);
  end if;

  -- 归属 / 存在性闸门：复用既有写入链路的口径（不存在或已删 → P0001；归属规则与 App 保存一致）
  v_gate := public.fn_interview_upsert_session(jsonb_build_object('id', p_session));
  if v_gate is null or (v_gate ->> 'id') is null then
    raise exception '场次不存在或已删除：%', p_session;
  end if;

  update public.interview_sessions s
     set review_summary = v_txt,
         updated_at     = now()
   where s.id = p_session
     and s.deleted_at is null
  returning s.* into v_row;

  if not found then
    raise exception '场次不存在或已删除：%', p_session;
  end if;

  return jsonb_build_object(
    'id',             v_row.id,
    'review_summary', v_row.review_summary,
    'updated_at',     v_row.updated_at
  );
end $$;


--
-- Name: FUNCTION fn_interview_session_summary_set(p_session uuid, p_summary text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_interview_session_summary_set(p_session uuid, p_summary text) IS '批次134 M7-F01：写整场复盘总结（≤4000 字，空串→NULL）。单列写入；密码/档案字段一概不碰。';


--
-- Name: fn_interview_set_standard(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_set_standard(p_question uuid, p_answer uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_prev    uuid;
  v_cleared int := 0;
  v_already boolean := false;
begin
  if not exists (select 1 from public.interview_questions where id = p_question and deleted_at is null) then
    raise exception '问题不存在或已删除：%', p_question;
  end if;

  select id into v_prev from public.interview_answers
   where question_id = p_question and is_standard limit 1;

  if p_answer is null then
    update public.interview_answers set is_standard = false, updated_at = now()
     where question_id = p_question and is_standard;
    get diagnostics v_cleared = row_count;
    if v_cleared > 0 then
      perform public.fn_event_add('interview', p_question, 'interview_standard_clear',
                jsonb_build_object('kind', 'question', 'previousAnswerId', v_prev, 'at', now()));
    end if;
    return jsonb_build_object('ok', true, 'questionId', p_question,
                              'standardAnswerId', null, 'previousAnswerId', v_prev, 'cleared', v_cleared);
  end if;

  if not exists (select 1 from public.interview_answers where id = p_answer and question_id = p_question) then
    raise exception '回答不属于该问题：answer=% / question=%', p_answer, p_question;
  end if;

  if v_prev = p_answer then
    v_already := true;
  else
    update public.interview_answers set is_standard = false, updated_at = now()
     where question_id = p_question and is_standard and id <> p_answer;
    get diagnostics v_cleared = row_count;
    update public.interview_answers set is_standard = true, updated_at = now()
     where id = p_answer;
    perform public.fn_event_add('interview', p_question, 'interview_standard_set',
              jsonb_build_object('kind', 'question', 'standardAnswerId', p_answer,
                                 'previousAnswerId', v_prev, 'cleared', v_cleared, 'at', now()));
  end if;

  return jsonb_build_object('ok', true, 'questionId', p_question,
                            'standardAnswerId', p_answer, 'previousAnswerId', v_prev,
                            'cleared', v_cleared, 'already', v_already);
end $$;


--
-- Name: fn_interview_tag_add(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_tag_add(p_object_type text, p_object_id uuid, p_tag text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_tag   uuid;
  v_name  text;
  v_added int := 0;
begin
  if p_object_type not in ('session','question','project') then
    raise exception 'object_type 只能是 session / question / project：%', p_object_type;
  end if;
  if p_object_type = 'session' then
    if not exists (select 1 from public.interview_sessions where id = p_object_id and deleted_at is null) then
      raise exception '场次不存在或已删除：%', p_object_id;
    end if;
  elsif p_object_type = 'question' then
    if not exists (select 1 from public.interview_questions where id = p_object_id and deleted_at is null) then
      raise exception '问题不存在或已删除：%', p_object_id;
    end if;
  else
    if not exists (select 1 from public.projects where id = p_object_id and deleted_at is null) then
      raise exception '项目不存在或已删除：%', p_object_id;
    end if;
  end if;

  select id, name into v_tag, v_name from public.tags
   where name = btrim(coalesce(p_tag, '')) or id::text = btrim(coalesce(p_tag, ''))
   limit 1;
  if v_tag is null then
    insert into public.tags(name) values (btrim(coalesce(p_tag, '')))
    on conflict (name) do nothing;
    select id, name into v_tag, v_name from public.tags where name = btrim(coalesce(p_tag, '')) limit 1;
  end if;
  if v_tag is null then raise exception '标签名为空或建不出来：%', p_tag; end if;

  insert into public.interview_object_tags(object_type, object_id, tag_id)
  values (p_object_type, p_object_id, v_tag)
  on conflict do nothing;
  get diagnostics v_added = row_count;

  return jsonb_build_object('ok', true, 'objectType', p_object_type, 'objectId', p_object_id,
                            'tagId', v_tag, 'tagName', v_name, 'added', v_added > 0);
end $$;


--
-- Name: fn_interview_tag_detach(text, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_tag_detach(p_object_type text, p_object_id uuid, p_tag text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_tag uuid; v_removed int := 0;
begin
  if p_object_type not in ('session','question','project') then
    raise exception 'object_type 只能是 session / question / project：%', p_object_type;
  end if;
  select id into v_tag from public.tags
   where name = btrim(coalesce(p_tag, '')) or id::text = btrim(coalesce(p_tag, ''))
   limit 1;
  if v_tag is null then
    return jsonb_build_object('ok', true, 'removed', 0, 'reason', 'tag_not_found');
  end if;
  delete from public.interview_object_tags
   where object_type = p_object_type and object_id = p_object_id and tag_id = v_tag;
  get diagnostics v_removed = row_count;
  return jsonb_build_object('ok', true, 'objectType', p_object_type, 'objectId', p_object_id,
                            'tagId', v_tag, 'removed', v_removed);
end $$;


--
-- Name: fn_interview_upsert_answer(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_upsert_answer(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id       uuid := nullif(p->>'id', '')::uuid;
  v_question uuid := nullif(p->>'question_id', '')::uuid;
  v_type     text := nullif(btrim(coalesce(p->>'version_type', '')), '');
  v_content  text := nullif(btrim(coalesce(p->>'content', '')), '');
  v_std      boolean := coalesce((p->>'is_standard')::boolean, false);
  v_row      public.interview_answers;
  v_cleared  int := 0;
  v_created  boolean := false;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '参数必须是 JSON 对象';
  end if;

  if v_id is null then
    if v_question is null then raise exception 'question_id 不能为空'; end if;
    if v_type is null then raise exception 'version_type 不能为空（原始 / 升级 / 迭代）'; end if;
    if not exists (select 1 from public.interview_questions where id = v_question and deleted_at is null) then
      raise exception '问题不存在或已删除：%', v_question;
    end if;

    select * into v_row from public.interview_answers
     where question_id = v_question and version_type = v_type;

    if v_row.id is null then
      insert into public.interview_answers(question_id, version_type, content, is_standard)
      values (v_question, v_type, v_content, false)
      returning * into v_row;
      v_created := true;
    else
      update public.interview_answers a
         set content = v_content, updated_at = now()
       where a.id = v_row.id;
    end if;
  else
    select * into v_row from public.interview_answers where id = v_id;
    if v_row.id is null then raise exception '回答不存在：%', v_id; end if;
    v_question := v_row.question_id;
    if not exists (select 1 from public.interview_questions where id = v_question and deleted_at is null) then
      raise exception '问题已删除，不能改回答';
    end if;
    if p ? 'version_type' then
      if v_type is null then raise exception 'version_type 不能为空'; end if;
      if exists (select 1 from public.interview_answers
                  where question_id = v_question and version_type = v_type and id <> v_id) then
        raise exception '同一问题已存在版本「%」，请改内容而不是新增同版本', v_type;
      end if;
    end if;
    update public.interview_answers a set
      version_type = coalesce(v_type, a.version_type),
      content      = case when p ? 'content' then v_content else a.content end,
      updated_at   = now()
    where a.id = v_id;
  end if;

  if v_std then
    with cleared as (
      update public.interview_answers a
         set is_standard = false, updated_at = now()
       where a.question_id = v_question and a.is_standard and a.id <> v_row.id
      returning 1)
    select count(*) into v_cleared from cleared;
    update public.interview_answers a set is_standard = true, updated_at = now(), content = a.content
     where a.id = v_row.id;
  end if;

  perform public.fn_event_add('interview', v_row.id,
            case when v_created then 'interview_answer_create' else 'interview_answer_update' end,
            jsonb_build_object('kind', 'answer', 'questionId', v_question, 'versionType',
                               coalesce(v_type, (select version_type from public.interview_answers where id = v_row.id)),
                               'isStandard', v_std, 'clearedStandards', v_cleared, 'at', now()));

  return (select to_jsonb(a) || jsonb_build_object('created', v_created, 'clearedStandards', v_cleared)
            from public.interview_answers a where a.id = v_row.id);
end $$;


--
-- Name: fn_interview_upsert_question(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_upsert_question(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id       uuid := nullif(p->>'id', '')::uuid;
  v_session  uuid := nullif(p->>'session_id', '')::uuid;
  v_row      public.interview_questions;
  v_sess     public.interview_sessions;
  v_seq      int;
  v_prev     uuid := nullif(p->>'prev_question_id', '')::uuid;
  v_created  boolean := false;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '参数必须是 JSON 对象';
  end if;

  if v_id is null then
    if v_session is null then raise exception 'session_id 不能为空'; end if;
    if coalesce(btrim(p->>'question'), '') = '' then raise exception '问题正文不能为空'; end if;
    select * into v_sess from public.interview_sessions where id = v_session;
    if v_sess.id is null then raise exception '场次不存在：%', v_session; end if;
    if v_sess.deleted_at is not null then raise exception '场次已删除，请先走恢复'; end if;

    if p ? 'seq' and coalesce(btrim(p->>'seq'), '') <> '' then
      v_seq := (p->>'seq')::int;
    else
      select coalesce(max(seq), 0) + 1 into v_seq
        from public.interview_questions where session_id = v_session;
    end if;

    if v_prev is not null and not exists (
         select 1 from public.interview_questions where id = v_prev and session_id = v_session) then
      raise exception '上一问不存在或不在同一场次：%', v_prev;
    end if;

    insert into public.interview_questions(
      session_id, seq, question, intent, speakable, thread_topic, prev_question_id)
    values (v_session, v_seq, btrim(p->>'question'),
            nullif(btrim(coalesce(p->>'intent', '')), ''),
            coalesce(nullif(btrim(coalesce(p->>'speakable', '')), ''), '未练'),
            nullif(btrim(coalesce(p->>'thread_topic', '')), ''),
            v_prev)
    returning * into v_row;
    v_id := v_row.id;
    v_created := true;
  else
    select * into v_row from public.interview_questions where id = v_id;
    if v_row.id is null then raise exception '问题不存在：%', v_id; end if;
    if v_row.deleted_at is not null then raise exception '问题已删除，请先走恢复'; end if;
    if p ? 'session_id' and v_session is not null and v_session <> v_row.session_id then
      raise exception '问题不能跨场次移动：% → %', v_row.session_id, v_session;
    end if;
    if p ? 'question' and coalesce(btrim(p->>'question'), '') = '' then
      raise exception '问题正文不能为空';
    end if;
    if v_prev is not null then
      if v_prev = v_id then raise exception '上一问不能指向自己'; end if;
      if not exists (select 1 from public.interview_questions where id = v_prev and session_id = v_row.session_id) then
        raise exception '上一问不存在或不在同一场次：%', v_prev;
      end if;
    end if;

    update public.interview_questions q set
      seq              = case when p ? 'seq'  and coalesce(btrim(p->>'seq'), '') <> '' then (p->>'seq')::int else q.seq end,
      question         = case when p ? 'question'         then btrim(p->>'question') else q.question end,
      intent           = case when p ? 'intent'           then nullif(btrim(coalesce(p->>'intent','')), '') else q.intent end,
      speakable        = case when p ? 'speakable'        then coalesce(nullif(btrim(coalesce(p->>'speakable','')), ''), q.speakable) else q.speakable end,
      thread_topic     = case when p ? 'thread_topic'     then nullif(btrim(coalesce(p->>'thread_topic','')), '') else q.thread_topic end,
      prev_question_id = case when p ? 'prev_question_id' then v_prev else q.prev_question_id end,
      updated_at       = now()
    where id = v_id;
  end if;

  perform public.fn_event_add('interview', v_id,
            case when v_created then 'interview_question_create' else 'interview_question_update' end,
            jsonb_build_object('kind', 'question', 'sessionId', (select session_id from public.interview_questions where id = v_id),
                               'at', now()));

  return (select to_jsonb(v) || jsonb_build_object('created', v_created)
            from public.v_interview_questions v where v.id = v_id);
end $$;


--
-- Name: fn_interview_upsert_session(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_interview_upsert_session(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id      uuid := nullif(p->>'id', '')::uuid;
  v_row     public.interview_sessions;
  v_created boolean := false;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '参数必须是 JSON 对象';
  end if;

  if v_id is null then
    if coalesce(btrim(p->>'company'), '') = ''  then raise exception '公司不能为空'; end if;
    if coalesce(btrim(p->>'position'), '') = '' then raise exception '岗位不能为空'; end if;
    if coalesce(btrim(p->>'happened_at'), '') = '' then raise exception '面试时间不能为空'; end if;

    insert into public.interview_sessions(
      company, industry, position, round, happened_at, result, my_choice,
      review_focus, review_highlight, review_weak, review_fit)
    values (
      btrim(p->>'company'),
      nullif(btrim(coalesce(p->>'industry', '')), ''),
      btrim(p->>'position'),
      nullif(btrim(coalesce(p->>'round', '')), ''),
      (p->>'happened_at')::timestamptz,
      nullif(btrim(coalesce(p->>'result', '')), ''),
      nullif(btrim(coalesce(p->>'my_choice', '')), ''),
      nullif(btrim(coalesce(p->>'review_focus', '')), ''),
      nullif(btrim(coalesce(p->>'review_highlight', '')), ''),
      nullif(btrim(coalesce(p->>'review_weak', '')), ''),
      nullif(btrim(coalesce(p->>'review_fit', '')), ''))
    returning * into v_row;
    v_id := v_row.id;
    v_created := true;
  else
    select * into v_row from public.interview_sessions where id = v_id;
    if v_row.id is null then raise exception '场次不存在：%', v_id; end if;
    if v_row.deleted_at is not null then raise exception '场次已删除，请先走恢复'; end if;
    if p ? 'company'  and coalesce(btrim(p->>'company'), '') = ''  then raise exception '公司不能为空'; end if;
    if p ? 'position' and coalesce(btrim(p->>'position'), '') = '' then raise exception '岗位不能为空'; end if;

    update public.interview_sessions s set
      company          = case when p ? 'company'          then btrim(p->>'company') else s.company end,
      industry         = case when p ? 'industry'         then nullif(btrim(coalesce(p->>'industry','')), '') else s.industry end,
      position         = case when p ? 'position'         then btrim(p->>'position') else s.position end,
      round            = case when p ? 'round'            then nullif(btrim(coalesce(p->>'round','')), '') else s.round end,
      happened_at      = case when p ? 'happened_at'      then (p->>'happened_at')::timestamptz else s.happened_at end,
      result           = case when p ? 'result'           then nullif(btrim(coalesce(p->>'result','')), '') else s.result end,
      my_choice        = case when p ? 'my_choice'        then nullif(btrim(coalesce(p->>'my_choice','')), '') else s.my_choice end,
      review_focus     = case when p ? 'review_focus'     then nullif(btrim(coalesce(p->>'review_focus','')), '') else s.review_focus end,
      review_highlight = case when p ? 'review_highlight' then nullif(btrim(coalesce(p->>'review_highlight','')), '') else s.review_highlight end,
      review_weak      = case when p ? 'review_weak'      then nullif(btrim(coalesce(p->>'review_weak','')), '') else s.review_weak end,
      review_fit       = case when p ? 'review_fit'       then nullif(btrim(coalesce(p->>'review_fit','')), '') else s.review_fit end,
      updated_at       = now()
    where id = v_id;
  end if;

  perform public.fn_event_add('interview', v_id,
            case when v_created then 'interview_session_create' else 'interview_session_update' end,
            jsonb_build_object('kind', 'session', 'company', (select company from public.interview_sessions where id = v_id),
                               'at', now()));

  return (select to_jsonb(v) || jsonb_build_object('created', v_created)
            from public.v_interview_sessions v where v.id = v_id);
end $$;


--
-- Name: fn_link_create(uuid, text, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_link_create(p_from uuid, p_target_text text, p_type text, p_note text DEFAULT ''::text, p_extra jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.pending_links;
  v_existed boolean := false;
  v_extra jsonb := coalesce(p_extra, '{}'::jsonb);
  v_conf text := nullif(btrim(coalesce(p_extra ->> 'confidence', '')), '');
  v_meta text := nullif(btrim(coalesce(p_extra ->> 'meta', '')), '');
begin
  if p_type not in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决') then
    raise exception '非法关联类型: %', p_type;
  end if;
  if coalesce(btrim(coalesce(p_target_text, '')), '') = '' then
    raise exception '待连接目标文字不能为空';
  end if;
  if coalesce(btrim(coalesce(p_note, '')), '') = '' then
    raise exception '关联说明不能为空（必填）：请用一句话说明这条关联';
  end if;
  if p_extra is not null and jsonb_typeof(p_extra) <> 'object' then
    raise exception '关联扩展字段必须是 JSON 对象';
  end if;
  if not exists (select 1 from public.nodes where id = p_from and deleted_at is null) then
    raise exception '源节点不存在或已删除: %', p_from;
  end if;

  select * into v_row from public.pending_links
   where from_node = p_from and target_text = btrim(p_target_text) and type = p_type
     and activated_relation_id is null
   order by created_at asc limit 1;

  if v_row.id is not null then
    update public.pending_links
       set note = btrim(p_note), extra = v_extra, confidence = v_conf, meta = v_meta
     where id = v_row.id
     returning * into v_row;
    v_existed := true;
  else
    insert into public.pending_links(from_node, target_text, type, note, extra, confidence, meta)
    values (p_from, btrim(p_target_text), p_type, btrim(p_note), v_extra, v_conf, v_meta)
    returning * into v_row;
  end if;

  perform public.fn_event_add('relation', v_row.id,
    case when v_existed then 'link_update' else 'link_create' end,
    jsonb_build_object('from', p_from, 'targetText', v_row.target_text, 'type', p_type));

  return to_jsonb(v_row) || jsonb_build_object('existed', v_existed);
end $$;


--
-- Name: fn_link_delete(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_link_delete(p_from uuid, p_target_text text, p_type text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_ids uuid[];
  v_first public.pending_links;
begin
  if p_from is null then
    raise exception '来源节点不能为空';
  end if;
  if coalesce(btrim(coalesce(p_target_text, '')), '') = '' then
    raise exception '待连接目标文字不能为空';
  end if;
  if coalesce(btrim(coalesce(p_type, '')), '') = '' then
    raise exception '关联类型不能为空';
  end if;

  select coalesce(array_agg(id order by created_at asc), '{}'::uuid[])
    into v_ids
    from public.pending_links
   where from_node = p_from and target_text = btrim(p_target_text) and type = p_type
     and activated_relation_id is null;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return jsonb_build_object('deleted', 0, 'missing', true);
  end if;

  select * into v_first from public.pending_links where id = v_ids[1];

  delete from public.pending_links where id = any(v_ids);

  perform public.fn_event_add('relation', v_first.id, 'link_delete',
    jsonb_build_object('from', v_first.from_node, 'targetText', v_first.target_text,
                       'type', v_first.type, 'deleted', array_length(v_ids, 1)));

  return jsonb_build_object('deleted', array_length(v_ids, 1), 'missing', false, 'ids', to_jsonb(v_ids));
end $$;


--
-- Name: fn_mask_payload(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_mask_payload(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    AS $$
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


--
-- Name: fn_masked_count(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_masked_count(p jsonb) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  select case when jsonb_typeof(p->'blocks') = 'array'
    then (select count(*)::int from jsonb_array_elements(p->'blocks') e
           where coalesce((e->>'is_sensitive')::boolean, false))
    else 0 end;
$$;


--
-- Name: fn_material_add(text, text, boolean, text, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_add(p_title text, p_body text DEFAULT ''::text, p_is_sensitive boolean DEFAULT false, p_type text DEFAULT 'other'::text, p_tags text[] DEFAULT '{}'::text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: fn_material_delete(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_delete(p_material uuid, p_confirm text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid    uuid := auth.uid();
  v_title  text;
  v_owner  uuid;
  v_links  int;
  v_blocks int;
begin
  if v_uid is null then
    raise exception '未登录，不能删除资料';
  end if;

  select title, user_id into v_title, v_owner from public.materials where id = p_material;
  if not found then
    -- 幂等：已删/不存在 → 成功态返回，不报错（重试/双击安全）
    return jsonb_build_object('deleted', false, 'already', true,
                              'material_id', p_material, 'id', p_material,
                              'reason', '资料不存在或已删除');
  end if;

  -- owner 校验（印章非空才比对；印章为空 = 单账号存量等价放行，见头部边界声明）
  if v_owner is not null and v_owner <> v_uid then
    raise exception '只有资料所有者可以删除该资料';
  end if;

  -- 逐字确认（防误删，对齐模块删除的逐字输入资料名模式）
  if coalesce(p_confirm, '') <> v_title then
    raise exception '确认串与资料名不一致——请逐字输入资料名「%」以确认删除', v_title;
  end if;

  -- ★ 链接守卫（BUG-270 2026-12-15 决策新增）：存在任一节点材料链接即拒绝，
  --   提示先解除全部关联（防误删连带产出物血缘；material_links 是外键精确计数）
  select count(*) into v_links from public.material_links where material_id = p_material;
  if v_links > 0 then
    raise exception '资料仍挂有 % 个节点关联——请先解除全部关联后再删除（防误删）', v_links;
  end if;

  -- 区块引用：source_ref 是自由文本非外键，按「等于资料名或含资料 id 文本」尽力匹配，
  -- 如实计数返回供前端提示，不硬拦（血缘才是硬闸）
  select count(*) into v_blocks from public.blocks
   where source_ref is not null
     and (source_ref = v_title or position(p_material::text in source_ref) > 0);

  -- 审计留痕后删库行（守卫已保证 links=0，material_links cascade 仅兜底；
  -- storage 对象不碰——红线4，对象清理由前端走 Storage API）
  insert into public.events (object_type, object_id, action, detail)
  values ('material', p_material, 'delete', jsonb_build_object(
    'title', v_title, 'links', v_links, 'blockRefs', v_blocks, 'operator', v_uid));

  delete from public.materials where id = p_material;

  return jsonb_build_object(
    'deleted', true, 'material_id', p_material, 'id', p_material, 'title', v_title,
    'links', v_links, 'blockRefs', v_blocks);
end $$;


--
-- Name: fn_material_link(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_link(p_material uuid, p_node uuid, p_relation text DEFAULT 'derived'::text, p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_rel      text := coalesce(nullif(btrim(p_relation), ''), 'derived');
  v_sens     boolean;
  v_deleted  timestamptz;
  v_id       uuid;
  v_oldrel   text;
  v_oldnote  text;
  v_created  boolean := false;
  v_changed  boolean := false;
begin
  if v_rel not in ('derived', 'reference') then
    raise exception 'relation 只能是 derived 或 reference，收到 %', p_relation;
  end if;

  select is_sensitive into v_sens from public.materials where id = p_material;
  if not found then raise exception '资料不存在: %', p_material; end if;

  select deleted_at into v_deleted from public.nodes where id = p_node;
  if not found then raise exception '节点不存在: %', p_node; end if;
  if v_deleted is not null then
    raise exception '节点已在回收站（deleted_at 非空），不能挂载资料';
  end if;

  if v_rel = 'derived' and v_sens then
    raise exception '敏感资料不允许拆解为节点（M8-F06：敏感正文只能本次临时可见，不得落成节点副本）';
  end if;

  select id, relation, note into v_id, v_oldrel, v_oldnote
    from public.material_links
   where material_id = p_material and node_id = p_node;

  if found then
    if v_oldrel is distinct from v_rel or v_oldnote is distinct from coalesce(p_note, '') then
      update public.material_links
         set relation = v_rel, note = coalesce(p_note, '')
       where id = v_id;
      v_changed := true;
    end if;
  else
    insert into public.material_links (material_id, node_id, relation, note)
    values (p_material, p_node, v_rel, coalesce(p_note, ''))
    returning id into v_id;
    v_created := true;
  end if;

  return jsonb_build_object(
           'id',        v_id,
           'material',  p_material,
           'node',      p_node,
           'relation',  v_rel,
           'created',   v_created,
           'changed',   v_changed,
           'status',    (select status from public.materials where id = p_material)
         );
end $$;


--
-- Name: fn_material_links_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_links_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'INSERT' then
    perform public.fn_material_recount(new.material_id);
  elsif tg_op = 'DELETE' then
    perform public.fn_material_recount(old.material_id);
  else
    if new.material_id is distinct from old.material_id then
      perform public.fn_material_recount(old.material_id);
    end if;
    perform public.fn_material_recount(new.material_id);
  end if;
  return null;
end $$;


--
-- Name: fn_material_recount(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_recount(p_material uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_derived int := 0;
  v_ref     int := 0;
  v_status  text;
begin
  select count(*) filter (where relation = 'derived'),
         count(*) filter (where relation = 'reference')
    into v_derived, v_ref
    from public.material_links
   where material_id = p_material;

  v_status := case when v_derived > 0 then '已拆解'
                   when v_ref > 0     then '已引用'
                   else '未拆解' end;

  update public.materials
     set status = v_status
   where id = p_material
     and status is distinct from v_status;

  return jsonb_build_object('material', p_material, 'derived', v_derived,
                            'reference', v_ref, 'status', v_status);
end $$;


--
-- Name: fn_material_reveal(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_reveal(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare m materials;
begin
  select * into m from materials where id = p_id;
  if m is null then raise exception '资料不存在: %', p_id; end if;
  insert into events(object_type, object_id, action, detail)
    values ('material', p_id, 'reveal', jsonb_build_object('sensitive', m.is_sensitive));
  return jsonb_build_object('id', m.id, 'title', m.title, 'body', m.body, 'sensitive', m.is_sensitive);
end;
$$;


--
-- Name: fn_material_split(uuid, uuid[], boolean, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_split(p_material uuid, p_node_ids uuid[], p_force boolean DEFAULT false, p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_sens     boolean;
  v_ids      uuid[];
  v_pre      uuid[];
  v_given    int;
  v_bad      int;
  v_derived_before int;
  v_derived_after  int;
  v_existing_here  int;
  v_added    int;
  v_status   text;
  v_note     text := coalesce(p_note, '');
  v_nodes    jsonb;
begin
  if p_node_ids is null or array_length(p_node_ids, 1) is null then
    raise exception '至少给一个节点 id（1 资料 → N 节点 的批量血缘）';
  end if;

  select is_sensitive into v_sens from public.materials where id = p_material;
  if not found then raise exception '资料不存在: %', p_material; end if;
  if v_sens then
    raise exception '敏感资料不允许拆解为节点（M8-F06）';
  end if;

  select array_agg(distinct t.id) into v_ids from unnest(p_node_ids) as t(id);
  v_given := coalesce(array_length(v_ids, 1), 0);

  -- 任一节点不存在或已回收站 → 整批中止（原子性：一行都不写）
  select count(*) into v_bad
    from unnest(v_ids) as t(id)
    left join public.nodes n on n.id = t.id
   where n.id is null or n.deleted_at is not null;
  if v_bad > 0 then
    raise exception '有 % 个节点不存在或已在回收站，本次拆解中止（一行都不写）', v_bad;
  end if;

  select count(*) into v_derived_before
    from public.material_links
   where material_id = p_material and relation = 'derived';

  select count(*), array_agg(node_id) into v_existing_here, v_pre
    from public.material_links
   where material_id = p_material and relation = 'derived'
     and node_id = any (v_ids);
  v_pre := coalesce(v_pre, '{}');

  -- 重复拆解守卫（M8-F08）：已拆解过、未传 p_force、且本次请求含新节点 → 拒。
  -- 请求集合全部已在血缘中（纯重放）不在此列 → 走幂等返回。
  if v_derived_before > 0 and not coalesce(p_force, false) and v_existing_here < v_given then
    raise exception '该资料已拆解出 % 个节点，不能再次拆解（M8-F08「不会被重复拆解而不自知」）；确认追加请传 p_force=true', v_derived_before;
  end if;

  -- 幂等键 (material_id, node_id)：已有 derived 行不动（note 不被覆盖）；
  -- reference 行升级为 derived；新行携带 p_note。
  if v_existing_here < v_given then
    insert into public.material_links (material_id, node_id, relation, note)
    select p_material, t.id, 'derived', v_note from unnest(v_ids) as t(id)
    on conflict (material_id, node_id) do update
       set relation = 'derived'
     where public.material_links.relation is distinct from 'derived';
  end if;

  select count(*) into v_derived_after
    from public.material_links
   where material_id = p_material and relation = 'derived';
  v_added := v_derived_after - v_derived_before;
  v_status := (select status from public.materials where id = p_material);

  -- 逐节点明细（对齐 SQL #30 幂等键语义：created/existed 可分辨）
  select jsonb_agg(jsonb_build_object(
           'node', t.id,
           'created', not (t.id = any (v_pre)),
           'relation', 'derived') order by t.ord)
    into v_nodes
    from unnest(v_ids) with ordinality as t(id, ord);

  -- 审计：仅真实建出血缘时留痕（纯重放不重复记账）
  if v_added > 0 then
    insert into public.events (object_type, object_id, action, detail)
    values ('material', p_material, 'split', jsonb_build_object(
      'given', v_given, 'added', v_added,
      'nodeIds', to_jsonb(v_ids), 'note', v_note, 'force', coalesce(p_force, false)));
  end if;

  return jsonb_build_object(
           'material',      p_material,
           'given',         v_given,
           'derivedBefore', v_derived_before,
           'derivedAfter',  v_derived_after,
           'added',         v_added,
           'existed',       v_added = 0,
           'nodes',         coalesce(v_nodes, '[]'::jsonb),
           'status',        v_status
         );
end $$;


--
-- Name: fn_material_tags_set(uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_tags_set(p_material uuid, p_tags text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: fn_material_unlink(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_unlink(p_material uuid, p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_n int := 0;
begin
  if not exists (select 1 from public.materials where id = p_material) then
    raise exception '资料不存在: %', p_material;
  end if;
  delete from public.material_links where material_id = p_material and node_id = p_node;
  get diagnostics v_n = row_count;
  return jsonb_build_object('material', p_material, 'node', p_node, 'deleted', v_n,
                            'status', (select status from public.materials where id = p_material));
end $$;


--
-- Name: fn_material_update(uuid, text, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_material_update(p_id uuid, p_title text, p_body text, p_expect_rev timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  m           materials;
  v_old_title text;
  v_old_body  text;
  v_new_title text;
  v_new_body  text;
begin
  -- 1. 存在性校验
  select * into m from materials where id = p_id;
  if m is null then
    raise exception '资料不存在: %', p_id;
  end if;

  -- 2. 标题非空校验（服务端兜底：前端已有校验，这里再挡一层）
  if p_title is not null and btrim(p_title) = '' then
    raise exception '资料标题不能为空';
  end if;

  -- 3. 乐观锁：如果调用方传了预期版本时间戳，必须匹配
  if p_expect_rev is not null then
    if m.updated_at is distinct from p_expect_rev then
      raise exception '资料已被他人修改（当前版本: %，预期: %），请刷新后重试',
        m.updated_at, p_expect_rev;
    end if;
  end if;

  v_old_title := m.title;
  v_old_body  := m.body;

  -- 4. 只更新传入的非 null 字段（null 表示保留原值）
  v_new_title := coalesce(p_title, m.title);
  v_new_body  := coalesce(p_body,  m.body);

  update materials
     set title      = v_new_title,
         body       = v_new_body,
         updated_at = now()
   where id = p_id;

  -- 5. 写变更事件
  insert into events(object_type, object_id, action, detail)
    values ('material', p_id, 'update',
      jsonb_build_object(
        'title_changed', (v_new_title is distinct from v_old_title),
        'body_changed',  (v_new_body  is distinct from v_old_body)
      ));

  -- 6. 返回操作摘要
  return jsonb_build_object(
    'ok',           true,
    'id',           p_id,
    'titleChanged', (v_new_title is distinct from v_old_title),
    'bodyChanged',  (v_new_body  is distinct from v_old_body),
    'updatedAt',    now()
  );
end;
$$;


--
-- Name: fn_materials_type_fill(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_materials_type_fill() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.material_type := coalesce(nullif(btrim(coalesce(new.material_type, '')), ''), 'other');
  new.tags := coalesce(new.tags, '{}'::text[]);
  return new;
end $$;


--
-- Name: fn_module_archive(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_archive(p_module uuid, p_flag boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.modules;
begin
  update modules set archived_at = case when p_flag then now() else null end, updated_at = now()
   where id = p_module returning * into v_row;
  if v_row.id is null then raise exception '模块不存在'; end if;
  return jsonb_build_object('id', v_row.id, 'archived', v_row.archived_at is not null);
end $$;


--
-- Name: fn_module_create(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_create(p_name text, p_intro text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.modules; v_sort int;
begin
  if btrim(coalesce(p_name,'')) = '' then raise exception '模块名称不能为空'; end if;
  if exists (select 1 from modules where name = btrim(p_name)) then raise exception '已存在同名模块'; end if;
  select coalesce(max(sort_index) + 1, 1) into v_sort from modules;
  insert into modules(name, intro, sort_index) values (btrim(p_name), nullif(btrim(coalesce(p_intro,'')),''), v_sort)
  returning * into v_row;
  return to_jsonb(v_row);
end $$;


--
-- Name: fn_module_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_delete(p_module uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  imp jsonb; v_snap uuid; v_nodes int; v_inv int; v_name text; v_arch timestamptz;
  v_mute text; v_eid uuid;
begin
  select name, archived_at into v_name, v_arch from public.modules where id = p_module;
  if v_name is null then raise exception '模块不存在: %', p_module; end if;

  imp := public.fn_module_impact(p_module);
  v_nodes := coalesce((imp->>'nodes')::int, 0);

  -- BUG-040 / QA #416：空模块不再报「模块不存在或无内容」，只归档并如实回报
  if v_nodes = 0 then
    v_mute := current_setting('app.silent_events', true);
    begin
      perform set_config('app.silent_events', 'on', true);
      update public.modules
         set archived_at = coalesce(archived_at, now()), updated_at = now()
       where id = p_module;
    exception when others then
      perform set_config('app.silent_events', coalesce(v_mute, ''), true);
      raise;
    end;
    perform set_config('app.silent_events', coalesce(v_mute, ''), true);

    insert into public.events(object_type, object_id, action, detail)
    values ('modules', p_module, 'module_archive',
            jsonb_build_object('reason', 'module_delete_empty', 'name', v_name,
                               'alreadyArchived', v_arch is not null,
                               'via', 'fn_module_delete'))
    returning id into v_eid;

    return jsonb_build_object(
      'ok', true, 'impact', imp,
      'archivedOnly', true, 'empty', true,
      'softDeleted', false, 'tombstones', 0,
      'alreadyArchived', v_arch is not null,
      'snapshotId', null, 'invalidatedRelations', 0);
  end if;

  perform public.fn_create_version('pre-delete', '删除模块前自动存档');

  insert into public.snapshots(module_id, name, distribution, note, created_at)
    select p_module, '删除模块前快照 · ' || (select name from public.modules where id = p_module),
           coalesce((select jsonb_object_agg(status, c) from (
              select status, count(*) c from public.nodes
               where module_id = p_module and deleted_at is null group by status) s), '{}'),
           '来源动作：删除模块', now()
    returning id into v_snap;

  -- 顺序不可换：软删之后子树为空，失效谓词会返回 0
  v_inv := public.fn_relation_invalidate(p_module, null, 'module_delete');

  update public.nodes set deleted_at = now(), updated_at = now()
   where module_id = p_module and deleted_at is null;

  v_mute := current_setting('app.silent_events', true);
  begin
    perform set_config('app.silent_events', 'on', true);
    update public.modules set archived_at = now(), updated_at = now() where id = p_module;
  exception when others then
    perform set_config('app.silent_events', coalesce(v_mute, ''), true);
    raise;
  end;
  perform set_config('app.silent_events', coalesce(v_mute, ''), true);

  insert into public.events(object_type, object_id, action, detail)
  values ('modules', p_module, 'module_delete',
          jsonb_build_object('name', v_name, 'nodes', v_nodes, 'snapshotId', v_snap,
                             'invalidatedRelations', v_inv, 'via', 'fn_module_delete'))
  returning id into v_eid;

  return jsonb_build_object(
    'ok', true, 'impact', imp, 'snapshotId', v_snap,
    'softDeleted', true, 'invalidatedRelations', v_inv,
    'archivedOnly', false, 'empty', false);
end $$;


--
-- Name: fn_module_impact(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_impact(p_module uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_scope uuid[]; v_cross int; v_inner int; v_types jsonb;
begin
  select coalesce(array_agg(n.id), '{}'::uuid[]) into v_scope
    from public.nodes n
   where n.module_id = p_module and n.deleted_at is null;

  v_cross := coalesce(array_length(public.fn_relation_boundary_ids(p_module, null), 1), 0);

  if v_scope is null or array_length(v_scope, 1) is null then
    v_inner := 0;
    v_types := '{}'::jsonb;
  else
    select count(*) into v_inner
      from public.relations r
     where r.invalidated_at is null
       and r.from_node = any(v_scope) and r.to_node = any(v_scope);

    select coalesce(jsonb_object_agg(s.type, s.c), '{}'::jsonb) into v_types
      from (
        select r.type, count(*) c
          from public.relations r
         where r.invalidated_at is null
           and ((r.from_node = any(v_scope)) <> (r.to_node = any(v_scope)))
         group by r.type
      ) s;
  end if;

  return jsonb_build_object(
    'nodes',        (select count(*) from public.nodes where module_id = p_module and deleted_at is null),
    'crossRels',    v_cross,
    'internalRels', v_inner,
    'relationTypes', v_types,
    'snapshots',    (select count(*) from public.snapshots where module_id = p_module));
end $$;


--
-- Name: fn_module_reorder(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_reorder(p_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare i int := 1;   /* v3.4.1：原为 0，与新建口径（max+1 起始 1）不一致，统一为 1-based */
        v uuid;
begin
  if p_ids is null or array_length(p_ids, 1) is null then
    return jsonb_build_object('reordered', 0);
  end if;
  foreach v in array p_ids loop
    update modules set sort_index = i, updated_at = now() where id = v;
    i := i + 1;
  end loop;
  return jsonb_build_object('reordered', i - 1);
end;
$$;


--
-- Name: fn_module_update(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_module_update(p_module uuid, p_patch jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row  public.modules;
  k      text;
  v_old  text;
  v_path jsonb := null;
begin
  if not exists (select 1 from public.modules where id = p_module) then raise exception '模块不存在'; end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('name','intro','note') then raise exception '不允许修改字段: %', k; end if;
  end loop;
  if p_patch ? 'name' and btrim(coalesce(p_patch->>'name','')) = '' then raise exception '模块名称不能为空'; end if;

  select btrim(m.name) into v_old from public.modules m where m.id = p_module;

  update public.modules set
    name  = case when p_patch ? 'name'  then btrim(p_patch->>'name') else name end,
    intro = case when p_patch ? 'intro' then p_patch->>'intro' else intro end,
    note  = case when p_patch ? 'note'  then p_patch->>'note'  else note end,
    updated_at = now()
  where id = p_module
  returning * into v_row;

  -- 名称真的变了才重建（只改 intro/note 不产生额外写入）
  if p_patch ? 'name' and coalesce(btrim(v_row.name), '') <> coalesce(v_old, '') then
    v_path := public.fn_nodes_rebuild_path(p_module);
  end if;

  return to_jsonb(v_row) || jsonb_build_object('pathRebuild', v_path);
end $$;


--
-- Name: fn_mount_links_touch(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_mount_links_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;


--
-- Name: fn_node_attachments_detach(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_attachments_detach() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r record; v_pid uuid; v_cnt int := 0; v_label text;
begin
  if new.deleted_at is not null and old.deleted_at is null then
    v_label := '原节点「' || coalesce(nullif(btrim(new.number), ''), '') ||
               case when coalesce(btrim(new.number), '') = '' then '' else ' ' end ||
               coalesce(new.title, '') || '」';

    for r in select id, title from public.attachments
              where node_id = new.id and deleted_at is null
    loop
      update public.attachments set node_id = null, detached_at = now() where id = r.id;
      insert into public.pending_items(source_type, node_id, source_id, text)
        values ('attachment', null, r.id, '附件「' || r.title || '」' || v_label || '已删除，待重新归位')
        returning id into v_pid;
      v_cnt := v_cnt + 1;
    end loop;

    if v_cnt > 0 then
      perform public.fn_event_add('nodes', new.id, 'attachment_detach',
        jsonb_build_object('count', v_cnt, 'reason', 'node_trash'));
    end if;
  end if;
  return new;
end $$;


--
-- Name: fn_node_bookmark_set(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_bookmark_set(p_node uuid, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_node   public.nodes%rowtype;
  v_note   text;
  v_mod    uuid;
  v_old    text;
  v_peer   record;
  v_rel    jsonb := '[]'::jsonb;
  v_detail jsonb;
begin
  -- 守卫 1：节点必填
  if p_node is null then
    raise exception '节点不存在或未指定' using errcode = 'P0001';
  end if;

  -- 备忘：空串 / 纯空白 = 取消当前位置
  v_note := nullif(btrim(coalesce(p_note, '')), '');

  -- 取节点并加行锁（同一节点的并发设置串行化）
  select * into v_node
    from public.nodes
   where id = p_node
     for update;
  if not found then
    raise exception '节点不存在' using errcode = 'P0001';
  end if;
  if v_node.deleted_at is not null then
    raise exception '节点已删除，无法设置当前位置' using errcode = 'P0001';
  end if;

  v_mod := v_node.module_id;
  v_old := v_node.bookmark_note;

  -- 互斥：释放同模块其余活体书签（行锁防并发穿透）
  for v_peer in
    select id, title, bookmark_note
      from public.nodes
     where module_id = v_mod
       and deleted_at is null
       and id <> p_node
       and bookmark_note is not null
       and btrim(bookmark_note) <> ''
     order by updated_at desc
     for update
  loop
    update public.nodes
       set bookmark_note = null,
           updated_at = now()
     where id = v_peer.id;
    v_rel := v_rel || jsonb_build_array(
      jsonb_build_object('id', v_peer.id, 'title', v_peer.title, 'old', v_peer.bookmark_note)
    );
  end loop;

  -- 写入目标节点
  update public.nodes
     set bookmark_note = v_note,
         updated_at = now()
   where id = p_node;

  -- 变更摘要：旧值留痕（被解除的旧书签一并记下）
  v_detail := jsonb_build_object(
    'field',        'bookmark_note',
    'bookmark_old', coalesce(v_old, ''),
    'bookmark_new', coalesce(v_note, ''),
    'nodeTitle',    coalesce(v_node.title, ''),
    'moduleId',     v_mod,
    'released',     v_rel,
    'source',       'fn_node_bookmark_set'
  );
  insert into public.events (object_type, object_id, action, detail, created_at)
  values ('node', p_node, 'update', v_detail, now());

  return jsonb_build_object(
    'ok',        true,
    'nodeId',    p_node,
    'moduleId',  v_mod,
    'note',      coalesce(v_note, ''),
    'released',  v_rel,
    'oldNote',   coalesce(v_old, '')
  );
end;
$$;


--
-- Name: FUNCTION fn_node_bookmark_set(p_node uuid, p_note text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_node_bookmark_set(p_node uuid, p_note text) IS 'M5-F04 设置当前位置：同模块互斥（旧书签自动解除）+ 变更摘要留旧值。批次七十四 / SQL #26 v2。';


--
-- Name: fn_node_copy(uuid, uuid, text, jsonb, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_copy(p_node uuid, p_target_parent uuid DEFAULT NULL::uuid, p_mode text DEFAULT 'full'::text, p_renames jsonb DEFAULT NULL::jsonb, p_dry_run boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_src public.nodes;
  v_parent public.nodes;
  v_mode text;
  v_node_cnt int;
  v_block_cnt int;
  v_conflicts jsonb := '[]'::jsonb;
  v_root_new uuid;
  v_sort int;
  v_r record;
  v_rn jsonb;
  v_renamed boolean := false;
  v_map jsonb := '{}'::jsonb;
begin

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
  if p_node is null then
    raise exception 'p_node 必填';
  end if;
  v_mode := coalesce(p_mode, 'full');
  if v_mode not in ('structure', 'full') then
    raise exception 'p_mode 只接受 structure（仅结构）/ full（结构加内容），收到: %', p_mode;
  end if;
  if p_renames is not null and jsonb_typeof(p_renames) <> 'object' then
    raise exception 'p_renames 必须是 JSON 对象（源节点id → {number,title}）';
  end if;

  select n.* into v_src from public.nodes n where n.id = p_node;
  if v_src.id is null then
    raise exception '源节点不存在: %', p_node;
  end if;
  if v_src.deleted_at is not null then
    raise exception '源节点「%」已在回收站，请先还原再复制', v_src.title;
  end if;

  if p_target_parent is not null then
    select n.* into v_parent from public.nodes n where n.id = p_target_parent;
    if v_parent.id is null then
      raise exception '目标父节点不存在: %', p_target_parent;
    end if;
    if v_parent.deleted_at is not null then
      raise exception '目标父节点「%」已在回收站，不能作为复制目标', v_parent.title;
    end if;
    if v_parent.module_id <> v_src.module_id then
      raise exception '暂不支持跨模块复制（「%」与「%」不在同一模块）', v_src.title, v_parent.title;
    end if;
  end if;

  -- 子树清单（活跃节点；id 映射 + 结构字段，透传列在插入时回原表按 id 取，不猜列类型）
  create temporary table if not exists _zf30_copy_map(
    old_id uuid primary key, new_id uuid not null, depth int not null,
    parent_old uuid, number text, title text, sort_index int
  ) on commit drop;
  delete from _zf30_copy_map where true;

  with recursive sub as (
    select n.id, n.parent_id, n.number, n.title, n.sort_index, 0 as depth
      from public.nodes n where n.id = p_node
    union all
    select c.id, c.parent_id, c.number, c.title, c.sort_index, s.depth + 1
      from public.nodes c join sub s on c.parent_id = s.id
     where c.deleted_at is null
  )
  insert into _zf30_copy_map
    select s.id, gen_random_uuid(), s.depth, s.parent_id, s.number, s.title, s.sort_index
      from sub s;

  select count(*) into v_node_cnt from _zf30_copy_map;
  select count(*) into v_block_cnt
    from public.blocks b join _zf30_copy_map m on b.node_id = m.old_id;

  -- 编号重号检测：根副本编号 vs 目标父下既有活跃兄弟（子树内部兄弟关系原样保持，不会新产生冲突）
  if v_src.number is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'node', p_node, 'number', v_src.number, 'title', v_src.title,
             'conflictWith', c.id, 'conflictTitle', c.title)), '[]'::jsonb)
      into v_conflicts
      from public.nodes c
     where c.module_id = v_src.module_id
       and c.deleted_at is null
       and c.id <> p_node
       and c.parent_id is not distinct from p_target_parent
       and c.number = v_src.number;
  end if;

  -- 重号且未给重命名：dry_run 报告冲突；实跑直接拦下（「编号重号时才要求重命名」）
  if jsonb_array_length(v_conflicts) > 0 then
    v_rn := case when p_renames is null then null else p_renames -> p_node::text end;
    if v_rn is null or nullif(btrim(coalesce(v_rn ->> 'number', '')), '') is null then
      if p_dry_run then
        return jsonb_build_object('dryRun', true, 'nodeCount', v_node_cnt, 'blockCount', v_block_cnt,
          'mode', v_mode, 'conflicts', v_conflicts);
      end if;
      raise exception '编号「%」在目标位置与「%」重号，请为新副本提供新编号（p_renames）',
        v_src.number,
        coalesce((v_conflicts -> 0 ->> 'conflictTitle'), '既有节点');
    end if;
  end if;

  if p_dry_run then
    return jsonb_build_object('dryRun', true, 'nodeCount', v_node_cnt, 'blockCount', v_block_cnt,
      'mode', v_mode, 'conflicts', '[]'::jsonb);
  end if;

  -- 根副本落位到目标父末尾
  select coalesce(max(c.sort_index), 0) + 1 into v_sort
    from public.nodes c
   where c.module_id = v_src.module_id
     and c.deleted_at is null
     and c.parent_id is not distinct from p_target_parent;

  -- 逐层插入（父先于子）：副本一律新内部 ID；复习六列/位置说明/书签不复制（回落默认）；
  -- tags/status/mastery/来源五列从原行透传（类型以原表为准）
  for v_r in
    select m.old_id, m.new_id, m.depth, m.parent_old, m.number, m.title, m.sort_index,
           n.status, n.mastery, n.tags,
           n.source_type, n.source_ref, n.source_time, n.source_credibility, n.source_page
      from _zf30_copy_map m join public.nodes n on n.id = m.old_id
     order by m.depth, m.sort_index
  loop
    v_rn := case when p_renames is null then null else p_renames -> v_r.old_id::text end;
    insert into public.nodes (
      id, module_id, parent_id, number, title, path,
      status, mastery, sort_index, tags,
      source_type, source_ref, source_time, source_credibility, source_page
    ) values (
      v_r.new_id, v_src.module_id,
      case when v_r.depth = 0 then p_target_parent
           else (select m2.new_id from _zf30_copy_map m2 where m2.old_id = v_r.parent_old) end,
      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> 'number', '')), '') is not null
           then btrim(v_rn ->> 'number') else v_r.number end,
      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> 'title', '')), '') is not null
           then btrim(v_rn ->> 'title') else v_r.title end,
      null,
      v_r.status, v_r.mastery,
      case when v_r.depth = 0 then v_sort else v_r.sort_index end,
      v_r.tags,
      v_r.source_type, v_r.source_ref, v_r.source_time, v_r.source_credibility, v_r.source_page
    );
    if v_rn is not null then v_renamed := true; end if;
    if v_r.depth = 0 then v_root_new := v_r.new_id; end if;
    v_map := v_map || jsonb_build_object(v_r.old_id::text, v_r.new_id::text);
  end loop;

  -- full 模式：正文区块随结构复制（指纹/来源批次不带——副本未经导入校验，下次导入按正文重新比对）
  if v_mode = 'full' then
    insert into public.blocks (
      node_id, type, title, content, sort_index, is_sensitive,
      extra, source_type, source_ref, source_time, source_credibility, source_page
    )
    select m.new_id, b.type, b.title, b.content, b.sort_index, b.is_sensitive,
           b.extra, b.source_type, b.source_ref, b.source_time, b.source_credibility, b.source_page
      from public.blocks b
      join _zf30_copy_map m on b.node_id = m.old_id
     order by m.depth, b.sort_index;
  end if;

  if public.fn_event_write_enabled('nodes') then
    insert into public.events (object_type, object_id, action, detail)
    values ('node', v_root_new, 'node_copy', jsonb_build_object(
      'nodeTitle', coalesce(nullif(btrim(coalesce(
        (case when p_renames is null then null else p_renames -> p_node::text end) ->> 'title', '')), ''), v_src.title),
      'sourceNode', p_node, 'sourceTitle', v_src.title,
      'targetParent', p_target_parent, 'mode', v_mode,
      'nodeCount', v_node_cnt, 'blockCount', case when v_mode = 'full' then v_block_cnt else 0 end,
      'source', 'sql32'));
  end if;

  return jsonb_build_object(
    'copied', true, 'rootId', v_root_new,
    'nodeCount', v_node_cnt,
    'blockCount', case when v_mode = 'full' then v_block_cnt else 0 end,
    'mode', v_mode, 'renamed', v_renamed, 'idMap', v_map);
end $$;


--
-- Name: fn_node_create(uuid, uuid, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_create(p_module uuid, p_parent uuid, p_number text, p_title text, p_path text DEFAULT NULL::text, p_status text DEFAULT '未整理'::text, p_mastery text DEFAULT '未学'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.nodes; v_sort int; v_num text; v_conf jsonb := '[]'::jsonb;
begin
  if p_title is null or btrim(p_title) = '' then raise exception '节点标题不能为空'; end if;
  if p_status not in ('未整理','整理中','已整理','待补充','待确认') then raise exception '非法节点状态: %', p_status; end if;
  if p_mastery not in ('未学','在学','能讲清') then raise exception '非法掌握状态: %', p_mastery; end if;
  if not exists (select 1 from modules where id = p_module) then raise exception '模块不存在'; end if;
  if p_parent is not null and not exists (select 1 from nodes where id = p_parent and module_id = p_module) then
    raise exception '父节点不存在或不属于该模块';
  end if;
  v_num := nullif(btrim(coalesce(p_number,'')),'');
  if v_num is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'number',n.number,
             'parentId',n.parent_id,'createdAt',n.created_at) order by n.sort_index),'[]'::jsonb)
      into v_conf
      from nodes n where n.module_id = p_module and n.deleted_at is null and n.number = v_num;
  end if;
  select coalesce(max(sort_index)+1,1) into v_sort from nodes where module_id = p_module and deleted_at is null;
  insert into nodes(module_id,parent_id,number,title,path,status,mastery,sort_index)
  values (p_module,p_parent,v_num,btrim(p_title),nullif(btrim(coalesce(p_path,'')),''),p_status,p_mastery,v_sort)
  returning * into v_row;
  return to_jsonb(v_row) || jsonb_build_object('numberConflict',v_conf,'conflictCount',jsonb_array_length(v_conf));
end $$;


--
-- Name: fn_node_delete_preview(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_delete_preview(p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_ids uuid[]; v_rel jsonb; v_cnt int;
begin
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '节点不存在或已删除: %', p_node;
  end if;

  v_ids := public.fn_node_subtree_ids(p_node, false);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id,
           'type', r.type,
           'fromNode', r.from_node,
           'toNode', r.to_node,
           'direction', case when r.from_node = any(v_ids) then 'out' else 'in' end,
           'otherNode', case when r.from_node = any(v_ids) then r.to_node else r.from_node end,
           'otherTitle', o.title,
           'otherNumber', o.number,
           'otherModule', o.module_id,
           'storage', 'invalidate_keep')
         order by r.type, r.id), '[]'::jsonb)
    into v_rel
    from public.relations r
    join public.nodes o
      on o.id = case when r.from_node = any(v_ids) then r.to_node else r.from_node end
   where r.id = any(public.fn_relation_boundary_ids(null, p_node));

  v_cnt := jsonb_array_length(v_rel);

  return jsonb_build_object(
    'nodeId', p_node,
    'nodes', coalesce(array_length(v_ids, 1), 0),
    'relations', v_rel,
    'relationCount', v_cnt,
    'relationsToInvalidate', v_cnt,
    'relationsToDelete', 0,
    'policy', 'invalidate_keep');
end $$;


--
-- Name: fn_node_merge(uuid, uuid, uuid[], integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_merge(p_source uuid, p_target uuid, p_keep_blocks uuid[] DEFAULT NULL::uuid[], p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_src public.nodes;
  v_tgt public.nodes;
  v_keep uuid[];
  v_bid uuid;
  v_max_sort int;
  v_kept int := 0;
  v_trashed int := 0;
  v_children int := 0;
  v_rel_moved int := 0;
  v_rel_invalid int := 0;
  v_pending int := 0;
  v_materials int := 0;
  v_alias int := 0;
  v_attach int := 0;
  v_r record;
  v_new_from uuid;
  v_new_to uuid;
begin
  if p_source is null or p_target is null then
    raise exception 'p_source 与 p_target 均必填';
  end if;
  if p_source = p_target then
    raise exception '不能把节点合并到自身';
  end if;

  -- 行锁 + 存在性
  select n.* into v_src from public.nodes n where n.id = p_source for update;
  if v_src.id is null then
    raise exception '被合并节点不存在: %', p_source;
  end if;
  if v_src.deleted_at is not null then
    raise exception '节点「%」已在回收站，请先还原再合并', v_src.title;
  end if;
  select n.* into v_tgt from public.nodes n where n.id = p_target for update;
  if v_tgt.id is null then
    raise exception '保留方节点不存在: %', p_target;
  end if;
  if v_tgt.deleted_at is not null then
    raise exception '保留方节点「%」已在回收站，不能作为合并目标', v_tgt.title;
  end if;
  if v_src.module_id <> v_tgt.module_id then
    raise exception '暂不支持跨模块合并（「%」与「%」不在同一模块）', v_src.title, v_tgt.title;
  end if;

  -- 乐观锁三态（对源节点；目标节点 rev 由区块迁入时各自触发器维护）
  if p_expect_rev is not null and v_src.rev is distinct from p_expect_rev then
    return jsonb_build_object('id', v_src.id, 'conflict', true, 'currentRev', v_src.rev);
  end if;

  -- 循环防护：保留方不得位于被合并方子树内（源子节点过继给目标会成环；含已软删子孙）
  if exists (
    with recursive sub as (
      select c.id from public.nodes c where c.parent_id = p_source
      union all
      select c.id from public.nodes c join sub s on c.parent_id = s.id
    ) select 1 from sub where id = p_target
  ) then
    raise exception '保留方「%」位于被合并方的子树内，合并会形成循环', v_tgt.title;
  end if;

  -- 保留清单校验：显式给出时必须都属于源节点
  if p_keep_blocks is not null then
    foreach v_bid in array p_keep_blocks loop
      if not exists (select 1 from public.blocks b where b.id = v_bid and b.node_id = p_source) then
        raise exception '保留清单中的区块 % 不属于被合并节点', v_bid;
      end if;
    end loop;
    v_keep := p_keep_blocks;
  else
    select coalesce(array_agg(b.id), '{}') into v_keep from public.blocks b where b.node_id = p_source;
  end if;

  -- ① 保留区块迁入保留方（排在目标既有区块之后，相对顺序保持）
  select coalesce(max(b.sort_index), 0) into v_max_sort from public.blocks b where b.node_id = p_target;
  for v_r in
    select b.id from public.blocks b
     where b.node_id = p_source and b.id = any(v_keep)
     order by b.sort_index
  loop
    v_max_sort := v_max_sort + 1;
    update public.blocks b set node_id = p_target, sort_index = v_max_sort, updated_at = now()
     where b.id = v_r.id;
    v_kept := v_kept + 1;
  end loop;

  -- ② 未保留区块进 blocks_trash（reason='merged'，可还原，不物理删内容）
  for v_r in
    select b.* from public.blocks b
     where b.node_id = p_source and not (b.id = any(v_keep))
     order by b.sort_index
  loop
    insert into public.blocks_trash (
      block_id, node_id, type, title, content, is_sensitive, sort_index,
      trashed_at, reason, merged_into, payload
    ) values (
      v_r.id, p_source, v_r.type, v_r.title, v_r.content, v_r.is_sensitive, v_r.sort_index,
      now(), 'merged', p_target, to_jsonb(v_r)
    );
    delete from public.blocks b where b.id = v_r.id;
    v_trashed := v_trashed + 1;
  end loop;

  -- ③ 源子节点过继给保留方（在源软删之前，避开任何级联触发器）
  for v_r in
    select c.id from public.nodes c
     where c.parent_id = p_source and c.deleted_at is null
     order by c.sort_index
  loop
    update public.nodes c
       set parent_id = p_target,
           sort_index = (select coalesce(max(x.sort_index), 0) + 1 from public.nodes x
                          where x.parent_id = p_target and x.deleted_at is null and x.id <> c.id),
           updated_at = now()
     where c.id = v_r.id;
    v_children := v_children + 1;
  end loop;

  -- ④ 活跃关联逐条过户到保留方（失效关联保持原样，与 node_trash 口径一致）
  for v_r in
    select r.* from public.relations r
     where r.invalidated_at is null
       and (r.from_node = p_source or r.to_node = p_source)
     order by r.created_at
  loop
    v_new_from := case when v_r.from_node = p_source then p_target else v_r.from_node end;
    v_new_to   := case when v_r.to_node   = p_source then p_target else v_r.to_node   end;
    if v_new_from = v_new_to then
      -- 源↔目标之间的关联过户后即自环：失效不删（relations 红线：只打标记不删行）
      update public.relations r
         set invalidated_at = now(), invalidated_reason = 'merge_self'
       where r.id = v_r.id;
      v_rel_invalid := v_rel_invalid + 1;
    elsif exists (
      select 1 from public.relations r2
       where r2.id <> v_r.id
         and r2.from_node = v_new_from and r2.to_node = v_new_to and r2.type = v_r.type
    ) then
      -- 撞唯一约束 (from_node, to_node, type)：失效不删，保留方既有那条继续生效
      update public.relations r
         set invalidated_at = now(), invalidated_reason = 'merge_dup'
       where r.id = v_r.id;
      v_rel_invalid := v_rel_invalid + 1;
    else
      update public.relations r
         set from_node = v_new_from, to_node = v_new_to
       where r.id = v_r.id;
      v_rel_moved := v_rel_moved + 1;
    end if;
  end loop;

  -- ⑤ 待连接 / 别名跟随到保留方
  update public.pending_links pl set from_node = p_target
   where pl.from_node = p_source;
  get diagnostics v_pending = row_count;

  update public.node_alias na set node_id = p_target
   where na.node_id = p_source;
  get diagnostics v_alias = row_count;

  -- ⑥ 资料挂载跟随（同一资料已在保留方挂过则去重删除）
  delete from public.material_links ml
   where ml.node_id = p_source
     and exists (select 1 from public.material_links m2
                  where m2.material_id = ml.material_id and m2.node_id = p_target);
  update public.material_links ml set node_id = p_target
   where ml.node_id = p_source;
  get diagnostics v_materials = row_count;

  -- ⑧ 附件跟随（zf32 hotfix：必须在 §⑦ 软删之前执行——现网 nodes 软删触发器 trg_node_attachments_detach
  --    会把源节点在挂附件打成游离态 node_id=null+detached_at 并生成待归位 pending_items，
  --    先过户即可避开；已经游离的附件不强行复位）
  update public.attachments a
     set node_id = p_target, detached_at = null
   where a.node_id = p_source and a.detached_at is null;  -- 只过挂在挂的（attachments 无 deleted_at 列）
  get diagnostics v_attach = row_count;

  -- ⑦ 被合并方软删进回收站（子节点/区块/关联/附件均已过户，这里只打 deleted_at）——
  --    回收站（v_nodes deleted_at 非空）可查其内部 ID；不级联、不物删。
  update public.nodes n set deleted_at = now(), updated_at = now()
   where n.id = p_source;

  if public.fn_event_write_enabled('nodes') then
    insert into public.events (object_type, object_id, action, detail)
    values ('node', p_target, 'node_merge', jsonb_build_object(
      'nodeTitle', v_tgt.title,
      'sourceNode', p_source, 'sourceTitle', v_src.title,
      'keptBlocks', v_kept, 'trashedBlocks', v_trashed, 'childrenMoved', v_children,
      'relationsMoved', v_rel_moved, 'relationsInvalidated', v_rel_invalid,
      'pendingMoved', v_pending, 'materialsMoved', v_materials,
      'aliasesMoved', v_alias, 'attachmentsMoved', v_attach,
      'source', 'sql32'));
  end if;

  return jsonb_build_object(
    'merged', true, 'source', p_source, 'target', p_target,
    'keptBlocks', v_kept, 'trashedBlocks', v_trashed, 'childrenMoved', v_children,
    'relationsMoved', v_rel_moved, 'relationsInvalidated', v_rel_invalid,
    'pendingMoved', v_pending, 'materialsMoved', v_materials,
    'aliasesMoved', v_alias, 'attachmentsMoved', v_attach);
end $$;


--
-- Name: fn_node_move(uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_move(p_node uuid, p_new_parent uuid DEFAULT NULL::uuid, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_node public.nodes;
  v_parent public.nodes;
  v_sort int;
  v_sub int;
begin
  if p_node is null then
    raise exception 'p_node 必填';
  end if;

  -- 行锁 + 存在性（软删节点不可移动，先去回收站还原）
  select n.* into v_node from public.nodes n where n.id = p_node for update;
  if v_node.id is null then
    raise exception '节点不存在: %', p_node;
  end if;
  if v_node.deleted_at is not null then
    raise exception '节点「%」已在回收站，请先还原再移动', v_node.title;
  end if;

  -- 乐观锁三态（SQL #20 口径：不抛错，返回 conflict）
  if p_expect_rev is not null and v_node.rev is distinct from p_expect_rev then
    return jsonb_build_object('id', v_node.id, 'conflict', true, 'currentRev', v_node.rev);
  end if;

  if p_new_parent is not null then
    select n.* into v_parent from public.nodes n where n.id = p_new_parent;
    if v_parent.id is null then
      raise exception '目标父节点不存在: %', p_new_parent;
    end if;
    if v_parent.deleted_at is not null then
      raise exception '目标父节点「%」已在回收站，不能作为移动目标', v_parent.title;
    end if;
    if v_parent.module_id <> v_node.module_id then
      raise exception '暂不支持跨模块移动（「%」与「%」不在同一模块）', v_node.title, v_parent.title;
    end if;
    -- 循环拖拽防护：目标不得是自身或自身子孙（含已软删子孙，防还原后成环）
    if p_new_parent = p_node or exists (
      with recursive sub as (
        select c.id from public.nodes c where c.parent_id = p_node
        union all
        select c.id from public.nodes c join sub s on c.parent_id = s.id
      ) select 1 from sub where id = p_new_parent
    ) then
      raise exception '不能移动到自身或其子孙节点之下（会形成循环）';
    end if;
  end if;

  -- 落位到目标父末尾
  select coalesce(max(c.sort_index), 0) + 1 into v_sort
    from public.nodes c
   where c.module_id = v_node.module_id
     and c.deleted_at is null
     and c.id <> p_node
     and c.parent_id is not distinct from p_new_parent;

  update public.nodes n
     set parent_id = p_new_parent,
         sort_index = v_sort,
         updated_at = now()
   where n.id = p_node;

  -- 子树规模（含软删，供界面提示「连同 N 个子节点」）
  with recursive sub as (
    select c.id from public.nodes c where c.parent_id = p_node
    union all
    select c.id from public.nodes c join sub s on c.parent_id = s.id
  ) select count(*) into v_sub from sub;

  if public.fn_event_write_enabled('nodes') then
    insert into public.events (object_type, object_id, action, detail)
    values ('node', p_node, 'node_move', jsonb_build_object(
      'nodeTitle', v_node.title,
      'fromParent', v_node.parent_id, 'toParent', p_new_parent,
      'moduleId', v_node.module_id, 'subtree', v_sub, 'source', 'sql32'));
  end if;

  return jsonb_build_object(
    'moved', true, 'id', p_node,
    'parent_id', p_new_parent, 'sort_index', v_sort,
    'subtree', v_sub, 'rev', v_node.rev + 1);
end $$;


--
-- Name: fn_node_open(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_open(p_node uuid, p_detail jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.nodes; v_d jsonb; v_eid uuid;
begin
  select * into v_row from public.nodes where id = p_node;
  if v_row.id is null then raise exception '节点不存在: %', p_node; end if;
  if v_row.deleted_at is not null then raise exception '节点已删除，不能登记打开事件: %', p_node; end if;

  v_d := case when p_detail is null or jsonb_typeof(p_detail) <> 'object'
               then '{}'::jsonb else p_detail end;

  insert into public.events(object_type, object_id, action, detail)
  values ('nodes', p_node, 'node_open',
          v_d || jsonb_build_object(
            'field', 'node_open',
            'nodeTitle', v_row.title,
            'nodeNumber', v_row.number,
            'moduleId', v_row.module_id,
            'via', 'fn_node_open'))
  returning id into v_eid;

  return jsonb_build_object('ok', true, 'node', p_node, 'action', 'node_open', 'eventId', v_eid);
end $$;


--
-- Name: fn_node_purge(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_purge(p_node uuid, p_confirm text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row public.nodes;
  v_ids uuid[];
  v_active_sub int := 0;
  v_block_n int := 0;
  v_trash_n int := 0;
  v_rel_n int := 0;
  v_link_n int := 0;
  v_item_n int := 0;
  v_alias_n int := 0;
  v_attach_n int := 0;
  v_matlink_n int := 0;
  v_event_id uuid;
begin
  if p_confirm is distinct from 'PURGE' then
    raise exception '确认参数不正确：p_confirm 必须为 PURGE（本次传入 %）', coalesce(p_confirm, '空');
  end if;

  select * into v_row from public.nodes where id = p_node;
  if v_row.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'id', p_node);
  end if;
  if v_row.deleted_at is null then
    raise exception '只能物理清理已在回收站的节点（活跃节点请先用 fn_node_trash 软删）：%', v_row.title;
  end if;

  with recursive sub as (
    select id, deleted_at from public.nodes where id = p_node
    union all
    select n.id, n.deleted_at from public.nodes n join sub s on n.parent_id = s.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]),
         count(*) filter (where deleted_at is null)
    into v_ids, v_active_sub
    from sub;

  if v_active_sub > 0 then
    raise exception '该节点子树里还有 % 个活跃节点，拒绝物理清理：请先整棵子树软删', v_active_sub;
  end if;

  select count(*) into v_block_n   from public.blocks         where node_id = any(v_ids);
  select count(*) into v_trash_n   from public.blocks_trash   where node_id = any(v_ids);
  select count(*) into v_rel_n     from public.relations      where from_node = any(v_ids) or to_node = any(v_ids);
  select count(*) into v_link_n    from public.pending_links  where from_node = any(v_ids);
  select count(*) into v_item_n    from public.pending_items  where node_id = any(v_ids);
  select count(*) into v_alias_n   from public.node_alias     where node_id = any(v_ids);
  select count(*) into v_attach_n  from public.attachments    where node_id = any(v_ids);
  select count(*) into v_matlink_n from public.material_links where node_id = any(v_ids);

  delete from public.blocks_trash where node_id = any(v_ids);

  -- 显式清关联（不依赖 from_node 外键；问题来源的行也在这里一并删掉）
  delete from public.relations where from_node = any(v_ids) or to_node = any(v_ids);

  delete from public.nodes where id = p_node;

  insert into public.events(object_type, object_id, action, detail)
  values ('node', p_node, 'purge',
          jsonb_build_object(
            'number',       v_row.number,
            'title',        v_row.title,
            'moduleId',     v_row.module_id,
            'deletedAt',    v_row.deleted_at,
            'nodes',        coalesce(array_length(v_ids, 1), 0),
            'blocks',       v_block_n,
            'blocksTrash',  v_trash_n,
            'relations',    v_rel_n,
            'pendingLinks', v_link_n,
            'pendingItems', v_item_n,
            'aliases',      v_alias_n,
            'attachments',  v_attach_n,
            'materialLinks', v_matlink_n,
            'confirm',      p_confirm,
            'via',          'fn_node_purge',
            'at',           now()))
  returning id into v_event_id;

  return jsonb_build_object(
    'ok', true, 'id', p_node, 'title', v_row.title,
    'nodesPurged', coalesce(array_length(v_ids, 1), 0),
    'blocksPurged', v_block_n, 'blocksTrashPurged', v_trash_n,
    'relationsPurged', v_rel_n, 'pendingLinksPurged', v_link_n,
    'pendingItemsPurged', v_item_n, 'aliasesPurged', v_alias_n,
    'attachmentsDetached', v_attach_n, 'materialLinksPurged', v_matlink_n,
    'eventId', v_event_id);
end $$;


--
-- Name: fn_node_restore(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_restore(p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_ids uuid[]; v_n int; v_rev int; v_mod uuid;
begin
  if not exists (select 1 from public.nodes where id = p_node) then
    raise exception '节点不存在: %', p_node;
  end if;
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is not null) then
    return jsonb_build_object('nodeId', p_node, 'restored', 0, 'revivedRelations', 0, 'alreadyActive', true);
  end if;

  v_ids := public.fn_node_subtree_ids(p_node, true);
  update public.nodes set deleted_at = null, updated_at = now()
   where id = any(v_ids) and deleted_at is not null;
  get diagnostics v_n = row_count;

  select module_id into v_mod from public.nodes where id = p_node;
  update public.modules set archived_at = null, updated_at = now()
   where id = v_mod and archived_at is not null;

  v_rev := public.fn_relation_revive();

  perform public.fn_event_add('nodes', p_node, 'node_restore',
    jsonb_build_object('restored', v_n, 'revivedRelations', v_rev));

  return jsonb_build_object('nodeId', p_node, 'restored', v_n, 'revivedRelations', v_rev);
end $$;


--
-- Name: fn_node_role_set(uuid, text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_role_set(p_node uuid, p_role text, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_role text := btrim(coalesce(p_role, '')); v_id uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.nodes t where t.id = p_node) then
      raise exception '节点不存在: %', p_node;
    end if;
    perform 1 from public.nodes where id = p_node and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_node, 'conflict', true, 'currentRev',
        (select rev from public.nodes where id = p_node));
    end if;
  end if;

  if v_role = '' then v_role := '普通'; end if;
  if v_role not in ('普通', '索引页') then
    raise exception 'node_role 只接受 普通 / 索引页（收到 %）', p_role;
  end if;

  update public.nodes n set node_role = v_role, updated_at = now()
   where n.id = p_node returning n.id into v_id;
  if v_id is null then raise exception '节点不存在: %', p_node; end if;

  return jsonb_build_object('id', v_id, 'nodeRole', v_role);
end $$;


--
-- Name: fn_node_set_status(uuid, text, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_set_status(p_node uuid, p_status text, p_detail jsonb DEFAULT '{}'::jsonb, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_old public.nodes; v_new public.nodes; v_d jsonb; v_mute text; v_eid uuid;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.nodes t where t.id = p_node) then
      raise exception '节点不存在: %', p_node;
    end if;
    perform 1 from public.nodes where id = p_node and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_node, 'conflict', true, 'currentRev',
        (select rev from public.nodes where id = p_node));
    end if;
  end if;

  select * into v_old from public.nodes where id = p_node;
  if v_old.id is null then raise exception '节点不存在: %', p_node; end if;
  if p_status is null or p_status not in ('未整理','整理中','已整理','待补充','待确认') then
    raise exception '非法节点状态: %', p_status;
  end if;

  v_d := case when p_detail is null or jsonb_typeof(p_detail) <> 'object'
               then '{}'::jsonb else p_detail end;

  -- v3.2 起线上 nodes_log_event 会在 UPDATE 后自动写一条通用 node/update 流水；
  -- 本次要写的是带来源/界面/节点标题的语义事件，先静默触发器避免一条变更两行流水。
  -- 静默失败也要保证异常路径把会话设置还原（set_config(...,true) 是事务内生效）。
  v_mute := current_setting('app.silent_events', true);
  begin
    perform set_config('app.silent_events', 'on', true);
    update public.nodes
       set status = p_status, updated_at = now()
     where id = p_node
    returning * into v_new;
  exception when others then
    perform set_config('app.silent_events', coalesce(v_mute, ''), true);
    raise;
  end;
  perform set_config('app.silent_events', coalesce(v_mute, ''), true);

  -- BUG-109：状态流转必须把来源 / 界面 / 节点标题等 detail **原样**写进事件 detail jsonb
  insert into public.events(object_type, object_id, action, detail)
  values ('nodes', p_node, 'node_status',
          v_d || jsonb_build_object(
            'field',        'status',
            'status',       p_status,          -- 前端活动流按 detail.status 渲染「状态更新：X」
            'old_status',   v_old.status,
            'new_status',   p_status,
            'via',          'fn_node_set_status'))
  returning id into v_eid;

  return jsonb_build_object(
    'ok', true, 'node', p_node, 'status', p_status,
    'oldStatus', v_old.status, 'detail', v_d, 'eventId', v_eid);
end $$;


--
-- Name: fn_node_subtree_ids(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_subtree_ids(p_node uuid, p_include_deleted boolean DEFAULT false) RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with recursive t(id) as (
    select n.id
      from public.nodes n
     where n.id = p_node
       and (p_include_deleted or n.deleted_at is null)
    union all
    select c.id
      from public.nodes c
      join t on c.parent_id = t.id
     where (p_include_deleted or c.deleted_at is null)
  )
  select coalesce(array_agg(id), '{}'::uuid[]) from t;
$$;


--
-- Name: fn_node_trash(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_trash(p_node uuid, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_ids uuid[]; v_inv int; v_n int;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.nodes t where t.id = p_node) then
      raise exception '节点不存在: %', p_node;
    end if;
    perform 1 from public.nodes where id = p_node and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_node, 'conflict', true, 'currentRev',
        (select rev from public.nodes where id = p_node));
    end if;
  end if;

  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '节点不存在或已在回收站: %', p_node;
  end if;

  v_ids := public.fn_node_subtree_ids(p_node, false);
  v_inv := public.fn_relation_invalidate(null, p_node, 'node_trash');

  update public.nodes set deleted_at = now(), updated_at = now() where id = any(v_ids);
  get diagnostics v_n = row_count;

  perform public.fn_event_add('nodes', p_node, 'node_trash',
    jsonb_build_object('trashed', v_n, 'invalidatedRelations', v_inv));

  return jsonb_build_object('nodeId', p_node, 'trashed', v_n,
                            'invalidatedRelations', v_inv, 'recoverableDays', 30);
end $$;


--
-- Name: fn_node_update(uuid, jsonb, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_node_update(p_node uuid, p_patch jsonb, p_expect_rev integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_old public.nodes; v_new public.nodes; k text; v text; v_conf jsonb := '[]'::jsonb;
begin
  -- IT-09 乐观锁（SQL #20）：p_expect_rev 非空 → 锁行比对期望版本，不匹配整单回绝、不写入；
  -- 为 NULL → 跳过校验，既有调用（含 PostgREST 旧参数集）行为完全兼容
  if p_expect_rev is not null then
    if not exists (select 1 from public.nodes t where t.id = p_node) then
      raise exception '节点不存在: %', p_node;
    end if;
    perform 1 from public.nodes where id = p_node and rev = p_expect_rev for update;
    if not found then
      return jsonb_build_object('id', p_node, 'conflict', true, 'currentRev',
        (select rev from public.nodes where id = p_node));
    end if;
  end if;

  select * into v_old from public.nodes where id = p_node;
  if v_old.id is null then raise exception '节点不存在'; end if;

  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('title','number','path','status','mastery','bookmark_note','sort_index','tags',
                 'parent_id','position_note','source_page',
                 'source_type','source_ref','source_time','source_credibility') then
      raise exception '不允许修改字段: %', k;
    end if;
  end loop;

  if p_patch ? 'title' then
    if btrim(coalesce(p_patch->>'title', '')) = '' then raise exception '节点标题不能为空'; end if;
  end if;
  if p_patch ? 'status' then
    v := p_patch->>'status';
    if v not in ('未整理','整理中','已整理','待补充','待确认') then raise exception '非法节点状态: %', v; end if;
  end if;
  if p_patch ? 'mastery' then
    v := p_patch->>'mastery';
    if v not in ('未学','在学','能讲清') then raise exception '非法掌握状态: %', v; end if;
  end if;

  update public.nodes set
    title              = case when p_patch ? 'title'              then btrim(p_patch->>'title')           else title end,
    number             = case when p_patch ? 'number'             then nullif(btrim(p_patch->>'number'),'') else number end,
    path               = case when p_patch ? 'path'               then nullif(btrim(p_patch->>'path'),'')   else path end,
    status             = case when p_patch ? 'status'             then p_patch->>'status'                  else status end,
    mastery            = case when p_patch ? 'mastery'            then p_patch->>'mastery'                 else mastery end,
    bookmark_note      = case when p_patch ? 'bookmark_note'      then p_patch->>'bookmark_note'           else bookmark_note end,
    sort_index         = case when p_patch ? 'sort_index'         then (p_patch->>'sort_index')::int       else sort_index end,
    tags               = case when p_patch ? 'tags'               then array(select jsonb_array_elements_text(p_patch->'tags')) else tags end,
    parent_id          = case when p_patch ? 'parent_id'          then nullif(p_patch->>'parent_id','')::uuid else parent_id end,
    position_note      = case when p_patch ? 'position_note'      then nullif(btrim(p_patch->>'position_note'),'') else position_note end,
    source_page        = case when p_patch ? 'source_page'        then nullif(btrim(p_patch->>'source_page'),'')   else source_page end,
    source_type        = case when p_patch ? 'source_type'        then nullif(btrim(p_patch->>'source_type'),'')        else source_type end,
    source_ref         = case when p_patch ? 'source_ref'         then nullif(btrim(p_patch->>'source_ref'),'')         else source_ref end,
    source_time        = case when p_patch ? 'source_time'        then nullif(btrim(p_patch->>'source_time'),'')        else source_time end,
    source_credibility = case when p_patch ? 'source_credibility' then nullif(btrim(p_patch->>'source_credibility'),'') else source_credibility end,
    updated_at         = now()
  where id = p_node
  returning * into v_new;

  if v_new.number is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', n.id, 'title', n.title, 'number', n.number,
             'parentId', n.parent_id, 'createdAt', n.created_at) order by n.sort_index), '[]'::jsonb)
      into v_conf
      from public.nodes n
     where n.module_id = v_new.module_id and n.deleted_at is null
       and n.number = v_new.number and n.id <> v_new.id;
  end if;

  if v_old.status is distinct from v_new.status then
    perform public.fn_event_add('nodes', p_node, 'node_status',
      jsonb_build_object('field', 'status', 'old_status', v_old.status, 'new_status', v_new.status));
  end if;
  if v_old.mastery is distinct from v_new.mastery then
    perform public.fn_event_add('nodes', p_node, 'node_mastery',
      jsonb_build_object('field', 'mastery', 'old_status', v_old.mastery, 'new_status', v_new.mastery));
  end if;
  if v_old.bookmark_note is distinct from v_new.bookmark_note then
    perform public.fn_event_add('nodes', p_node, 'node_bookmark',
      jsonb_build_object('field', 'bookmark_note', 'old', v_old.bookmark_note, 'new', v_new.bookmark_note));
  end if;
  if v_old.tags is distinct from v_new.tags then
    perform public.fn_event_add('nodes', p_node, 'node_tags',
      jsonb_build_object('field', 'tags', 'old', to_jsonb(v_old.tags), 'new', to_jsonb(v_new.tags)));
  end if;
  if v_old.position_note is distinct from v_new.position_note then
    perform public.fn_event_add('nodes', p_node, 'node_position_note',
      jsonb_build_object('field', 'position_note', 'old', v_old.position_note, 'new', v_new.position_note));
  end if;
  if v_old.source_page is distinct from v_new.source_page then
    perform public.fn_event_add('nodes', p_node, 'node_source_page',
      jsonb_build_object('field', 'source_page', 'old', v_old.source_page, 'new', v_new.source_page));
  end if;
  if v_old.source_type is distinct from v_new.source_type
     or v_old.source_ref is distinct from v_new.source_ref
     or v_old.source_time is distinct from v_new.source_time
     or v_old.source_credibility is distinct from v_new.source_credibility then
    perform public.fn_event_add('nodes', p_node, 'node_source',
      jsonb_build_object('field', 'source_4',
                         'oldType', v_old.source_type, 'newType', v_new.source_type,
                         'oldRef', v_old.source_ref, 'newRef', v_new.source_ref,
                         'oldTime', v_old.source_time, 'newTime', v_new.source_time,
                         'oldCredibility', v_old.source_credibility, 'newCredibility', v_new.source_credibility));
  end if;
  if v_old.title is distinct from v_new.title or v_old.number is distinct from v_new.number
     or v_old.path is distinct from v_new.path or v_old.parent_id is distinct from v_new.parent_id then
    perform public.fn_event_add('nodes', p_node, 'node_update',
      jsonb_build_object('field', 'title/number/path/parent',
                         'oldTitle', v_old.title, 'newTitle', v_new.title,
                         'oldNumber', v_old.number, 'newNumber', v_new.number));
  end if;

  return to_jsonb(v_new) || jsonb_build_object(
    'numberConflict', v_conf, 'conflictCount', jsonb_array_length(v_conf));
end $$;


--
-- Name: fn_nodes_rebuild_path(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nodes_rebuild_path(p_module uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_name    text;
  v_total   int := 0;
  v_changed int := 0;
  r         record;
  v_path    text;
  v_chain   text;
  v_old     text;
begin
  select btrim(m.name) into v_name from public.modules m where m.id = p_module;
  if v_name is null then raise exception '模块不存在: %', p_module; end if;

  for r in select n.id from public.nodes n where n.module_id = p_module and n.deleted_at is null loop
    -- 祖先链：从本节点向上（含自身），最多 20 层
    with recursive up(id, parent_id, number, title, lvl) as (
      select n0.id, n0.parent_id, n0.number, n0.title, 1
        from public.nodes n0
       where n0.id = r.id
      union all
      select p.id, p.parent_id, p.number, p.title, up.lvl + 1
        from public.nodes p
        join up on p.id = up.parent_id
       where up.lvl < 20
    )
    select string_agg(
             concat_ws(' ',
               nullif(btrim(coalesce(u.number, '')), ''),
               nullif(btrim(coalesce(u.title, '')), '')
             ),
             ' / ' order by u.lvl desc)
      into v_chain
      from up u;

    -- 位置 = 模块名 / 祖先链
    v_path := nullif(btrim(concat_ws(' / ',
                nullif(btrim(coalesce(v_name, '')), ''),
                nullif(btrim(coalesce(v_chain, '')), '')
              )), '');

    v_total := v_total + 1;
    select n1.path into v_old from public.nodes n1 where n1.id = r.id;
    if v_path is not null and v_old is distinct from v_path then
      update public.nodes set path = v_path, updated_at = now() where id = r.id;
      v_changed := v_changed + 1;
    end if;
  end loop;

  return jsonb_build_object('module', p_module, 'moduleName', v_name,
                            'nodes', v_total, 'changed', v_changed);
end $$;


--
-- Name: fn_pending_convert(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_convert(p_id uuid, p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items; v_block uuid; v_sort int; v_content text; v_node public.nodes;
begin
  select * into v_item from public.pending_items where id = p_id;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_id; end if;
  if v_item.deleted_at is not null then raise exception '该条目已删除，不能转为补充内容: %', p_id; end if;
  if v_item.resolved_at is not null then raise exception '该条目已处理，请先撤回再转换: %', p_id; end if;

  select * into v_node from public.nodes where id = p_node and deleted_at is null;
  if v_node.id is null then raise exception '目标节点不存在或已删除: %', p_node; end if;

  v_content := v_item.text ||
    case when coalesce(v_item.source_note, '') <> ''
         then E'\n\n来源备注：' || v_item.source_note else '' end;

  select coalesce(max(sort_index) + 1, 0) into v_sort from public.blocks where node_id = p_node;

  insert into public.blocks(node_id, type, title, content, sort_index)
    values (p_node, '自定义', '收件箱转入', v_content, v_sort)
    returning id into v_block;

  update public.pending_items
     set resolved_at = now(), handled_as = 'convert', handled_node_id = p_node, handled_at = now()
   where id = p_id;

  perform public.fn_event_add('pending', p_id, 'convert',
    jsonb_build_object('blockId', v_block, 'nodeId', p_node, 'nodeNumber', v_node.number));

  return jsonb_build_object('ok', true, 'id', p_id, 'handledAs', 'convert',
    'nodeId', p_node, 'blockId', v_block,
    'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_pending_create_node(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_create_node(p_id uuid, p_module uuid, p_title text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items; v_block uuid; v_node uuid; v_title text; v_content text; v_mod public.modules;
begin
  select * into v_item from public.pending_items where id = p_id;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_id; end if;
  if v_item.deleted_at is not null then raise exception '该条目已删除，不能新建节点: %', p_id; end if;
  if v_item.resolved_at is not null then raise exception '该条目已处理，请先撤回再新建: %', p_id; end if;

  select * into v_mod from public.modules where id = p_module and archived_at is null;
  if v_mod.id is null then raise exception '目标模块不存在或已归档: %', p_module; end if;

  v_title := coalesce(nullif(btrim(coalesce(p_title, '')), ''),
                      nullif(btrim(left(v_item.text, 40)), ''),
                      '收件箱新建节点');

  insert into public.nodes(module_id, title, status, sort_index)
    values (p_module, v_title, '未整理',
            coalesce((select max(sort_index) + 1 from public.nodes where module_id = p_module), 0))
    returning id into v_node;

  v_content := v_item.text ||
    case when coalesce(v_item.source_note, '') <> ''
         then E'\n\n来源备注：' || v_item.source_note else '' end;

  insert into public.blocks(node_id, type, title, content, sort_index)
    values (v_node, '自定义', '收件箱原文', v_content, 0)
    returning id into v_block;

  update public.pending_items
     set resolved_at = now(), handled_as = 'create_node', handled_node_id = v_node, handled_at = now()
   where id = p_id;

  perform public.fn_event_add('pending', p_id, 'create_node',
    jsonb_build_object('nodeId', v_node, 'blockId', v_block, 'moduleId', p_module, 'title', v_title));

  return jsonb_build_object('ok', true, 'id', p_id, 'handledAs', 'create_node',
    'nodeId', v_node, 'blockId', v_block, 'title', v_title,
    'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_pending_delete(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_delete(p_id uuid, p_reason text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_item from public.pending_items where id = p_id;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_id; end if;
  if v_item.deleted_at is not null then
    return jsonb_build_object('ok', false, 'alreadyDeleted', true, 'id', p_id,
      'remaining', public.fn_pending_remaining(),
      'deletedCount', (select count(*)::int from public.pending_items where deleted_at is not null));
  end if;
  if v_item.resolved_at is not null then
    raise exception '该条目已处理（标记已确认 / 已转出），请先撤回再删除: %', p_id;
  end if;

  update public.pending_items
     set deleted_at = now(), delete_reason = v_reason
   where id = p_id;

  perform public.fn_event_add('pending', p_id, 'delete',
    jsonb_build_object('soft', true, 'sourceType', v_item.source_type, 'nodeId', v_item.node_id,
                       'reason', v_reason, 'text', left(v_item.text, 200),
                       'note', v_item.source_note, 'createdAt', v_item.created_at));

  return jsonb_build_object('ok', true, 'id', p_id, 'deleted', true,
    'sourceType', v_item.source_type, 'reason', v_reason,
    'remaining', public.fn_pending_remaining(),
    'inboxRemaining', (select count(*)::int from public.v_pending_live where source_type = 'inbox'),
    'deletedCount', (select count(*)::int from public.pending_items where deleted_at is not null));
end $$;


--
-- Name: fn_pending_deleted_list(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_deleted_list(p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with d as (
    select p.id, p.source_type, p.node_id, p.text, p.source_note,
           p.delete_reason, p.deleted_at, p.handled_as,
           n.title as node_title, n.number as node_number
      from public.pending_items p
      left join public.nodes n on n.id = p.node_id
     where p.deleted_at is not null
     order by p.deleted_at desc
     limit greatest(coalesce(p_limit, 200), 1)
  )
  select jsonb_build_object(
    'total', (select count(*)::int from public.pending_items where deleted_at is not null),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'sourceType', d.source_type, 'nodeId', d.node_id,
        'nodeTitle', d.node_title, 'nodeNumber', d.node_number, 'text', d.text,
        'note', d.source_note, 'sourceNote', d.source_note,
        'deleteReason', d.delete_reason, 'deletedAt', d.deleted_at,
        'handledAs', d.handled_as)
      order by d.deleted_at desc) from d), '[]'::jsonb));
$$;


--
-- Name: fn_pending_handled_list(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_handled_list(p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with h as (
    select p.id, p.source_type, p.node_id, p.text, p.source_note,
           p.handled_as, p.handled_node_id, p.handled_at, p.resolved_at,
           n.title as node_title, n.number as node_number
      from public.pending_items p
      left join public.nodes n on n.id = p.node_id
     where p.resolved_at is not null and p.deleted_at is null
     order by p.resolved_at desc
     limit greatest(coalesce(p_limit, 200), 1)
  )
  select jsonb_build_object(
    'total', (select count(*)::int from public.pending_items where resolved_at is not null and deleted_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'sourceType', h.source_type, 'nodeId', h.node_id,
        'nodeTitle', h.node_title, 'nodeNumber', h.node_number, 'text', h.text,
        'note', h.source_note, 'handledAs', h.handled_as,
        'handledNodeId', h.handled_node_id, 'handledAt', coalesce(h.handled_at, h.resolved_at))
      order by coalesce(h.handled_at, h.resolved_at) desc) from h), '[]'::jsonb));
$$;


--
-- Name: fn_pending_list(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_list() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'total', (select count(*)::int from public.v_pending_live),
    'counts', jsonb_build_object(
      'inbox',      (select count(*)::int from public.v_pending_live where source_type = 'inbox'),
      'block',      (select count(*)::int from public.v_pending_live where source_type = 'block'),
      'status',     (select count(*)::int from public.v_pending_live where source_type = 'status'),
      'attachment', (select count(*)::int from public.v_pending_live where source_type = 'attachment')),
    'deletedCount', (select count(*)::int from public.pending_items where deleted_at is not null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'sourceType', l.source_type, 'sourceId', l.source_id, 'nodeId', l.node_id,
        'nodeTitle', l.node_title, 'nodeNumber', l.node_number, 'text', l.text,
        'note', l.source_note, 'sourceNote', l.source_note,
        'createdAt', l.created_at) order by l.created_at)
      from public.v_pending_live l), '[]'::jsonb));
$$;


--
-- Name: fn_pending_remaining(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_remaining() RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select count(*)::int from public.v_pending_live;
$$;


--
-- Name: fn_pending_reopen(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_reopen(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_res jsonb;
  v_detail jsonb;
  v_mode text := '';
  v_block uuid;
  v_node uuid;
  v_block_state text := 'none';
  v_node_state text := 'none';
begin
  -- 原语义逐字透传：缺失/已删除条目在 _bak40 内抛 P0001；已是待确认
  -- 返 {ok:false, alreadyPending:true}（reopened 非 true），直接原样返回。
  v_res := public.fn_pending_reopen_bak40(p_id);
  if coalesce((v_res ->> 'reopened')::boolean, false) is not true then
    return v_res;
  end if;

  -- 取该条目最近一次转出留痕：mod-b76 markConverted 把 mode/blockId/nodeId
  -- 落在 events detail（pending_convert；存资料另有 pending_material 留痕）。
  select e.detail into v_detail
    from public.events e
   where e.object_type = 'pending'
     and e.object_id = p_id
     and e.action in ('pending_convert', 'pending_material')
   order by e.created_at desc
   limit 1;

  if v_detail is null then
    -- 无转出留痕：不猜、不动，如实上报（条目仍已正常回箱）
    return v_res || jsonb_build_object('rolledBack', jsonb_build_object(
      'mode', 'unknown', 'block', 'noTrace', 'node', 'noTrace',
      'blockId', '', 'nodeId', ''));
  end if;

  v_mode := coalesce(nullif(v_detail ->> 'mode', ''),
                     case when v_detail ? 'materialId' then 'material' else 'unknown' end);

  begin v_block := nullif(trim(v_detail ->> 'blockId'), '')::uuid;
  exception when others then v_block := null; end;
  begin v_node := nullif(trim(v_detail ->> 'nodeId'), '')::uuid;
  exception when others then v_node := null; end;

  if v_mode = 'block' then
    -- fn_block_delete 是 move 模式（blocks → blocks_trash），blocks 行在 = 存活
    if v_block is null then
      v_block_state := 'noId';
    elsif exists (select 1 from public.blocks b where b.id = v_block) then
      perform public.fn_block_delete(v_block);
      v_block_state := 'rolledBack';
    else
      v_block_state := 'alreadyGone';
    end if;
  elsif v_mode = 'node' then
    -- fn_node_trash 是软删（deleted_at 置位），已回收跳过 = 缺陷② 幂等护栏
    if v_node is null then
      v_node_state := 'noId';
    elsif exists (select 1 from public.nodes n where n.id = v_node and n.deleted_at is null) then
      perform public.fn_node_trash(v_node);
      v_node_state := 'rolledBack';
    else
      v_node_state := 'alreadyGone';
    end if;
  end if;
  -- mode='material'：保持现行「资料副本仍在资料库」语义，两态均 none

  return v_res || jsonb_build_object('rolledBack', jsonb_build_object(
    'mode', v_mode,
    'block', v_block_state,
    'node', v_node_state,
    'blockId', coalesce(v_block::text, ''),
    'nodeId', coalesce(v_node::text, '')));
end;
$$;


--
-- Name: fn_pending_reopen_bak40(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_reopen_bak40(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items; v_prev text;
begin
  select * into v_item from public.pending_items where id = p_id;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_id; end if;
  if v_item.deleted_at is not null then
    raise exception '该条目已删除，请用 fn_pending_restore 恢复，不走撤回: %', p_id;
  end if;
  if v_item.resolved_at is null then
    return jsonb_build_object('ok', false, 'reopened', false, 'alreadyPending', true, 'id', p_id,
      'remaining', public.fn_pending_remaining());
  end if;

  v_prev := coalesce(v_item.handled_as, 'resolve');

  update public.pending_items
     set resolved_at = null, handled_as = null, handled_node_id = null, handled_at = null
   where id = p_id;

  perform public.fn_event_add('pending', p_id, 'reopen',
    jsonb_build_object('previous', v_prev, 'handledNodeId', v_item.handled_node_id));

  return jsonb_build_object('ok', true, 'id', p_id, 'reopened', true, 'previous', v_prev,
    'remaining', public.fn_pending_remaining(),
    'inboxCount', (select count(*)::int from public.v_pending_live where source_type = 'inbox'));
end $$;


--
-- Name: fn_pending_resolve(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_resolve(p_item uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items; v_bid uuid; v_res int;
begin
  select * into v_item from public.pending_items where id = p_item;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_item; end if;
  if v_item.deleted_at is not null then raise exception '该条目已删除，请先恢复再确认: %', p_item; end if;
  if v_item.resolved_at is not null then
    return jsonb_build_object('resolved', false, 'alreadyResolved', true,
                              'remaining', public.fn_pending_remaining());
  end if;

  update public.pending_items
     set resolved_at = now(), handled_as = 'resolve', handled_at = now()
   where id = p_item and resolved_at is null;
  get diagnostics v_res = row_count;

  if v_item.source_type = 'block' then
    select b.id into v_bid from public.blocks b
     where (v_item.source_id is not null and b.id = v_item.source_id)
        or (v_item.source_id is null and b.node_id = v_item.node_id and b.content = v_item.text)
     limit 1;
    if v_bid is not null then perform public.fn_block_delete(v_bid); end if;
  end if;

  perform public.fn_event_add('pending', p_item, 'resolve',
    jsonb_build_object('sourceType', v_item.source_type, 'blockId', v_bid, 'handledAs', 'resolve'));

  return jsonb_build_object('id', p_item, 'resolved', v_res > 0, 'handledAs', 'resolve',
                            'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_pending_resolve_node(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_resolve_node(p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_bid uuid; v_res int; v_block_res int := 0;
begin
  if not exists (select 1 from public.nodes where id = p_node) then
    raise exception '节点不存在: %', p_node;
  end if;

  for v_bid in
    select distinct b.id
      from public.blocks b
      join public.pending_items p
        on p.source_type = 'block' and p.resolved_at is null and p.deleted_at is null
           and ((p.source_id is not null and p.source_id = b.id)
                or (p.source_id is null and p.node_id = b.node_id and p.text = b.content))
     where b.node_id = p_node or p.node_id = p_node
  loop
    perform public.fn_block_delete(v_bid);
    v_block_res := v_block_res + 1;
  end loop;

  update public.pending_items p
     set resolved_at = now(), handled_as = 'resolve', handled_at = now()
   where p.resolved_at is null and p.deleted_at is null
     and (p.node_id = p_node
          or (p.source_type = 'block' and exists (
                select 1 from public.blocks b
                 where b.node_id = p_node and b.id = p.source_id)));

  get diagnostics v_res = row_count;

  return jsonb_build_object('nodeId', p_node, 'resolved', v_res,
                            'blocksTrashed', v_block_res,
                            'remaining', public.fn_pending_remaining());
end $$;


--
-- Name: fn_pending_restore(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pending_restore(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.pending_items;
begin
  select * into v_item from public.pending_items where id = p_id;
  if v_item.id is null then raise exception '待确认条目不存在: %', p_id; end if;
  if v_item.deleted_at is null then
    return jsonb_build_object('ok', false, 'notDeleted', true, 'id', p_id,
      'remaining', public.fn_pending_remaining());
  end if;

  update public.pending_items set deleted_at = null, delete_reason = null where id = p_id;

  perform public.fn_event_add('pending', p_id, 'restore',
    jsonb_build_object('sourceType', v_item.source_type, 'reason', v_item.delete_reason));

  return jsonb_build_object('ok', true, 'id', p_id, 'restored', true,
    'remaining', public.fn_pending_remaining(),
    'deletedCount', (select count(*)::int from public.pending_items where deleted_at is not null));
end $$;


--
-- Name: fn_project_archive(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_archive(p_project uuid, p_archived boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_row public.projects;
begin
  select * into v_row from public.projects where id = p_project;
  if v_row.id is null then raise exception '项目不存在：%', p_project; end if;
  if v_row.deleted_at is not null then raise exception '项目已删除，无法归档/取消归档：%', p_project; end if;

  update public.projects
     set archived_at = case when coalesce(p_archived, true) then now() else null end,
         updated_at  = now()
   where id = p_project;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', p_project, case when coalesce(p_archived, true) then 'project_archive' else 'project_unarchive' end,
          jsonb_build_object('archived', coalesce(p_archived, true), 'via', 'fn_project_archive', 'at', now()));

  return jsonb_build_object('ok', true, 'id', p_project, 'archived', coalesce(p_archived, true),
                            'archivedAt', (select archived_at from public.projects where id = p_project));
end $$;


--
-- Name: fn_project_blind_create(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_blind_create(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_title text;
  v_note text;
  v_project uuid;
  v_pname text := '';
  v_row public.project_blind_items;
  v_allowed constant text[] := array['title','note','project_id'];
  v_k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '盲区条目参数必须是 JSON 对象，允许键: %', array_to_string(v_allowed, '/');
  end if;
  for v_k in select k from jsonb_object_keys(p) as k loop
    if not (v_k = any(v_allowed)) then
      raise exception '不允许的盲区条目参数: %（允许 %）', v_k, array_to_string(v_allowed, '/');
    end if;
  end loop;

  -- title：trim 后必填、≤200 字
  v_title := nullif(btrim(coalesce(p ->> 'title', '')), '');
  if v_title is null then
    raise exception '条目名称必填';
  end if;
  if length(v_title) > 200 then
    raise exception '条目名称最长 200 字，收到 % 字', length(v_title);
  end if;

  -- note：可空（空串合法），≤2000 字；类型只收字符串/null
  if p ? 'note' and jsonb_typeof(p -> 'note') not in ('string', 'null') then
    raise exception 'note 必须是字符串或 null，不接受 %', jsonb_typeof(p -> 'note');
  end if;
  v_note := coalesce(p ->> 'note', '');
  if length(v_note) > 2000 then
    raise exception '补充说明最长 2000 字，收到 % 字', length(v_note);
  end if;

  -- project_id：可空；给了必须存在且未软删；project_name 服务端实查快照
  if p ? 'project_id' and jsonb_typeof(p -> 'project_id') = 'string' then
    begin
      v_project := (p ->> 'project_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'project_id 不是合法 uuid: %', p ->> 'project_id';
    end;
    select pr.name into v_pname from public.projects pr
     where pr.id = v_project and pr.deleted_at is null;
    if v_pname is null then
      raise exception '来源项目不存在或已删除: %', v_project;
    end if;
  end if;

  insert into public.project_blind_items (title, note, project_id, project_name)
  values (v_title, v_note, v_project, v_pname)
  returning * into v_row;

  return to_jsonb(v_row);
end $$;


--
-- Name: fn_project_blind_list(text, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_blind_list(p_status text DEFAULT NULL::text, p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_limit int;
  v_out jsonb;
begin
  if p_status is not null and p_status not in ('pending','assigned','dismissed') then
    raise exception 'p_status 只接受 pending（待确认）/ assigned（已归属）/ dismissed（已驳回）或 null（全部），收到: %', p_status;
  end if;
  v_limit := greatest(1, least(coalesce(p_limit, 200), 1000));

  select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc), '[]'::jsonb)
    into v_out
    from (select i.id, i.title, i.note, i.project_id, i.project_name,
                 pr.name as project_name_current,
                 i.status, i.created_at, i.resolved_at
            from public.project_blind_items i
            left join public.projects pr on pr.id = i.project_id
           where (p_status is null or i.status = p_status)
           order by i.created_at desc
           limit v_limit) as v;

  return jsonb_build_object('items', v_out, 'status', p_status, 'limit', v_limit);
end $$;


--
-- Name: fn_project_blind_resolve(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_blind_resolve(p_item uuid, p_action text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.project_blind_items;
  v_new text;
  v_changed boolean;
begin
  if p_item is null then
    raise exception 'p_item 必填';
  end if;
  if p_action is null or p_action not in ('assign','dismiss') then
    raise exception 'p_action 只接受 assign（确认归属）/ dismiss（驳回），收到: %', coalesce(p_action, '∅');
  end if;
  v_new := case p_action when 'assign' then 'assigned' else 'dismissed' end;

  select i.* into v_row from public.project_blind_items i where i.id = p_item;
  if v_row.id is null then
    raise exception '盲区条目不存在: %', p_item;
  end if;

  -- 幂等：已是目标状态 → changed:false 原样返回（重复点击/重放不重复记账）
  if v_row.status = v_new then
    return to_jsonb(v_row) || jsonb_build_object('changed', false);
  end if;

  update public.project_blind_items i
     set status = v_new,
         resolved_at = now(),
         note = case when nullif(btrim(coalesce(p_note, '')), '') is not null
                     then btrim(p_note) else i.note end
   where i.id = v_row.id
   returning i.* into v_row;
  v_changed := true;

  return to_jsonb(v_row) || jsonb_build_object('changed', v_changed);
end $$;


--
-- Name: fn_project_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_delete(p_project uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row   public.projects;
  v_ts    timestamptz := now();
  v_rel_n int := 0;
begin
  select * into v_row from public.projects where id = p_project;
  if v_row.id is null then raise exception '项目不存在：%', p_project; end if;
  if v_row.deleted_at is not null then
    return jsonb_build_object('ok', true, 'already', true, 'id', p_project, 'recoverableDays', 30);
  end if;

  update public.relations r
     set invalidated_at = v_ts, invalidated_reason = 'project_trash'
   where ((r.subject_type = 'project' and r.from_node = p_project)
       or (r.to_type = 'project' and r.to_node = p_project))
     and r.invalidated_at is null;
  get diagnostics v_rel_n = row_count;

  update public.projects set deleted_at = v_ts, updated_at = v_ts where id = p_project;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', p_project, 'project_trash',
          jsonb_build_object('name', v_row.name, 'relationsInvalidated', v_rel_n,
                             'via', 'fn_project_delete', 'at', v_ts));

  return jsonb_build_object('ok', true, 'id', p_project, 'relationsInvalidated', v_rel_n,
                            'deletedAt', v_ts, 'recoverableDays', 30);
end $$;


--
-- Name: fn_project_deliverable_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_deliverable_delete(p_deliverable uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_refs int;
begin
  if p_deliverable is null then
    raise exception 'p_deliverable 必填';
  end if;
  select d.id into v_id from public.project_deliverables d where d.id = p_deliverable;
  if v_id is null then
    raise exception '产出物不存在或已删除: %', p_deliverable;
  end if;
  select count(*) into v_refs from public.deliverable_refs r where r.deliverable_id = v_id;
  delete from public.project_deliverables d where d.id = v_id;  -- 引用随 on delete cascade 同行
  return jsonb_build_object('deleted', true, 'id', v_id, 'refsCascaded', v_refs);
end $$;


--
-- Name: fn_project_deliverable_link(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_deliverable_link(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_deliv uuid;
  v_kind text;
  v_node uuid;
  v_question uuid;
  v_note text;
  v_row public.deliverable_refs;
  v_existed boolean := false;
  v_allowed constant text[] := array['deliverable_id','ref_kind','node_id','question_id','note'];
  v_k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '引用参数必须是 JSON 对象，允许键: %', array_to_string(v_allowed, '/');
  end if;
  for v_k in select k from jsonb_object_keys(p) as k loop
    if not (v_k = any(v_allowed)) then
      raise exception '不允许的引用参数: %（允许 %）', v_k, array_to_string(v_allowed, '/');
    end if;
  end loop;

  -- deliverable_id：必填、存在
  if jsonb_typeof(p -> 'deliverable_id') is distinct from 'string' then
    raise exception 'deliverable_id 必填（字符串 uuid）';
  end if;
  begin
    v_deliv := (p ->> 'deliverable_id')::uuid;
  exception when invalid_text_representation then
    raise exception 'deliverable_id 不是合法 uuid: %', p ->> 'deliverable_id';
  end;
  if not exists (select 1 from public.project_deliverables d where d.id = v_deliv) then
    raise exception '产出物不存在或已删除: %', v_deliv;
  end if;

  -- ref_kind：node / question
  v_kind := nullif(btrim(coalesce(p ->> 'ref_kind', '')), '');
  if v_kind is null or v_kind not in ('node','question') then
    raise exception 'ref_kind 只接受 node（知识节点）/ question（面试问题），收到: %', coalesce(p ->> 'ref_kind', '∅');
  end if;

  -- 目标二选一，按 kind 取对应键、另一键必须缺省/null
  if v_kind = 'node' then
    if jsonb_typeof(p -> 'node_id') is distinct from 'string' then
      raise exception 'ref_kind=node 时 node_id 必填（字符串 uuid）';
    end if;
    if p ? 'question_id' and jsonb_typeof(p -> 'question_id') <> 'null' then
      raise exception 'ref_kind=node 时不得同时给 question_id';
    end if;
    begin
      v_node := (p ->> 'node_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'node_id 不是合法 uuid: %', p ->> 'node_id';
    end;
    if not exists (select 1 from public.nodes n where n.id = v_node and n.deleted_at is null) then
      raise exception '知识节点不存在或已删除: %', v_node;
    end if;
  else
    if jsonb_typeof(p -> 'question_id') is distinct from 'string' then
      raise exception 'ref_kind=question 时 question_id 必填（字符串 uuid）';
    end if;
    if p ? 'node_id' and jsonb_typeof(p -> 'node_id') <> 'null' then
      raise exception 'ref_kind=question 时不得同时给 node_id';
    end if;
    begin
      v_question := (p ->> 'question_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'question_id 不是合法 uuid: %', p ->> 'question_id';
    end;
    -- zf30 hotfix: interviews 表无 deleted_at 列（全链无补列设计，自检段仅断言表存在、清理段为硬 delete），此处仅校验存在性
    if not exists (select 1 from public.interviews iv where iv.id = v_question) then
      raise exception '面试问题不存在: %', v_question;
    end if;
  end if;

  -- note：可空，≤2000 字
  if p ? 'note' and jsonb_typeof(p -> 'note') not in ('string', 'null') then
    raise exception 'note 必须是字符串或 null，不接受 %', jsonb_typeof(p -> 'note');
  end if;
  v_note := coalesce(p ->> 'note', '');
  if length(v_note) > 2000 then
    raise exception '引用备注最长 2000 字，收到 % 字', length(v_note);
  end if;

  -- 幂等：同产出物同目标已存在 → 更新备注，标 existed:true（重复标注不产生重复行）
  select r.* into v_row from public.deliverable_refs r
   where r.deliverable_id = v_deliv
     and ((v_kind = 'node' and r.ref_kind = 'node' and r.node_id = v_node)
       or (v_kind = 'question' and r.ref_kind = 'question' and r.question_id = v_question));
  if v_row.id is not null then
    v_existed := true;
    update public.deliverable_refs r set note = v_note where r.id = v_row.id
     returning r.* into v_row;
  else
    insert into public.deliverable_refs (deliverable_id, ref_kind, node_id, question_id, note)
    values (v_deliv, v_kind, v_node, v_question, v_note)
    returning * into v_row;
  end if;

  return to_jsonb(v_row) || jsonb_build_object('linked', true, 'existed', v_existed);
end $$;


--
-- Name: fn_project_deliverable_unlink(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_deliverable_unlink(p_ref uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
begin
  if p_ref is null then
    raise exception 'p_ref 必填';
  end if;
  select r.id into v_id from public.deliverable_refs r where r.id = p_ref;
  if v_id is null then
    raise exception '引用不存在或已删除: %', p_ref;
  end if;
  delete from public.deliverable_refs r where r.id = v_id;
  return jsonb_build_object('deleted', true, 'id', v_id);
end $$;


--
-- Name: fn_project_deliverable_upsert(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_deliverable_upsert(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_project uuid;
  v_title text;
  v_body text;
  v_sort int;
  v_has_sort boolean;
  v_row public.project_deliverables;
  v_allowed constant text[] := array['id','project_id','title','body','sort_index'];
  v_k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '产出物参数必须是 JSON 对象，允许键: %', array_to_string(v_allowed, '/');
  end if;
  for v_k in select k from jsonb_object_keys(p) as k loop
    if not (v_k = any(v_allowed)) then
      raise exception '不允许的产出物参数: %（允许 %）', v_k, array_to_string(v_allowed, '/');
    end if;
  end loop;

  -- id：可空；给了必须存在（改），不给即插
  if p ? 'id' and jsonb_typeof(p -> 'id') = 'string' then
    begin
      v_id := (p ->> 'id')::uuid;
    exception when invalid_text_representation then
      raise exception 'id 不是合法 uuid: %', p ->> 'id';
    end;
    if not exists (select 1 from public.project_deliverables d where d.id = v_id) then
      raise exception '产出物不存在或已删除: %', v_id;
    end if;
  end if;

  -- project_id：新建必填；改时缺省沿用原项目（不允许跨项目挪条目，删了重建）
  if v_id is not null and not (p ? 'project_id') then
    select d.project_id into v_project from public.project_deliverables d where d.id = v_id;
  else
    if jsonb_typeof(p -> 'project_id') is distinct from 'string' then
      raise exception 'project_id 必填（字符串 uuid）';
    end if;
    begin
      v_project := (p ->> 'project_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'project_id 不是合法 uuid: %', p ->> 'project_id';
    end;
  end if;
  if not exists (select 1 from public.projects pr where pr.id = v_project and pr.deleted_at is null) then
    raise exception '项目不存在或已删除: %', v_project;
  end if;
  if v_id is not null and v_project <> (select d.project_id from public.project_deliverables d where d.id = v_id) then
    raise exception '不支持把产出物挪到别的项目（请删除后在新项目重建）';
  end if;

  -- title：trim 后必填、≤120 字（与前端卡片截断口径一致）
  v_title := nullif(btrim(coalesce(p ->> 'title', '')), '');
  if v_title is null then
    raise exception '产出物名称必填';
  end if;
  if length(v_title) > 120 then
    raise exception '产出物名称最长 120 字，收到 % 字', length(v_title);
  end if;

  -- body：可空（空串合法），≤4000 字；类型只收字符串/null
  if p ? 'body' and jsonb_typeof(p -> 'body') not in ('string', 'null') then
    raise exception 'body 必须是字符串或 null，不接受 %', jsonb_typeof(p -> 'body');
  end if;
  v_body := coalesce(p ->> 'body', '');
  if length(v_body) > 4000 then
    raise exception '产出物正文最长 4000 字，收到 % 字', length(v_body);
  end if;

  -- sort_index：只收数字；缺省追加到末尾（max+1）
  v_has_sort := p ? 'sort_index' and jsonb_typeof(p -> 'sort_index') = 'number';
  if p ? 'sort_index' and jsonb_typeof(p -> 'sort_index') not in ('number', 'null') then
    raise exception 'sort_index 必须是数字或 null，不接受 %', jsonb_typeof(p -> 'sort_index');
  end if;
  if v_has_sort then
    v_sort := (p ->> 'sort_index')::int;
  elsif v_id is not null then
    select d.sort_index into v_sort from public.project_deliverables d where d.id = v_id;
  else
    select coalesce(max(d.sort_index), 0) + 1 into v_sort
      from public.project_deliverables d where d.project_id = v_project;
  end if;

  if v_id is not null then
    update public.project_deliverables d
       set title = v_title, body = v_body, sort_index = v_sort, updated_at = now()
     where d.id = v_id
     returning d.* into v_row;
  else
    insert into public.project_deliverables (project_id, title, body, sort_index)
    values (v_project, v_title, v_body, v_sort)
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end $$;


--
-- Name: fn_project_field_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_field_delete(p_field uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
begin
  if p_field is null then
    raise exception 'p_field 必填';
  end if;
  select f.id into v_id from public.project_fields f where f.id = p_field;
  if v_id is null then
    raise exception '字段不存在或已删除: %', p_field;
  end if;
  delete from public.project_fields f where f.id = v_id;
  return jsonb_build_object('deleted', true, 'id', v_id);
end $$;


--
-- Name: fn_project_field_upsert(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_field_upsert(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_project uuid;
  v_key text;
  v_value text;
  v_sort int;
  v_has_sort boolean;
  v_id uuid;
  v_row public.project_fields;
  v_allowed constant text[] := array['project_id','field_key','field_value','sort_index'];
  v_k text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '字段参数必须是 JSON 对象，允许键: %', array_to_string(v_allowed, '/');
  end if;
  for v_k in select k from jsonb_object_keys(p) as k loop
    if not (v_k = any(v_allowed)) then
      raise exception '不允许的字段参数: %（允许 %）', v_k, array_to_string(v_allowed, '/');
    end if;
  end loop;

  -- project_id：必填、合法 uuid、项目存在且未软删
  if jsonb_typeof(p -> 'project_id') is distinct from 'string' then
    raise exception 'project_id 必填（字符串 uuid）';
  end if;
  begin
    v_project := (p ->> 'project_id')::uuid;
  exception when invalid_text_representation then
    raise exception 'project_id 不是合法 uuid: %', p ->> 'project_id';
  end;
  if not exists (select 1 from public.projects where id = v_project and deleted_at is null) then
    raise exception '项目不存在或已删除: %', v_project;
  end if;

  -- field_key：trim 后必填、≤60 字
  v_key := nullif(btrim(coalesce(p ->> 'field_key', '')), '');
  if v_key is null then
    raise exception '字段名称必填';
  end if;
  if length(v_key) > 60 then
    raise exception '字段名称最长 60 字，收到 % 字', length(v_key);
  end if;

  -- field_value：可空（空串合法，表示「先建档后补值」），≤2000 字；类型只收字符串/null
  if p ? 'field_value' and jsonb_typeof(p -> 'field_value') not in ('string', 'null') then
    raise exception 'field_value 必须是字符串或 null，不接受 %', jsonb_typeof(p -> 'field_value');
  end if;
  v_value := coalesce(p ->> 'field_value', '');
  if length(v_value) > 2000 then
    raise exception '字段值最长 2000 字，收到 % 字', length(v_value);
  end if;

  -- sort_index：只收数字；缺省追加到末尾（max+1）
  v_has_sort := p ? 'sort_index' and jsonb_typeof(p -> 'sort_index') = 'number';
  if p ? 'sort_index' and jsonb_typeof(p -> 'sort_index') not in ('number', 'null') then
    raise exception 'sort_index 必须是数字或 null，不接受 %', jsonb_typeof(p -> 'sort_index');
  end if;
  if v_has_sort then
    v_sort := (p ->> 'sort_index')::int;
  else
    select coalesce(max(f.sort_index), 0) + 1 into v_sort
      from public.project_fields f where f.project_id = v_project;
  end if;

  -- 幂等：同 (project_id, field_key) 已存在 → 更新值（显式给 sort_index 时一并更新排序）
  select f.id into v_id from public.project_fields f
    where f.project_id = v_project and f.field_key = v_key;
  if v_id is not null then
    update public.project_fields f
       set field_value = v_value,
           sort_index = case when v_has_sort then v_sort else f.sort_index end,
           updated_at = now()
     where f.id = v_id
     returning f.* into v_row;
  else
    insert into public.project_fields (project_id, field_key, field_value, sort_index)
    values (v_project, v_key, v_value, v_sort)
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end $$;


--
-- Name: fn_project_link_node(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_link_node(p_project uuid, p_node uuid, p_type text, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row public.relations;
  v_dup boolean := false;
begin
  if p_type not in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决') then
    raise exception '非法关联类型: %', p_type;
  end if;
  if coalesce(btrim(coalesce(p_note,'')), '') = '' then
    raise exception '关联说明不能为空（必填）：请用一句话说明这条关联';
  end if;
  if not exists (select 1 from public.projects where id = p_project and deleted_at is null) then
    raise exception '项目不存在或已删除：%', p_project;
  end if;
  if not exists (select 1 from public.nodes where id = p_node and deleted_at is null) then
    raise exception '目标节点不存在或已删除：%', p_node;
  end if;

  insert into public.relations(from_node, to_node, type, note, subject_type, to_type)
  values (p_project, p_node, p_type, btrim(p_note), 'project', 'node')
  on conflict (from_node, to_node, type) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.relations
     where from_node = p_project and to_node = p_node and type = p_type;
    v_dup := true;
  end if;

  return to_jsonb(v_row) || jsonb_build_object('duplicate', v_dup);
end $$;


--
-- Name: fn_project_link_remove(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_link_remove(p_relation uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r public.relations%rowtype; v jsonb;
begin
  if p_relation is null then raise exception '项目关联不存在：%', p_relation; end if;
  select * into r from public.relations where id=p_relation and invalidated_at is null;
  if not found then raise exception '项目关联不存在：%', p_relation; end if;
  if r.subject_type='project' and r.to_type='node' then return public.fn_project_link_remove_nodeonly(p_relation); end if;
  if r.subject_type='interview_question' and r.to_type='project' then
    select public.fn_relation_delete(p_relation) into v;
    return coalesce(v, jsonb_build_object('id',r.id,'ok',true,'deleted',true,'type',r.type,'questionId',r.from_node,'projectId',r.to_node));
  end if;
  raise exception '项目关联不存在：%', p_relation;
end $$;


--
-- Name: fn_project_link_remove_nodeonly(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_link_remove_nodeonly(p_relation uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_row public.relations;
begin
  select * into v_row from public.relations where id = p_relation and subject_type = 'project';
  if v_row.id is null then raise exception '项目关联不存在：%', p_relation; end if;
  delete from public.relations where id = p_relation;
  return jsonb_build_object('ok', true, 'id', p_relation,
                            'projectId', v_row.from_node, 'nodeId', v_row.to_node, 'type', v_row.type);
end $$;


--
-- Name: fn_project_purge(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_purge(p_project uuid, p_confirm text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row     public.projects;
  v_res_n   int := 0;
  v_rel_n   int := 0;
  v_tag_n   int := 0;
begin
  if p_confirm is distinct from 'PURGE' then
    raise exception '确认参数不正确：p_confirm 必须为 PURGE（本次传入 %）', coalesce(p_confirm, '空');
  end if;
  select * into v_row from public.projects where id = p_project;
  if v_row.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found', 'id', p_project);
  end if;
  if v_row.deleted_at is null then
    raise exception '只能物理清理已在回收站的项目（活跃项目请先用 fn_project_delete 软删）：%', v_row.name;
  end if;
  if v_row.deleted_at > now() - interval '30 days' then
    raise exception '未满 30 天保留期（删除于 %），暂不能物理清理', v_row.deleted_at;
  end if;

  select count(*) into v_res_n from public.project_results where project_id = p_project;
  select count(*) into v_rel_n from public.relations r
   where (r.subject_type = 'project' and r.from_node = p_project)
      or (r.to_type = 'project' and r.to_node = p_project);
  select count(*) into v_tag_n from public.interview_object_tags
   where object_type = 'project' and object_id = p_project;

  delete from public.project_results where project_id = p_project;
  delete from public.relations r
   where (r.subject_type = 'project' and r.from_node = p_project)
      or (r.to_type = 'project' and r.to_node = p_project);
  delete from public.interview_object_tags where object_type = 'project' and object_id = p_project;
  delete from public.projects where id = p_project;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', p_project, 'project_purge',
          jsonb_build_object('name', v_row.name, 'results', v_res_n, 'relations', v_rel_n,
                             'tags', v_tag_n, 'confirm', p_confirm,
                             'via', 'fn_project_purge', 'at', now()));

  return jsonb_build_object('ok', true, 'id', p_project, 'name', v_row.name,
                            'resultsPurged', v_res_n, 'relationsPurged', v_rel_n, 'tagsPurged', v_tag_n);
end $$;


--
-- Name: fn_project_restore(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_restore(p_project uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_ts     timestamptz;
  v_rel_n  int := 0;
begin
  select deleted_at into v_ts from public.projects where id = p_project;
  if not found then raise exception '项目不存在：%', p_project; end if;
  if v_ts is null then
    return jsonb_build_object('ok', true, 'already', true, 'id', p_project, 'reason', 'not_deleted');
  end if;
  if v_ts < now() - interval '30 days' then
    raise exception '该项目已超过 30 天保留期，无法恢复（可重新创建）';
  end if;

  update public.projects set deleted_at = null, updated_at = now() where id = p_project;

  update public.relations r
     set invalidated_at = null, invalidated_reason = null
   where r.invalidated_reason = 'project_trash'
     and r.invalidated_at is not null
     and ((r.subject_type = 'project' and r.from_node = p_project)
       or (r.to_type = 'project' and r.to_node = p_project))
     and (coalesce(r.to_type,'node') <> 'node'
          or exists (select 1 from public.nodes n where n.id = r.to_node and n.deleted_at is null))
     and (r.subject_type <> 'interview_question'
          or exists (select 1 from public.interview_questions q where q.id = r.from_node and q.deleted_at is null))
     and (r.subject_type <> 'node'
          or exists (select 1 from public.nodes n where n.id = r.from_node and n.deleted_at is null));
  get diagnostics v_rel_n = row_count;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', p_project, 'project_restore',
          jsonb_build_object('relationsRevived', v_rel_n, 'via', 'fn_project_restore', 'at', now()));

  return jsonb_build_object('ok', true, 'id', p_project, 'relationsRevived', v_rel_n);
end $$;


--
-- Name: fn_project_result_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_result_delete(p_result uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_row public.project_results;
begin
  select * into v_row from public.project_results where id = p_result;
  if v_row.id is null then raise exception '量化结果条目不存在：%', p_result; end if;
  delete from public.project_results where id = p_result;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', v_row.project_id, 'project_result_delete',
          jsonb_build_object('resultId', p_result, 'metric', v_row.metric, 'nature', v_row.nature,
                             'via', 'fn_project_result_delete', 'at', now()));

  return jsonb_build_object('ok', true, 'id', p_result, 'projectId', v_row.project_id);
end $$;


--
-- Name: fn_project_result_upsert(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_result_upsert(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id      uuid := nullif(p->>'id', '')::uuid;
  v_row     public.project_results;
  v_pid     uuid := nullif(p->>'project_id', '')::uuid;
  v_created boolean := false;
  v_nature  text := nullif(btrim(coalesce(p->>'nature','')), '');
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception '参数必须是 JSON 对象'; end if;

  if v_id is null then
    if v_pid is null then raise exception 'project_id 不能为空'; end if;
    if not exists (select 1 from public.projects where id = v_pid and deleted_at is null) then
      raise exception '项目不存在或已删除：%', v_pid;
    end if;
    if coalesce(btrim(coalesce(p->>'metric','')), '') = '' then raise exception '指标名不能为空'; end if;
    if v_nature is null then raise exception '数据性质必填（实测已验证 / 团队共同成果 / 规划测算值 / 情景假设）'; end if;
    if v_nature not in ('实测已验证','团队共同成果','规划测算值','情景假设') then
      raise exception '数据性质只能是四类之一（收到 %）', v_nature;
    end if;

    insert into public.project_results(project_id, metric, baseline, change, basis, nature, sort_index)
    values (v_pid, btrim(p->>'metric'), nullif(p->>'baseline',''), nullif(p->>'change',''),
            nullif(p->>'basis',''), v_nature,
            coalesce((select max(sort_index) + 1 from public.project_results where project_id = v_pid), 1))
    returning * into v_row;
    v_created := true;
  else
    select * into v_row from public.project_results where id = v_id;
    if v_row.id is null then raise exception '量化结果条目不存在：%', v_id; end if;
    if p ? 'nature' then
      if v_nature is null then raise exception '数据性质必填（四选一）'; end if;
      if v_nature not in ('实测已验证','团队共同成果','规划测算值','情景假设') then
        raise exception '数据性质只能是四类之一（收到 %）', v_nature;
      end if;
    end if;
    if p ? 'metric' and coalesce(btrim(coalesce(p->>'metric','')), '') = '' then
      raise exception '指标名不能为空';
    end if;

    update public.project_results s set
      metric   = case when p ? 'metric'   then btrim(coalesce(p->>'metric', s.metric)) else s.metric end,
      baseline = case when p ? 'baseline' then nullif(p->>'baseline','') else s.baseline end,
      change   = case when p ? 'change'   then nullif(p->>'change','')   else s.change end,
      basis    = case when p ? 'basis'    then nullif(p->>'basis','')    else s.basis end,
      nature   = case when p ? 'nature'   then v_nature                   else s.nature end,
      updated_at = now()
     where s.id = v_id
    returning * into v_row;
    v_pid := v_row.project_id;
  end if;

  insert into public.events(object_type, object_id, action, detail)
  values ('project', v_pid, case when v_created then 'project_result_create' else 'project_result_update' end,
          jsonb_build_object('resultId', v_row.id, 'metric', v_row.metric, 'nature', v_row.nature,
                             'via', 'fn_project_result_upsert', 'at', now()));

  return to_jsonb(v_row) || jsonb_build_object('created', v_created);
end $$;


--
-- Name: fn_project_search(text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_search(p_query text, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_raw   text := btrim(coalesce(p_query, ''));
  v_q     text := '%' || btrim(coalesce(p_query, '')) || '%';
  v_limit int  := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_off   int  := greatest(coalesce(p_offset, 0), 0);
  v_total int;
  v_items jsonb := '[]'::jsonb;
begin
  if v_raw = '' then
    return jsonb_build_object('query', '', 'total', 0, 'items', '[]'::jsonb);
  end if;

  select count(*) into v_total
    from public.projects p
   where p.deleted_at is null
     and (p.name ilike v_q or coalesce(p.company,'') ilike v_q
       or coalesce(p.background,'') ilike v_q or coalesce(p.responsibility,'') ilike v_q
       or coalesce(p.solution,'') ilike v_q or coalesce(p.deliverables,'') ilike v_q
       or coalesce(p.progress_note,'') ilike v_q or coalesce(p.retrospect,'') ilike v_q
       or coalesce(p.note,'') ilike v_q
       or coalesce(p.role_scope,'') ilike v_q or coalesce(p.landing_scope,'') ilike v_q);

  select coalesce(jsonb_agg(x order by x->>'updatedAt' desc), '[]'::jsonb) into v_items
    from (
      select jsonb_build_object(
               'type', '项目', 'id', p.id, 'route', 'projects',
               'name', p.name, 'company', p.company,
               'roleScope', p.role_scope, 'landingScope', p.landing_scope,
               'updatedAt', p.updated_at,
               'field', case when p.name ilike v_q then '项目名称'
                             when coalesce(p.company,'') ilike v_q then '公司'
                             when coalesce(p.solution,'') ilike v_q then '核心方案'
                             when coalesce(p.deliverables,'') ilike v_q then '关键产出物'
                             when coalesce(p.background,'') ilike v_q then '业务背景'
                             when coalesce(p.retrospect,'') ilike v_q then '事后复盘'
                             when coalesce(p.progress_note,'') ilike v_q then '推进进展'
                             else '备注' end,
               'snippet', left(coalesce(nullif(p.solution,''), nullif(p.deliverables,''),
                                        nullif(p.background,''), nullif(p.note,''), p.name), 80)
             ) as x
        from public.projects p
       where p.deleted_at is null
         and (p.name ilike v_q or coalesce(p.company,'') ilike v_q
           or coalesce(p.background,'') ilike v_q or coalesce(p.responsibility,'') ilike v_q
           or coalesce(p.solution,'') ilike v_q or coalesce(p.deliverables,'') ilike v_q
           or coalesce(p.progress_note,'') ilike v_q or coalesce(p.retrospect,'') ilike v_q
           or coalesce(p.note,'') ilike v_q
           or coalesce(p.role_scope,'') ilike v_q or coalesce(p.landing_scope,'') ilike v_q)
       order by p.updated_at desc, p.id
       limit v_limit offset v_off
    ) z;

  return jsonb_build_object('query', v_raw, 'total', v_total,
                            'limit', v_limit, 'offset', v_off, 'items', v_items,
                            'route', '/projects');
end $$;


--
-- Name: fn_project_stats(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_stats() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v jsonb;
begin
  select jsonb_build_object(
    'total',      count(*),
    'active',     count(*) filter (where deleted_at is null and archived_at is null),
    'archived',   count(*) filter (where deleted_at is null and archived_at is not null),
    'deleted',    count(*) filter (where deleted_at is not null),
    'unlabeled',  count(*) filter (where deleted_at is null and archived_at is null
                                     and nullif(btrim(coalesce(role_scope,'')),'') is null),
    'byRole',     (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
                     select coalesce(nullif(btrim(coalesce(role_scope,'')),''), '未标注') as k, count(*) as n
                       from public.projects where deleted_at is null and archived_at is null
                      group by 1) a),
    'byLanding',  (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
                     select coalesce(nullif(btrim(coalesce(landing_scope,'')),''), '未标注') as k, count(*) as n
                       from public.projects where deleted_at is null and archived_at is null
                      group by 1) b),
    'contract',   '列表筛选 = role_scope × landing_scope 的 AND；未标注命中 role_scope is null or 空串'
  ) into v
  from public.projects;
  return v;
end $$;


--
-- Name: fn_project_upsert(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_project_upsert(p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id       uuid := nullif(p->>'id', '')::uuid;
  v_row      public.projects;
  v_created  boolean := false;
  v_dup      boolean := false;
  v_req      text := nullif(btrim(coalesce(p->>'client_request_id','')), '');
  v_old_land text;
  v_new_land text;
  v_start    date;
  v_end      date;
  v_out      jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception '参数必须是 JSON 对象';
  end if;

  -- 显式 id：先按主键找，找不到再按幂等键找；两者都不在则「按该 id 建新行」——
  -- 这是真 upsert：客户端可自带 UUID 建项（免创建后回填），已存在的 id 走更新分支。
  if v_id is not null then
    select * into v_row from public.projects where id = v_id;
  end if;
  if v_row.id is null and v_req is not null then
    select * into v_row from public.projects where client_request_id = v_req limit 1;
    if v_row.id is not null then
      select to_jsonb(v) into v_out from public.v_projects v where v.id = v_row.id;
      return v_out || jsonb_build_object('created', false, 'duplicate', true,
                                         'idempotentBy', 'client_request_id');
    end if;
  end if;

  if v_row.id is null then
    if coalesce(btrim(coalesce(p->>'name','')), '') = '' then raise exception '项目名称不能为空'; end if;
    v_old_land := null;
    v_new_land := nullif(btrim(coalesce(p->>'landing_scope','')), '');
    if v_new_land is not null and v_new_land not in ('方案已提出','方案通过评审','已交接开发或实施','已上线验收') then
      raise exception '落地边界只能是四档之一（收到 %）', v_new_land;
    end if;
    if nullif(btrim(coalesce(p->>'role_scope','')), '') is not null
       and btrim(p->>'role_scope') not in ('个人独立负责','本人主导协同','参与或支持') then
      raise exception '角色边界只能是三档之一（收到 %）', btrim(p->>'role_scope');
    end if;

    v_start := nullif(btrim(coalesce(p->>'start_date','')), '')::date;
    v_end   := nullif(btrim(coalesce(p->>'end_date','')), '')::date;
    if v_start is not null and v_end is not null and v_start > v_end then
      raise exception '起始日期不能晚于结束日期（% > %）', v_start, v_end;
    end if;

    insert into public.projects(
      id, name, company, role_scope, landing_scope, start_date, end_date, note,
      background, responsibility, solution, deliverables, progress_note, retrospect,
      client_request_id)
    values (
      coalesce(v_id, gen_random_uuid()),
      btrim(p->>'name'), nullif(btrim(coalesce(p->>'company','')), ''),
      nullif(btrim(coalesce(p->>'role_scope','')), ''),
      v_new_land, v_start, v_end, nullif(p->>'note',''),
      nullif(p->>'background',''), nullif(p->>'responsibility',''), nullif(p->>'solution',''),
      nullif(p->>'deliverables',''), nullif(p->>'progress_note',''), nullif(p->>'retrospect',''),
      v_req)
    returning * into v_row;
    v_created := true;
    v_id := v_row.id;

    insert into public.events(object_type, object_id, action, detail)
    values ('project', v_id, 'project_create',
            jsonb_build_object('name', v_row.name, 'roleScope', v_row.role_scope,
                               'landingScope', v_row.landing_scope,
                               'via', 'fn_project_upsert', 'at', now()));
    if v_new_land is not null then
      insert into public.events(object_type, object_id, action, detail)
      values ('project', v_id, 'project_landing_change',
              jsonb_build_object('old_status', null, 'new_status', v_new_land,
                                 'via', 'fn_project_upsert', 'at', now()));
    end if;
  else
    v_id := v_row.id;
    if v_row.deleted_at is not null then raise exception '项目已删除，请先恢复再编辑：%', v_id; end if;

    v_old_land := v_row.landing_scope;
    v_new_land := case when p ? 'landing_scope'
                       then nullif(btrim(coalesce(p->>'landing_scope','')), '')
                       else v_old_land end;
    if v_new_land is not null and v_new_land not in ('方案已提出','方案通过评审','已交接开发或实施','已上线验收') then
      raise exception '落地边界只能是四档之一（收到 %）', v_new_land;
    end if;
    if p ? 'role_scope' and nullif(btrim(coalesce(p->>'role_scope','')), '') is not null
       and btrim(p->>'role_scope') not in ('个人独立负责','本人主导协同','参与或支持') then
      raise exception '角色边界只能是三档之一（收到 %）', btrim(p->>'role_scope');
    end if;

    v_start := case when p ? 'start_date' then nullif(btrim(coalesce(p->>'start_date','')), '')::date else v_row.start_date end;
    v_end   := case when p ? 'end_date'   then nullif(btrim(coalesce(p->>'end_date','')), '')::date   else v_row.end_date end;
    if v_start is not null and v_end is not null and v_start > v_end then
      raise exception '起始日期不能晚于结束日期（% > %）', v_start, v_end;
    end if;

    update public.projects s set
      name           = case when p ? 'name'           then btrim(coalesce(p->>'name', s.name)) else s.name end,
      company        = case when p ? 'company'        then nullif(btrim(coalesce(p->>'company','')), '') else s.company end,
      role_scope     = case when p ? 'role_scope'     then nullif(btrim(coalesce(p->>'role_scope','')), '') else s.role_scope end,
      landing_scope  = v_new_land,
      start_date     = v_start,
      end_date       = v_end,
      note           = case when p ? 'note'           then nullif(p->>'note','') else s.note end,
      background     = case when p ? 'background'     then nullif(p->>'background','') else s.background end,
      responsibility = case when p ? 'responsibility' then nullif(p->>'responsibility','') else s.responsibility end,
      solution       = case when p ? 'solution'       then nullif(p->>'solution','') else s.solution end,
      deliverables   = case when p ? 'deliverables'   then nullif(p->>'deliverables','') else s.deliverables end,
      progress_note  = case when p ? 'progress_note'  then nullif(p->>'progress_note','') else s.progress_note end,
      retrospect     = case when p ? 'retrospect'     then nullif(p->>'retrospect','') else s.retrospect end,
      updated_at     = now()
     where s.id = v_id
    returning * into v_row;

    if p ? 'name' and coalesce(btrim(coalesce(v_row.name,'')), '') = '' then
      raise exception '项目名称不能为空';
    end if;

    insert into public.events(object_type, object_id, action, detail)
    values ('project', v_id, 'project_update',
            jsonb_build_object('changedKeys', (select coalesce(jsonb_agg(k), '[]'::jsonb)
                                                 from jsonb_object_keys(p) k
                                                where k in ('name','company','role_scope','landing_scope','start_date',
                                                            'end_date','note','background','responsibility','solution',
                                                            'deliverables','progress_note','retrospect')),
                               'via', 'fn_project_upsert', 'at', now()));

    if v_new_land is distinct from v_old_land then
      insert into public.events(object_type, object_id, action, detail)
      values ('project', v_id, 'project_landing_change',
              jsonb_build_object('old_status', v_old_land, 'new_status', v_new_land,
                                 'via', 'fn_project_upsert', 'at', now()));
    end if;
  end if;

  select to_jsonb(v) into v_out from public.v_projects v where v.id = v_id;
  return v_out || jsonb_build_object('created', v_created, 'duplicate', v_dup);
end $$;


--
-- Name: fn_relation_boundary_ids(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_boundary_ids(p_module uuid DEFAULT NULL::uuid, p_node uuid DEFAULT NULL::uuid) RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_scope uuid[];
begin
  if p_node is not null then
    v_scope := public.fn_node_subtree_ids(p_node, false);
  elsif p_module is not null then
    select coalesce(array_agg(n.id), '{}'::uuid[]) into v_scope
      from public.nodes n
     where n.module_id = p_module and n.deleted_at is null;
  else
    raise exception 'fn_relation_boundary_ids 需要 p_module 或 p_node 之一';
  end if;

  if v_scope is null or array_length(v_scope, 1) is null then
    return '{}'::uuid[];
  end if;

  return coalesce((
    select array_agg(r.id)
      from public.relations r
     where r.invalidated_at is null
       and ((r.from_node = any(v_scope)) <> (r.to_node = any(v_scope)))
  ), '{}'::uuid[]);
end $$;


--
-- Name: fn_relation_create(uuid, uuid, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_create(p_from uuid, p_to uuid, p_type text, p_note text DEFAULT ''::text, p_extra jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_bad text;
  v_row public.relations;
  v_start uuid; v_target uuid;
  v_cycle uuid[];
  v_cyc jsonb;
  v_dup boolean := false;
begin
  if p_type not in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决') then
    raise exception '非法关联类型: %', p_type;
  end if;
  -- BUG-104：扩展字段只允许该类型白名单里的键（单一存储 relations.extra，不建七张子表）
  if p_extra is not null and jsonb_typeof(p_extra) <> 'object' then
    raise exception '关联扩展字段必须是 JSON 对象';
  end if;
  if p_extra is not null then
    select string_agg(k, ', ') into v_bad
      from jsonb_object_keys(p_extra) as t(k)
     where k <> all (public.fn_relation_extra_keys(p_type));
    if v_bad is not null then
      raise exception '关联类型「%」不允许这些扩展字段: %（可用: %）',
        p_type, v_bad, array_to_string(public.fn_relation_extra_keys(p_type), ' / ');
    end if;
  end if;
  -- BUG-031 / M4-F01：说明为空给必填提示，不静默落库
  if coalesce(p_note,'') ~ '^[[:space:]]*$' then
    raise exception '关联说明不能为空（必填）：请用一句话说明这条关联';
  end if;
  if p_from = p_to then raise exception '不能关联到自身'; end if;
  if not exists (select 1 from nodes where id = p_from and deleted_at is null) then raise exception '源节点不存在'; end if;
  if not exists (select 1 from nodes where id = p_to   and deleted_at is null) then raise exception '目标节点不存在'; end if;

  -- BUG-029 / M4-F12：新边落库前先看「依赖方向」是否已能从 p_to 走到 p_from
  --   已有的 上游依赖(f,t) 记作 f 依赖 t；下游延伸(f,t) 记作 t 依赖 f
  if p_type = '上游依赖' then v_start := p_to; v_target := p_from;
  elsif p_type = '下游延伸' then v_start := p_from; v_target := p_to;
  end if;

  if v_start is not null then
    with recursive walk(node_id, path, depth) as (
      select v_start, array[v_start], 1
      union all
      select e.nxt, w.path || e.nxt, w.depth + 1
        from walk w
        cross join lateral (
          select case when r.type = '上游依赖' then r.to_node else r.from_node end as nxt
            from relations r
           where (r.type = '上游依赖' and r.from_node = w.node_id)
              or (r.type = '下游延伸' and r.to_node   = w.node_id)
        ) e
       where w.depth < 15 and not (e.nxt = any(w.path))
    )
    select path into v_cycle from walk where node_id = v_target order by depth limit 1;
  end if;

  insert into relations(from_node, to_node, type, note, extra)
  values (p_from, p_to, p_type, btrim(p_note), coalesce(p_extra, '{}'::jsonb))
  on conflict (from_node, to_node, type) do nothing
  returning * into v_row;

  if v_row.id is null then
    -- 撞唯一键：返回原有行并回标 duplicate（BUG-149；与 fn_project_link_node 同口径）。
    -- 说明不被覆盖——是否改说明由前端走 fn_relation_update（BUG-102 并发保护）。
    select * into v_row from relations where from_node = p_from and to_node = p_to and type = p_type;
    v_dup := true;
  end if;

  if v_cycle is not null then
    select jsonb_build_object(
             'ids', to_jsonb(u.ids),
             'labels', (select jsonb_agg(coalesce(nullif(n.number,''),'') ||
                          case when n.number is null or n.number = '' then '' else ' ' end || n.title
                          order by u2.ord)
                          from unnest(u.ids) with ordinality as u2(id, ord)
                          join nodes n on n.id = u2.id),
             'text', (select string_agg(coalesce(nullif(n.number,''),'') ||
                         case when n.number is null or n.number = '' then '' else ' ' end || n.title, ' ← ' order by u2.ord)
                         from unnest(u.ids) with ordinality as u2(id, ord)
                         join nodes n on n.id = u2.id)
           )
      into v_cyc
      from (select v_cycle || array[v_cycle[1]] as ids) u;
  end if;

  return to_jsonb(v_row)
    || jsonb_build_object('duplicate', v_dup)
    || case when v_cyc is null then '{}'::jsonb else jsonb_build_object('cycle', v_cyc) end;
end $_$;


--
-- Name: fn_relation_create_to_project(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_create_to_project(p_question uuid, p_project uuid, p_type text, p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_row public.relations;
  v_dup boolean := false;
begin
  if p_type not in ('上游依赖','下游延伸','对比辨析','跨模块协同','实战案例应用','面试考察记录','矛盾待裁决') then
    raise exception '非法关联类型: %', p_type;
  end if;
  if coalesce(btrim(coalesce(p_note,'')), '') = '' then
    raise exception '关联说明不能为空（必填）：请用一句话说明这条关联';
  end if;
  if not exists (select 1 from public.interview_questions where id = p_question and deleted_at is null) then
    raise exception '面试问题不存在或已删除：%', p_question;
  end if;
  if not exists (select 1 from public.projects where id = p_project and deleted_at is null) then
    raise exception '项目不存在或已删除：%', p_project;
  end if;

  insert into public.relations(from_node, to_node, type, note, subject_type, to_type)
  values (p_question, p_project, p_type, btrim(p_note), 'interview_question', 'project')
  on conflict (from_node, to_node, type) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.relations
     where from_node = p_question and to_node = p_project and type = p_type;
    v_dup := true;
  end if;

  return to_jsonb(v_row) || jsonb_build_object('duplicate', v_dup);
end $$;


--
-- Name: fn_relation_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_delete(p_relation uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.relations;
begin
  delete from relations where id = p_relation returning * into v_row;
  if v_row.id is null then raise exception '关联不存在'; end if;
  return jsonb_build_object('id', v_row.id, 'deleted', true);
end $$;


--
-- Name: fn_relation_extra_keys(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_extra_keys(p_type text) RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
      select case
        when public.fn_relation_extra_keys_bak(p_type) @> array['verdict','verdict_at']::text[]
          then public.fn_relation_extra_keys_bak(p_type)
        when p_type = '矛盾待裁决'
          then public.fn_relation_extra_keys_bak(p_type) || array['verdict','verdict_at']::text[]
        else public.fn_relation_extra_keys_bak(p_type)
      end
    $$;


--
-- Name: fn_relation_extra_keys_bak(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_extra_keys_bak(p_type text) RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$/* zf28 b73：白名单放行后触发依赖方计划缓存失效 */
  select case p_type
    when '上游依赖'     then array['strength','trigger','depends_on','reason','confidence','meta']
    when '下游延伸'     then array['strength','trigger','depends_on','reason','confidence','meta']
    when '对比辨析'     then array['dimension','dims','verdict','verdict_at','confidence','meta']
    when '跨模块协同'   then array['interface','owner','contract','confidence','meta']
    when '实战案例应用' then array['case','scenario','outcome','confidence','meta']
    when '面试考察记录' then array['question','answer','level','confidence','meta']
    when '矛盾待裁决'   then array['conflict','a_value','b_value','deadline','confidence','meta']
    else array[]::text[] end;
$$;


--
-- Name: fn_relation_extra_set(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_extra_set(p_relation uuid, p_extra jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.relations;
  v_bad text;
begin
  select * into v_row from public.relations where id = p_relation;
  if v_row.id is null then raise exception '关联不存在: %', p_relation; end if;
  if p_extra is not null and jsonb_typeof(p_extra) <> 'object' then
    raise exception '关联扩展字段必须是 JSON 对象';
  end if;

  select string_agg(k, ', ') into v_bad
    from jsonb_object_keys(coalesce(p_extra, '{}'::jsonb)) as t(k)
   where k <> all (public.fn_relation_extra_keys(v_row.type));
  if v_bad is not null then
    raise exception '关联类型「%」不允许这些扩展字段: %（可用: %）',
      v_row.type, v_bad, array_to_string(public.fn_relation_extra_keys(v_row.type), ' / ');
  end if;

  update public.relations
     set extra = coalesce(extra, '{}'::jsonb) || coalesce(p_extra, '{}'::jsonb),
         note_updated_at = now()
   where id = p_relation
  returning * into v_row;

  perform public.fn_event_add('relation', p_relation, 'extra_set',
    jsonb_build_object('type', v_row.type, 'extra', v_row.extra));
  return jsonb_build_object('ok', true, 'id', p_relation, 'extra', v_row.extra);
end $$;


--
-- Name: fn_relation_invalidate(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_invalidate(p_module uuid, p_node uuid, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_ids uuid[]; v_n int;
begin
  v_ids := public.fn_relation_boundary_ids(p_module, p_node);
  if v_ids is null or array_length(v_ids, 1) is null then return 0; end if;

  update public.relations
     set invalidated_at = now(),
         invalidated_reason = coalesce(nullif(btrim(p_reason), ''), 'scope_delete')
   where id = any(v_ids) and invalidated_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;


--
-- Name: fn_relation_repoint(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_repoint(p_relation uuid, p_to uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.relations;
  v_to public.nodes;
  v_start uuid; v_target uuid; v_cycle uuid[]; v_conflict uuid;
begin
  select * into v_row from public.relations where id = p_relation;
  if v_row.id is null then raise exception '关联不存在: %', p_relation; end if;
  if v_row.invalidated_at is null then
    raise exception '该关联未失效，无需重指向（活跃关联改目标请删除后重建）: %', p_relation;
  end if;
  if v_row.to_node = p_to then
    return jsonb_build_object('repointed', false, 'reason', 'same-target', 'id', p_relation);
  end if;
  if p_to = v_row.from_node then raise exception '不能重指向到源节点自身'; end if;

  select * into v_to from public.nodes where id = p_to and deleted_at is null;
  if v_to.id is null then raise exception '重指向目标不存在或已删除: %', p_to; end if;

  if v_row.type = '上游依赖' then v_start := p_to; v_target := v_row.from_node;
  elsif v_row.type = '下游延伸' then v_start := v_row.from_node; v_target := p_to;
  end if;

  if v_start is not null then
    with recursive walk(node_id, path, depth) as (
      select v_start, array[v_start], 1
      union all
      select e.nxt, w.path || e.nxt, w.depth + 1
        from walk w
        cross join lateral (
          select case when r.type = '上游依赖' then r.to_node else r.from_node end as nxt
            from public.relations r
           where r.invalidated_at is null
             and ((r.type = '上游依赖' and r.from_node = w.node_id)
               or (r.type = '下游延伸' and r.to_node   = w.node_id))
        ) e
       where w.depth < 15 and not (e.nxt = any(w.path))
    )
    select path into v_cycle from walk where node_id = v_target order by depth limit 1;
    if v_cycle is not null then
      raise exception '重指向会成环（依赖方向已能从目标回到源）：%', array_to_string(v_cycle, ' → ');
    end if;
  end if;

  select id into v_conflict from public.relations
   where from_node = v_row.from_node and to_node = p_to and type = v_row.type
     and id <> p_relation;
  if v_conflict is not null then
    return jsonb_build_object('repointed', false, 'conflict', true,
      'conflictId', v_conflict, 'id', p_relation,
      'message', '已存在同源同目标同类型的关联，未覆盖');
  end if;

  update public.relations
     set to_node = p_to, invalidated_at = null, invalidated_reason = null
   where id = p_relation
  returning * into v_row;

  perform public.fn_event_add('relation', p_relation, 'repoint',
    jsonb_build_object('type', v_row.type, 'from', v_row.from_node,
                       'oldTo', v_row.to_node, 'newTo', p_to,
                       'revived', true));

  return jsonb_build_object('repointed', true, 'conflict', false, 'id', p_relation,
                            'fromNode', v_row.from_node, 'toNode', v_row.to_node,
                            'toTitle', v_to.title, 'toNumber', v_to.number,
                            'invalidatedAt', v_row.invalidated_at);
end $$;


--
-- Name: fn_relation_revive(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_revive() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_n int;
begin
  update public.relations r
     set invalidated_at = null, invalidated_reason = null
   where r.invalidated_at is not null
     and coalesce(r.invalidated_reason, '') in ('node_trash','module_delete','interview_question_trash','project_trash')
     and (
       (coalesce(r.to_type,'node') = 'node'
        and exists (select 1 from public.nodes n where n.id = r.to_node and n.deleted_at is null))
       or
       (r.to_type = 'project'
        and exists (select 1 from public.projects p where p.id = r.to_node and p.deleted_at is null))
     )
     and (
       (r.subject_type = 'node'
        and exists (select 1 from public.nodes n where n.id = r.from_node and n.deleted_at is null))
       or
       (r.subject_type = 'interview_question'
        and exists (select 1 from public.interview_questions q where q.id = r.from_node and q.deleted_at is null))
       or
       (r.subject_type = 'project'
        and exists (select 1 from public.projects p where p.id = r.from_node and p.deleted_at is null))
     );
  get diagnostics v_n = row_count;
  return v_n;
end $$;


--
-- Name: fn_relation_revive_one(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_revive_one(p_relation uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.relations;
begin
  select * into v_row from public.relations where id = p_relation;
  if v_row.id is null then
    raise exception '关联不存在: %', p_relation;
  end if;

  if v_row.invalidated_at is null then
    return jsonb_build_object('revived', false, 'reason', 'active', 'id', p_relation,
                              'message', '该关联当前是活跃状态，无需恢复');
  end if;

  if coalesce(v_row.invalidated_reason, '') not in ('node_trash', 'module_delete') then
    return jsonb_build_object('revived', false, 'reason', 'manual', 'id', p_relation,
                              'message', '该关联不是删除类失效，不能直接恢复');
  end if;

  if not exists (select 1 from public.nodes where id = v_row.from_node and deleted_at is null)
     or not exists (select 1 from public.nodes where id = v_row.to_node and deleted_at is null) then
    return jsonb_build_object('revived', false, 'reason', 'not_both_active', 'id', p_relation,
                              'message', '两端节点都恢复后才能恢复关联');
  end if;

  update public.relations
     set invalidated_at = null, invalidated_reason = null
   where id = p_relation
  returning * into v_row;

  perform public.fn_event_add('relation', p_relation, 'revive',
    jsonb_build_object('type', v_row.type, 'from', v_row.from_node, 'to', v_row.to_node,
                       'source', 'repair_panel'));

  return jsonb_build_object('revived', true, 'id', p_relation,
                            'type', v_row.type,
                            'fromNode', v_row.from_node, 'toNode', v_row.to_node);
end $$;


--
-- Name: FUNCTION fn_relation_revive_one(p_relation uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_relation_revive_one(p_relation uuid) IS 'BUG-125：单条恢复失效关联。仅当失效原因为 node_trash/module_delete 且两端节点均活跃时生效；已活跃返回 revived=false/active（幂等），一端仍在回收站返回 revived=false/not_both_active，人工失效返回 revived=false/manual。成功时清失效标记并落 relation/revive 事件。';


--
-- Name: fn_relation_update(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relation_update(p_relation uuid, p_note text, p_expect_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_old public.relations;
  v_new public.relations;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into v_old from public.relations where id = p_relation;
  if v_old.id is null then raise exception '关联不存在: %', p_relation; end if;
  if v_note = '' then raise exception '关联说明不能为空（必填）'; end if;

  if p_expect_note is not null and btrim(p_expect_note) <> btrim(v_old.note) then
    return jsonb_build_object(
      'updated', false, 'conflict', true, 'id', p_relation,
      'currentNote', v_old.note,
      'noteUpdatedAt', v_old.note_updated_at,
      'message', '这条关联的说明已被其他入口改过，请确认后再保存');
  end if;

  update public.relations
     set note = v_note, note_updated_at = now()
   where id = p_relation
  returning * into v_new;

  perform public.fn_event_add('relation', p_relation, 'note_update',
    jsonb_build_object('from', v_new.from_node, 'to', v_new.to_node, 'type', v_new.type,
                       'oldNote', v_old.note, 'newNote', v_new.note));

  return jsonb_build_object('updated', true, 'conflict', false, 'id', p_relation,
                            'note', v_new.note, 'noteUpdatedAt', v_new.note_updated_at);
end $$;


--
-- Name: fn_relations_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relations_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'INSERT' then
    perform public.fn_event_add('relations', new.id, 'relation_create',
      jsonb_build_object('type', new.type, 'from', new.from_node, 'to', new.to_node, 'note', new.note));
  else
    perform public.fn_event_add('relations', old.id, 'relation_delete',
      jsonb_build_object('type', old.type, 'from', old.from_node, 'to', old.to_node));
  end if;
  return null;
end $$;


--
-- Name: fn_relations_for(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relations_for(p_node uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_relations_subject_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_relations_subject_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if new.subject_type is null then new.subject_type := 'node'; end if;
  if new.to_type is null then new.to_type := 'node'; end if;

  -- 来源
  if new.subject_type = 'node' then
    if not exists (select 1 from public.nodes where id = new.from_node) then
      raise exception '关联来源节点不存在：%', new.from_node;
    end if;
  elsif new.subject_type = 'interview_question' then
    if not exists (select 1 from public.interview_questions where id = new.from_node) then
      raise exception '关联来源面试问题不存在：%', new.from_node;
    end if;
  elsif new.subject_type = 'project' then
    if not exists (select 1 from public.projects where id = new.from_node) then
      raise exception '关联来源项目不存在：%', new.from_node;
    end if;
  else
    raise exception '不支持的关联来源类型：%', new.subject_type;
  end if;

  -- 目标
  if new.to_type = 'node' then
    if not exists (select 1 from public.nodes where id = new.to_node) then
      raise exception '关联目标节点不存在：%', new.to_node;
    end if;
  elsif new.to_type = 'project' then
    if not exists (select 1 from public.projects where id = new.to_node) then
      raise exception '关联目标项目不存在：%', new.to_node;
    end if;
  else
    raise exception '不支持的关联目标类型：%', new.to_type;
  end if;

  return new;
end $$;


--
-- Name: fn_review_add(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_review_add(p_node uuid, p_result text, p_client_request_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_n public.nodes;
  v_ex public.review_log;
  v_today date;
  v_due_before date;
  v_stage smallint;
  v_new smallint;
  v_iv int;
  v_next date;
  v_key text;
  v_log uuid;
  v_res text;
begin
  v_today := (now() at time zone 'Asia/Shanghai')::date;
  v_res := lower(btrim(coalesce(p_result, '')));
  v_key := nullif(btrim(coalesce(p_client_request_id, '')), '');

  select * into v_n from public.nodes where id = p_node;
  if v_n.id is null then raise exception '节点不存在'; end if;
  if v_n.deleted_at is not null then raise exception '节点已在回收站，不能复习'; end if;

  v_stage := coalesce(v_n.review_stage, 1);
  v_due_before := v_n.next_review_at;

  -- 幂等：同 node + client_request_id 已经落过账，直接回放当时的结果，绝不连升两档
  if v_key is not null then
    select * into v_ex from public.review_log
     where node_id = p_node and client_request_id = v_key;
    if v_ex.id is not null then
      return jsonb_build_object(
        'ok', true, 'duplicate', true, 'nodeId', p_node,
        'action', v_ex.result, 'stage', v_ex.stage_after,
        'stageBefore', v_ex.stage_before, 'intervalDays', v_ex.interval_days,
        'nextReviewAt', v_n.next_review_at, 'lastReviewedAt', v_n.last_reviewed_at,
        'reviewCount', v_n.review_count, 'lapseCount', v_n.lapse_count,
        'reviewPaused', v_n.review_paused,
        'dueAt', v_ex.due_at, 'logId', v_ex.id, 'logWritten', false
      );
    end if;
  end if;

  -- ---------- 无日志动作：暂停 / 恢复 / 入队（只改标记与到期日，不消耗次数） ----------
  if v_res in ('pause', 'resume', 'enqueue') then
    if v_res = 'pause' then
      update public.nodes set review_paused = true where id = p_node returning * into v_n;
    elsif v_res = 'resume' then
      update public.nodes set review_paused = false, next_review_at = v_today
       where id = p_node returning * into v_n;
    else
      update public.nodes set review_paused = false,
                             next_review_at = coalesce(next_review_at, v_today)
       where id = p_node returning * into v_n;
    end if;
    return jsonb_build_object(
      'ok', true, 'duplicate', false, 'nodeId', p_node, 'action', v_res,
      'stage', v_n.review_stage, 'stageBefore', v_n.review_stage,
      'nextReviewAt', v_n.next_review_at, 'lastReviewedAt', v_n.last_reviewed_at,
      'reviewCount', v_n.review_count, 'lapseCount', v_n.lapse_count,
      'reviewPaused', v_n.review_paused, 'today', v_today, 'logWritten', false
    );
  end if;

  if v_res not in ('ok', 'fuzzy', 'fail', 'skipped') then
    raise exception '非法的复习结果「%」：只接受 ok / fuzzy / fail / skipped / pause / resume / enqueue', p_result;
  end if;

  if v_n.review_paused then
    raise exception '该节点已暂停复习，请先恢复复习';
  end if;

  -- ---------- 跳过：不改任何字段，只留一条 skipped 审计 ----------
  if v_res = 'skipped' then
    insert into public.review_log(node_id, result, stage_before, stage_after, interval_days, due_at, client_request_id)
      values (p_node, 'skipped', v_stage, v_stage,
              case v_stage when 1 then 1 when 2 then 3 when 3 then 7 when 4 then 15 else 30 end,
              v_due_before, v_key)
      returning id into v_log;
    return jsonb_build_object(
      'ok', true, 'duplicate', false, 'nodeId', p_node, 'action', 'skipped',
      'stage', v_stage, 'stageBefore', v_stage,
      'nextReviewAt', v_n.next_review_at, 'lastReviewedAt', v_n.last_reviewed_at,
      'reviewCount', v_n.review_count, 'lapseCount', v_n.lapse_count,
      'reviewPaused', v_n.review_paused, 'dueAt', v_due_before,
      'logId', v_log, 'logWritten', true, 'changed', false, 'today', v_today
    );
  end if;

  -- ---------- 记得 / 模糊 / 忘了 ----------
  v_new := case v_res
             when 'ok'   then least(5, v_stage + 1)::smallint
             when 'fail' then greatest(1, v_stage - 1)::smallint
             else v_stage
           end;
  v_iv   := case v_new when 1 then 1 when 2 then 3 when 3 then 7 when 4 then 15 else 30 end;
  v_next := v_today + v_iv;   -- 时间基准是今天，绝不按原到期日推算

  update public.nodes set
      review_stage     = v_new,
      next_review_at   = v_next,
      last_reviewed_at = v_today,
      review_count     = coalesce(review_count, 0) + 1,
      lapse_count      = coalesce(lapse_count, 0) + case when v_res = 'fail' then 1 else 0 end,
      review_paused    = false
    where id = p_node
    returning * into v_n;

  insert into public.review_log(node_id, result, stage_before, stage_after, interval_days, due_at, client_request_id)
    values (p_node, v_res, v_stage, v_new, v_iv, v_due_before, v_key)
    returning id into v_log;

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'nodeId', p_node, 'action', v_res,
    'stage', v_new, 'stageBefore', v_stage, 'intervalDays', v_iv,
    'nextReviewAt', v_next, 'lastReviewedAt', v_today,
    'reviewCount', v_n.review_count, 'lapseCount', v_n.lapse_count,
    'reviewPaused', v_n.review_paused, 'dueAt', v_due_before,
    'logId', v_log, 'logWritten', true, 'changed', true, 'today', v_today
  );
end $$;


--
-- Name: fn_review_due_list(date, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_review_due_list(p_today date DEFAULT NULL::date, p_limit integer DEFAULT 20) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_today date;
  v_lim int;
  v_total int;
  v_rows jsonb;
  v_next date;
begin
  v_today := coalesce(p_today, (now() at time zone 'Asia/Shanghai')::date);
  v_lim := greatest(1, least(coalesce(p_limit, 20), 100));

  select count(*) into v_total
    from public.nodes
   where deleted_at is null
     and review_paused = false
     and next_review_at is not null
     and next_review_at <= v_today;

  select coalesce(jsonb_agg(row_j order by due_at asc, stage asc, node_id asc), '[]'::jsonb)
    into v_rows
    from (
      select jsonb_build_object(
               'nodeId',         n.id,
               'title',          n.title,
               'number',         n.number,
               'moduleId',       n.module_id,
               'moduleName',     m.name,
               'status',         n.status,
               'tags',           coalesce(n.tags, '{}'::text[]),
               'stage',          coalesce(n.review_stage, 1),
               'intervalDays',   case coalesce(n.review_stage,1)
                                   when 1 then 1 when 2 then 3 when 3 then 7 when 4 then 15 else 30 end,
               'nextReviewAt',   n.next_review_at,
               'lastReviewedAt', n.last_reviewed_at,
               'reviewCount',    coalesce(n.review_count, 0),
               'lapseCount',     coalesce(n.lapse_count, 0),
               'overdueDays',    (v_today - n.next_review_at)
             ) as row_j,
             n.next_review_at as due_at,
             coalesce(n.review_stage, 1) as stage,
             n.id as node_id
        from public.nodes n
        left join public.modules m on m.id = n.module_id
       where n.deleted_at is null
         and n.review_paused = false
         and n.next_review_at is not null
         and n.next_review_at <= v_today
       order by n.next_review_at asc, coalesce(n.review_stage, 1) asc, n.id asc
       limit v_lim
    ) s;

  select min(n.next_review_at) into v_next
    from public.nodes n
   where n.deleted_at is null
     and n.review_paused = false
     and n.next_review_at is not null
     and n.next_review_at > v_today;

  return jsonb_build_object(
    'ok', true,
    'today', v_today,
    'limit', v_lim,
    'total', v_total,
    'returned', jsonb_array_length(v_rows),
    'items', v_rows,
    'nextDueAt', v_next
  );
end $$;


--
-- Name: fn_search(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_search(p_q text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_raw text := btrim(coalesce(p_q,''));
  v_q      text := '%' || btrim(coalesce(p_q,'')) || '%';
  v_mods jsonb := '[]'::jsonb; v_nodes jsonb := '[]'::jsonb; v_blocks jsonb := '[]'::jsonb;
  v_others jsonb := '[]'::jsonb; v_items jsonb := '[]'::jsonb;
begin
  if v_raw = '' then
    return jsonb_build_object('query','','items',v_items,
      'groups',jsonb_build_object('modules',v_mods,'nodes',v_nodes,'blocks',v_blocks,'others',v_others),
      'counts',jsonb_build_object('modules',0,'nodes',0,'blocks',0,'others',0));
  end if;
  select coalesce(jsonb_agg(x order by x->>'title'),'[]'::jsonb) into v_mods from (
    select jsonb_build_object('type','模块','id',m.id,'moduleId',m.id,'title',m.name,'route','module',
      'field', case when m.name ilike v_q then '标题' when coalesce(m.intro,'') ilike v_q then '简介' else '备注' end,
      'snippet', left(coalesce(nullif(m.note,''), m.intro, ''),60),
      'archived', m.archived_at is not null) as x
    from public.modules m
    where m.name ilike v_q or coalesce(m.intro,'') ilike v_q or coalesce(m.note,'') ilike v_q) s;
  select coalesce(jsonb_agg(x order by x->>'title'),'[]'::jsonb) into v_nodes from (
    select jsonb_build_object('type','知识节点','id',n.id,'nodeId',n.id,
      'title', coalesce(n.number || ' ','') || n.title, 'route','knowledge',
      'field', case when n.title ilike v_q then '标题' when coalesce(n.number,'') ilike v_q then '编号'
                    when coalesce(n.path,'') ilike v_q then '位置' else '标签' end,
      'snippet', concat_ws(' · ', nullif(n.path,''), nullif(array_to_string(n.tags,' / '),''),
                           nullif(concat_ws(' / ', nullif(m.name,''), nullif(n.number,'')),''))) as x
    from public.nodes n join public.modules m on m.id = n.module_id
    where n.deleted_at is null
      and (n.title ilike v_q or coalesce(n.number,'') ilike v_q or coalesce(n.path,'') ilike v_q
           or exists (select 1 from unnest(coalesce(n.tags,'{}'::text[])) tg where tg ilike v_q))) s;
  select coalesce(jsonb_agg(x order by x->>'title'),'[]'::jsonb) into v_blocks from (
    select jsonb_build_object('type','区块','id',b.id,'nodeId',b.node_id,
      'title', coalesce(nullif(b.title,''), b.type), 'route','knowledge',
      'field', case when coalesce(b.title,'') ilike v_q then '标题' else '正文' end,
      'snippet', left(b.content,60)) as x
    from public.blocks b join public.nodes n on n.id = b.node_id
    where n.deleted_at is null and b.type <> '待确认'
      and (coalesce(b.title,'') ilike v_q or b.content ilike v_q)) s;
  select coalesce(jsonb_agg(x order by x->>'type', x->>'title'),'[]'::jsonb) into v_others from (
    select jsonb_build_object('type','项目','id',p.id,'title',p.name,'route','projects','field','项目',
      'snippet', left(concat_ws(' · ', nullif(p.company,''), nullif(p.role_scope,''),
                                nullif(p.landing_scope,''), nullif(p.note,'')),60)) as x
    from public.projects p
    where p.name ilike v_q or coalesce(p.company,'') ilike v_q or coalesce(p.role_scope,'') ilike v_q
       or coalesce(p.landing_scope,'') ilike v_q or coalesce(p.note,'') ilike v_q
    union all
    select jsonb_build_object('type','问答','id',i.id,'title',i.question,'route','interviews','field','问答',
      'snippet', left(coalesce(i.answer,''),60)) as x
    from public.interviews i
    where i.question ilike v_q or coalesce(i.answer,'') ilike v_q or coalesce(i.note,'') ilike v_q
    union all
    select jsonb_build_object('type','关联说明','id',r.id,'nodeId',r.from_node,
      'title', coalesce(nullif(a.number || ' ',''),'') || a.title || ' → ' || coalesce(nullif(b.number || ' ',''),'') || b.title,
      'route','knowledge','field','关联说明','snippet', left(coalesce(r.note,''),60)) as x
    from public.relations r join public.nodes a on a.id = r.from_node join public.nodes b on b.id = r.to_node
    where coalesce(r.note,'') ilike v_q and a.deleted_at is null and b.deleted_at is null
    union all
    select jsonb_build_object('type','原始资料','id',mt.id,'title',mt.title,'route','inbox','field','资料',
      'snippet', case when mt.is_sensitive then '敏感资料 · 需逐条揭示' else left(mt.body,60) end,
      'sensitive', mt.is_sensitive) as x
    from public.materials mt
    where mt.title ilike v_q or (not mt.is_sensitive and mt.body ilike v_q)) s;
  v_items := v_mods || v_nodes || v_blocks || v_others;
  return jsonb_build_object('query',p_q,'items',v_items,
    'groups',jsonb_build_object('modules',v_mods,'nodes',v_nodes,'blocks',v_blocks,'others',v_others),
    'counts',jsonb_build_object('modules',jsonb_array_length(v_mods),'nodes',jsonb_array_length(v_nodes),
                                'blocks',jsonb_array_length(v_blocks),'others',jsonb_array_length(v_others)));
end $$;


--
-- Name: fn_skeleton_apply(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_skeleton_apply(p_node uuid, p_skeleton text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_key text := lower(btrim(coalesce(p_skeleton,'')));
  v_spec jsonb; v_item jsonb; v_type text; v_title text; v_id uuid;
  v_created jsonb := '[]'::jsonb; v_skip int := 0;
begin
  if not exists (select 1 from nodes where id = p_node and deleted_at is null) then raise exception '节点不存在或已删除: %', p_node; end if;
  v_spec := case v_key
    when 'concept' then '[{"type":"原大纲","title":null},{"type":"我的理解","title":null},{"type":"自定义","title":"待确认"}]'::jsonb
    when 'method'  then '[{"type":"自定义","title":"步骤"},{"type":"自定义","title":"注意事项"},{"type":"例子与案例","title":"案例"}]'::jsonb
    when 'project' then '[{"type":"自定义","title":"背景"},{"type":"自定义","title":"方案"},{"type":"自定义","title":"取舍"},{"type":"自定义","title":"复盘"}]'::jsonb
    when 'compare' then '[{"type":"自定义","title":"对比维度"},{"type":"回答结论","title":"结论"},{"type":"自定义","title":"来源"}]'::jsonb
    when 'blank' then '[]'::jsonb when 'none' then '[]'::jsonb when '' then '[]'::jsonb else null end;
  if v_spec is null then raise exception '未知骨架类型: %', p_skeleton; end if;
  for v_item in select value from jsonb_array_elements(v_spec) loop
    v_type := v_item->>'type';
    v_title := nullif(btrim(coalesce(v_item->>'title','')),'');
    if exists (select 1 from blocks where node_id = p_node and type = v_type and coalesce(title,'') = coalesce(v_title,'')) then
      v_skip := v_skip + 1; continue;
    end if;
    insert into blocks(node_id,type,title,content,sort_index)
      values (p_node,v_type,v_title,'',coalesce((select max(sort_index)+1 from blocks where node_id = p_node),0))
      returning id into v_id;
    v_created := v_created || jsonb_build_array(jsonb_build_object('id',v_id,'type',v_type,'title',v_title));
  end loop;
  return jsonb_build_object('node',p_node,'skeleton',v_key,'created',v_created,
                            'createdCount',jsonb_array_length(v_created),'skipped',v_skip);
end $$;


--
-- Name: fn_snapshot_payload(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_snapshot_payload() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_source_parse(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_source_parse(p_content text) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    AS $_$
declare
  c text := coalesce(p_content, '');
  v_type text; v_ref text; v_time text; v_cred text;
  v_payload text; v_seg text[];
  v_m text[]; v_i int;
  v_refs text[] := '{}';
  v_one text;
begin
  -- ---------- 1 显式标签（最高优先） ----------
  v_type := btrim(coalesce((regexp_match(c, '来源类型[：:]\s*([^；;\n]+)'))[1], ''));
  v_ref  := btrim(coalesce((regexp_match(c, '出处[：:]\s*([^；;\n]+)'))[1], ''));
  v_time := btrim(coalesce((regexp_match(c, '记录时间[：:]\s*([^；;\n]+)'))[1], ''));
  v_cred := btrim(coalesce((regexp_match(c, '可信度[：:]\s*([^；;\n]+)'))[1], ''));

  -- ---------- 2 旧写法 [来源] A ｜ B ｜ C ｜ D ----------
  if v_type = '' and v_ref = '' and c ~ '\[来源\]' then
    v_seg := string_to_array(btrim(regexp_replace(c, '\[来源\]', '')), '｜');
    if array_length(v_seg, 1) is null or array_length(v_seg, 1) < 2 then
      v_seg := string_to_array(btrim(regexp_replace(c, '\[来源\]', '')), '|');
    end if;
    if array_length(v_seg, 1) >= 2 then
      v_type := btrim(v_seg[1]);
      v_ref  := btrim(v_seg[2]);
      if array_length(v_seg, 1) >= 3 then v_time := btrim(v_seg[3]); end if;
      if array_length(v_seg, 1) >= 4 then v_cred := btrim(v_seg[4]); end if;
    end if;
  end if;

  -- ---------- 3 自由写法「来源：…」（不会命中「来源类型：」） ----------
  if v_ref = '' then
    v_payload := btrim(coalesce((regexp_match(c, '来源[：:]\s*([^；;\n]+)'))[1], ''));
    if v_payload <> '' then
      -- 3.1 切掉可能混在 payload 里的可信度段
      v_payload := btrim(regexp_replace(v_payload, '可信度[：:].*$', ''));

      -- 3.2 日期：19xx/20xx 年 + 月（可带日），归一为 YYYY-MM / YYYY-MM-DD；
      --     只在 v_time 还没被显式标签占用时取值（不覆盖用户明写的记录时间）。
      if v_time = '' then
        v_m := regexp_match(v_payload, '((?:19|20)\d{2})[-./年]\s*(\d{1,2})(?:[-./月]\s*(\d{1,2}))?\s*[日号月]?');
        if v_m is not null then
          v_time := v_m[1] || '-' || lpad(v_m[2], 2, '0');
          if v_m[3] is not null and v_m[3] <> '' then
            v_time := v_time || '-' || lpad(v_m[3], 2, '0');
          end if;
        else
          -- 整段只有一个年份才算时间（避免把书名里的年份当成记录时间）
          v_one := btrim(v_payload, ' ，,、;；（）()');
          if v_one ~ '^(?:19|20)\d{2}$' then
            v_time := v_one;
          end if;
        end if;
      end if;

      -- 3.3 把日期从 payload 里摘掉，剩下的是出处
      v_payload := regexp_replace(v_payload,
        '(?:19|20)\d{2}[-./年]\s*\d{1,2}(?:[-./月]\s*\d{1,2})?\s*[日号月]?', '', 'g');

      -- 3.4 按中文/英文逗号分段，去掉空段与纯括号残留
      v_seg := regexp_split_to_array(v_payload, '，|,');
      if array_length(v_seg, 1) is not null then
        for v_i in 1 .. array_length(v_seg, 1) loop
          v_one := btrim(regexp_replace(v_seg[v_i], '（\s*）|\(\s*\)', ''), ' ，,、;；:：');
          v_one := btrim(regexp_replace(v_one, '[，,、]\s*$', ''));
          if v_one <> '' then v_refs := v_refs || v_one; end if;
        end loop;
      end if;
      v_ref := array_to_string(v_refs, '，');
    end if;
  end if;

  -- ---------- 4 类型只在无歧义形状上推断 ----------
  if v_type = '' and v_ref <> '' then
    if v_ref ~ '《[^》]+》' then
      v_type := '书籍';
    elsif v_ref ~ '^https?://' then
      v_type := '网页';
    end if;
  end if;

  -- ---------- 5 归一（空串一律 null，不造占位） ----------
  v_ref  := btrim(coalesce(v_ref, ''), ' ，,、;；:：');

  return jsonb_build_object(
    'type', nullif(btrim(coalesce(v_type, '')), ''),
    'ref',  nullif(v_ref, ''),
    'time', nullif(btrim(coalesce(v_time, '')), ''),
    'cred', nullif(btrim(coalesce(v_cred, '')), ''));
end $_$;


--
-- Name: FUNCTION fn_source_parse(p_content text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.fn_source_parse(p_content text) IS 'BUG-126：来源解析。支持「来源类型/出处/记录时间/可信度」标签式、「[来源] A ｜ B ｜ C ｜ D」竖线式、以及自由「来源：…」式（如 来源：《书名》第N章，YYYY-MM；可信度：中）。解析不出的字段返回 null，不造占位；书名号推断为书籍、http(s) 推断为网页，其余类型不猜。';


--
-- Name: fn_stats(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_stats() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v           jsonb;
  v_idx_nodes int;
  v_idx       jsonb;
  v_key       text;
  v_val       int;
begin
  v := public.fn_stats_raw();
  if v is null then return v; end if;

  select count(*) into v_idx_nodes
    from public.nodes n
   where n.deleted_at is null and n.node_role = '索引页';

  if v ? 'nodes' then
    v_val := greatest(coalesce((v->>'nodes')::int, 0) - v_idx_nodes, 0);
    v := jsonb_set(v, '{nodes}', to_jsonb(v_val));
  end if;

  if v ? 'mastery' and jsonb_typeof(v->'mastery') = 'object' then
    select coalesce(jsonb_object_agg(mastery, c), '{}'::jsonb) into v_idx
      from (select mastery, count(*) c from public.nodes n
             where n.deleted_at is null and n.node_role = '索引页' group by mastery) s;
    for v_key in select jsonb_object_keys(v_idx) loop
      if v->'mastery' ? v_key then
        v_val := greatest(coalesce((v->'mastery'->>v_key)::int, 0) - (v_idx->>v_key)::int, 0);
        v := jsonb_set(v, array['mastery', v_key], to_jsonb(v_val));
      end if;
    end loop;
  end if;

  if v ? 'statusCounts' and jsonb_typeof(v->'statusCounts') = 'object' then
    select coalesce(jsonb_object_agg(status, c), '{}'::jsonb) into v_idx
      from (select status, count(*) c from public.nodes n
             where n.deleted_at is null and n.node_role = '索引页' group by status) s;
    for v_key in select jsonb_object_keys(v_idx) loop
      if v->'statusCounts' ? v_key then
        v_val := greatest(coalesce((v->'statusCounts'->>v_key)::int, 0) - (v_idx->>v_key)::int, 0);
        v := jsonb_set(v, array['statusCounts', v_key], to_jsonb(v_val));
      end if;
    end loop;
  end if;

  return v;
end $$;


--
-- Name: fn_stats_raw(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_stats_raw() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'modules',         (select count(*) from public.modules where archived_at is null),
    'archivedModules', (select count(*) from public.modules where archived_at is not null),
    'nodes',           (select count(*) from public.nodes where deleted_at is null),
    'blocks',          (select count(*) from public.blocks b join public.nodes n on n.id = b.node_id
                         where n.deleted_at is null),
    'relations',       (select count(*) from public.relations),
    'relationsInvalidated', (select count(*) from public.relations where invalidated_at is not null),
    'pendingLinks',    (select count(*) from public.pending_links where activated_relation_id is null),
    'pendingItems',    public.fn_pending_remaining(),
    'versions',        (select count(*) from public.versions),
    'storageBytes',    (select coalesce(sum(bytes),0) from public.versions),
    'mastery',         (select coalesce(jsonb_object_agg(mastery, c), '{}'::jsonb)
                          from (select mastery, count(*) c from public.nodes
                                 where deleted_at is null group by mastery) s),
    'statusCounts',    (select coalesce(jsonb_object_agg(status, c), '{}'::jsonb)
                          from (select status, count(*) c from public.nodes
                                 where deleted_at is null group by status) s),
    'lastBackupAt',    (select value from public.config where key = 'last_backup_at'),
    'lastBackupBytes', (select value from public.config where key = 'last_backup_bytes'),
    'schemaVersion',   (select value from public.config where key = 'schema_version'));
$$;


--
-- Name: fn_tag_create(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_create(p_name text, p_definition text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_name text := btrim(coalesce(p_name,'')); v_id uuid; v_new int := 0;
begin
  if v_name = '' then raise exception '标签名不能为空'; end if;
  if length(v_name) > 64 then raise exception '标签名超长（最多 64 字）: %', v_name; end if;
  insert into public.tags(name, definition)
    values (v_name, nullif(btrim(coalesce(p_definition,'')), ''))
  on conflict (name) do nothing;
  get diagnostics v_new = row_count;
  select id into v_id from public.tags where name = v_name;
  return jsonb_build_object('id', v_id, 'name', v_name, 'created', (v_new > 0));
end $$;


--
-- Name: fn_tag_definition_set(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_definition_set(p_tag uuid, p_definition text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_name text;
begin
  update public.tags
     set definition = nullif(btrim(coalesce(p_definition,'')), ''),
         updated_at = now()
   where id = p_tag
  returning name into v_name;
  if v_name is null then raise exception '标签不存在: %', p_tag; end if;
  return jsonb_build_object('id', p_tag, 'name', v_name,
                            'definition', nullif(btrim(coalesce(p_definition,'')), ''),
                            'bindingsTouch', 0);
end $$;


--
-- Name: fn_tag_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_delete(p_tag uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.tags; v_cnt int := 0;
begin
  select * into v_row from public.tags where id = p_tag;
  if v_row.id is null then raise exception '标签不存在: %', p_tag; end if;

  update public.nodes n
     set tags = array_remove(coalesce(n.tags, '{}'::text[]), v_row.name),
         updated_at = now()
   where n.deleted_at is null
     and v_row.name = any(coalesce(n.tags, '{}'::text[]));
  get diagnostics v_cnt = row_count;

  delete from public.tags where id = p_tag;

  perform public.fn_event_add('tag', p_tag, 'tag_delete',
    jsonb_build_object('name', v_row.name, 'nodesDetached', v_cnt));

  return jsonb_build_object('ok', true, 'id', p_tag, 'name', v_row.name,
                            'nodesDetached', v_cnt, 'nodesDeleted', 0);
end $$;


--
-- Name: fn_tag_detach_all(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_detach_all(p_tag uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_name text; v_n int := 0;
begin
  select coalesce(m.name, t.name) into v_name
    from public.tags t left join public.tags m on m.id = t.merged_into
   where t.id = p_tag;
  if v_name is null then raise exception '标签不存在: %', p_tag; end if;

  update public.nodes n
     set tags = coalesce((select array_agg(e order by e) from unnest(coalesce(n.tags,'{}'::text[])) e
                          where e is distinct from v_name), '{}'::text[]),
         updated_at = now()
   where v_name = any(coalesce(n.tags, '{}'::text[]));
  get diagnostics v_n = row_count;
  return jsonb_build_object('tag', p_tag, 'name', v_name, 'nodesDetached', v_n);
end $$;


--
-- Name: fn_tag_list(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_list(p_limit integer DEFAULT 200) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with u as (
    select id, name, canonical_name, definition, usage_count, merged_into, updated_at
      from public.v_tag_usage
     order by usage_count desc, name
     limit greatest(coalesce(p_limit, 200), 1)
  )
  select jsonb_build_object(
    'total',   (select count(*)::int from public.tags),
    'zeroUse', (select count(*)::int from public.v_tag_usage where usage_count = 0 and merged_into is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id', u.id, 'name', u.name, 'canonicalName', u.canonical_name,
        'definition', u.definition, 'usageCount', u.usage_count,
        'mergedInto', u.merged_into, 'updatedAt', u.updated_at)
      order by u.usage_count desc, u.name) from u), '[]'::jsonb));
$$;


--
-- Name: fn_tag_merge(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_merge(p_from uuid, p_to uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_from public.tags; v_to public.tags; v_cnt int := 0;
begin
  select * into v_from from public.tags where id = p_from;
  select * into v_to   from public.tags where id = p_to;
  if v_from.id is null then raise exception '源标签不存在: %', p_from; end if;
  if v_to.id   is null then raise exception '目标标签不存在: %', p_to; end if;
  if p_from = p_to then raise exception '不能把标签合并到它自己'; end if;
  if v_from.merged_into is not null then
    raise exception '源标签已被合并过（merged_into=%），不能重复合并', v_from.merged_into;
  end if;

  update public.nodes n
     set tags = (select array_agg(distinct x order by x)
                   from unnest(array_replace(coalesce(n.tags, '{}'::text[]), v_from.name, v_to.name)) x),
         updated_at = now()
   where n.deleted_at is null
     and v_from.name = any(coalesce(n.tags, '{}'::text[]));
  get diagnostics v_cnt = row_count;

  update public.tags set merged_into = p_to, updated_at = now() where id = p_from;

  perform public.fn_event_add('tag', p_from, 'tag_merge',
    jsonb_build_object('fromName', v_from.name, 'toName', v_to.name, 'toId', p_to, 'nodesUpdated', v_cnt));

  return jsonb_build_object('ok', true, 'from', p_from, 'to', p_to,
                            'fromName', v_from.name, 'toName', v_to.name, 'nodesUpdated', v_cnt);
end $$;


--
-- Name: fn_tag_parent_set(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_parent_set(p_tag uuid, p_parent uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tag   public.tags;
  v_par   public.tags;
  v_anc   uuid;
  v_depth int := 0;
begin
  select * into v_tag from public.tags where id = p_tag;
  if v_tag.id is null then raise exception '标签不存在: %', p_tag; end if;
  if v_tag.merged_into is not null then
    raise exception '「%」已合并为同义词，不能设置父级（请在主标签上设置）', v_tag.name;
  end if;

  if p_parent is not null then
    if p_parent = p_tag then raise exception '父标签不能是自己'; end if;
    select * into v_par from public.tags where id = p_parent;
    if v_par.id is null then raise exception '父标签不存在: %', p_parent; end if;
    if v_par.merged_into is not null then
      raise exception '父标签不能是已合并的同义词（「%」已并入主标签 %）', v_par.name, v_par.merged_into;
    end if;
    -- 环检测：自 p_parent 沿上级链向上走，撞到 p_tag 即成环（深度护栏 32 防既有脏数据死循环）
    v_anc := v_par.parent_id;
    while v_anc is not null and v_depth < 32 loop
      if v_anc = p_tag then
        raise exception '不能形成环：「%」已在「%」的上级链上', v_tag.name, v_par.name;
      end if;
      v_anc := (select t.parent_id from public.tags t where t.id = v_anc);
      v_depth := v_depth + 1;
    end loop;
  end if;

  -- 幂等：新旧父级相同直回，不写库不记事件
  if v_tag.parent_id is not distinct from p_parent then
    return jsonb_build_object('ok', true, 'id', p_tag, 'parentId', p_parent, 'changed', false);
  end if;

  update public.tags set parent_id = p_parent, updated_at = now() where id = p_tag;

  perform public.fn_event_add('tag', p_tag, 'tag_parent_set',
    jsonb_build_object('name', v_tag.name,
                       'oldParentId', v_tag.parent_id,
                       'parentId', p_parent,
                       'parentName', case when p_parent is null then null else v_par.name end));

  return jsonb_build_object('ok', true, 'id', p_tag, 'parentId', p_parent, 'changed', true);
end $$;


--
-- Name: fn_tag_purge_unused(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_purge_unused() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_ids uuid[]; v_names text[]; v_n int := 0;
begin
  -- 注意：验收里的「0 使用」按活跃节点计数；物理清理更严——要求全库（含回收站）零绑定。
  -- 否则先软删节点、purge 掉字典行、再恢复节点，就会出现「节点带标签、字典里没有」的孤儿
  -- （本地实测踩到过，恢复后计数与列表都查不到它）。
  select coalesce(array_agg(t.id), '{}'::uuid[]), coalesce(array_agg(t.name), '{}'::text[])
    into v_ids, v_names
    from public.tags t
   where not exists (
     select 1 from public.nodes n
      where t.name = any(coalesce(n.tags, '{}'::text[]))
   );
  if array_length(v_ids,1) is null then
    return jsonb_build_object('deleted', 0, 'names', '[]'::jsonb);
  end if;
  delete from public.tags where id = any(v_ids);
  get diagnostics v_n = row_count;
  return jsonb_build_object('deleted', v_n, 'names', to_jsonb(v_names));
end $$;


--
-- Name: fn_tag_rename(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_rename(p_tag uuid, p_name text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old public.tags; v_new text := btrim(coalesce(p_name, '')); v_cnt int := 0;
begin
  select * into v_old from public.tags where id = p_tag;
  if v_old.id is null then raise exception '标签不存在: %', p_tag; end if;
  if length(v_new) < 1 or length(v_new) > 64 then raise exception '标签名长度须在 1~64 字之间'; end if;
  if v_new = v_old.name then
    return jsonb_build_object('ok', true, 'id', p_tag, 'oldName', v_old.name, 'newName', v_new,
                              'nodesUpdated', 0, 'unchanged', true);
  end if;
  if exists (select 1 from public.tags where name = v_new and id <> p_tag) then
    raise exception '标签名已存在，请改用合并（fn_tag_merge）: %', v_new;
  end if;

  update public.tags set name = v_new, updated_at = now() where id = p_tag;

  update public.nodes n
     set tags = (select array_agg(distinct x order by x)
                   from unnest(array_replace(coalesce(n.tags, '{}'::text[]), v_old.name, v_new)) x),
         updated_at = now()
   where n.deleted_at is null
     and v_old.name = any(coalesce(n.tags, '{}'::text[]));
  get diagnostics v_cnt = row_count;

  perform public.fn_event_add('tag', p_tag, 'tag_rename',
    jsonb_build_object('oldName', v_old.name, 'newName', v_new, 'nodesUpdated', v_cnt));

  return jsonb_build_object('ok', true, 'id', p_tag, 'oldName', v_old.name,
                            'newName', v_new, 'nodesUpdated', v_cnt);
end $$;


--
-- Name: fn_tag_upsert(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tag_upsert(p_name text, p_definition text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_name text := btrim(coalesce(p_name, '')); v_row public.tags; v_created boolean := false;
begin
  if length(v_name) < 1 or length(v_name) > 64 then raise exception '标签名长度须在 1~64 字之间'; end if;

  select * into v_row from public.tags where name = v_name;
  if v_row.id is null then
    insert into public.tags(name, definition) values (v_name, nullif(btrim(coalesce(p_definition, '')), ''))
      returning * into v_row;
    v_created := true;
  elsif p_definition is not null then
    update public.tags
       set definition = nullif(btrim(p_definition), ''), updated_at = now()
     where id = v_row.id
     returning * into v_row;
  end if;

  perform public.fn_event_add('tag', v_row.id,
    case when v_created then 'tag_create' else 'tag_upsert' end,
    jsonb_build_object('name', v_row.name, 'created', v_created));

  return jsonb_build_object('id', v_row.id, 'name', v_row.name,
                            'definition', v_row.definition, 'created', v_created);
end $$;


--
-- Name: fn_tags_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tags_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.tags is null or array_length(new.tags,1) is null then
    return new;
  end if;
  insert into public.tags(name)
  select distinct btrim(t) from unnest(new.tags) t where btrim(t) <> ''
  on conflict (name) do nothing;
  return new;
end $$;


--
-- Name: fn_template_version(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_template_version() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
    'current', coalesce((select value #>> '{}' from public.config where key = 'template_version'), 'v1'),
    'updatedAt', (select value #>> '{}' from public.config where key = 'template_version_at'));
$$;


--
-- Name: fn_template_version_set(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_template_version_set(p_version text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v text := btrim(coalesce(p_version, ''));
begin
  if public.fn_version_rank(v) is null then
    raise exception '模板版本格式非法: %（示例 v1 / v1.2）', p_version;
  end if;
  insert into public.config(key, value) values ('template_version', to_jsonb(v))
    on conflict (key) do update set value = excluded.value;
  insert into public.config(key, value) values ('template_version_at', to_jsonb(now()))
    on conflict (key) do update set value = excluded.value;
  perform public.fn_event_add('config', null, 'template_version_set', jsonb_build_object('version', v));
  return public.fn_template_version();
end $$;


--
-- Name: fn_test_age_pending_item(uuid, timestamp with time zone, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_test_age_pending_item(p_item uuid, p_created_at timestamp with time zone, p_reason text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  c_test_uid constant uuid := '05456055-e848-40bc-8e12-d6d31885e9db';  -- 2033855837@qq.com
  v_uid      uuid := auth.uid();
  v_old      timestamptz;
  v_deleted  timestamptz;
  v_creator  uuid;
begin
  -- 守卫①：仅测试账号可调用（未登录 uid 为空同样拒绝）
  if v_uid is null or v_uid <> c_test_uid then
    raise exception 'fn_test_age_pending_item 仅限测试账号（2033855837@qq.com）调用';
  end if;
  if p_created_at is null then
    raise exception 'p_created_at 必填';
  end if;

  select created_at, deleted_at, created_by into v_old, v_deleted, v_creator
    from public.pending_items where id = p_item;
  if not found then raise exception '待整理项不存在: %', p_item; end if;

  -- 守卫②：目标行须为测试数据——未入回收站，且创建者印章为空（存量等价放行）
  --        或等于调用者本人
  if v_deleted is not null then
    raise exception '该待整理项已入回收站，不能回填时间';
  end if;
  if v_creator is not null and v_creator <> v_uid then
    raise exception '该待整理项不是测试账号创建的测试数据（created_by 印章不符）';
  end if;

  -- 幂等：目标值已到位 → 不重写、不重复记账
  if p_created_at = v_old then
    return jsonb_build_object('id', p_item, 'unchanged', true, 'already', true, 'createdAt', v_old);
  end if;
  if p_created_at > v_old then
    raise exception '只允许把 created_at 改早（当前 %，收到 %）', v_old, p_created_at;
  end if;

  update public.pending_items set created_at = p_created_at where id = p_item;

  -- 守卫③：审计留痕（行 id、原值、新值、操作者、理由）
  insert into public.events (object_type, object_id, action, detail)
  values ('pending_item', p_item, 'test_age', jsonb_build_object(
    'old_created_at', v_old,
    'new_created_at', p_created_at,
    'operator', v_uid,
    'reason', coalesce(p_reason, '')));

  return jsonb_build_object(
    'id', p_item, 'aged', true,
    'oldCreatedAt', v_old, 'newCreatedAt', p_created_at);
end $$;


--
-- Name: fn_type_add(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_type_add(p_kind text, p_value text, p_display text DEFAULT NULL::text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_val  text;
  v_disp text;
  v_sort int;
begin
  if coalesce(p_kind, '') not in ('block_kind', 'relation_type') then
    raise exception '类型类别不正确：p_kind 须为 block_kind 或 relation_type（本次传入 %）', coalesce(p_kind, '(null)');
  end if;
  v_val := btrim(coalesce(p_value, ''));
  if char_length(v_val) < 1 or char_length(v_val) > 20 then
    raise exception '类型存储值须 1–20 字（本次 % 字）', char_length(v_val);
  end if;
  v_disp := btrim(coalesce(p_display, ''));
  if v_disp = '' then v_disp := v_val; end if;
  if char_length(v_disp) > 20 then
    raise exception '类型显示名须 1–20 字（本次 % 字）', char_length(v_disp);
  end if;
  if exists (select 1 from public.type_dict t where t.kind = p_kind and t.value = v_val) then
    raise exception '「%」已在字典里（%）', v_val, p_kind;
  end if;
  select coalesce(max(t.sort_index), -1) + 1 into v_sort from public.type_dict t where t.kind = p_kind;
  insert into public.type_dict(kind, value, display, locked, sort_index)
  values (p_kind, v_val, v_disp, false, v_sort);
  return json_build_object('added', true, 'kind', p_kind, 'value', v_val, 'display', v_disp, 'sortIndex', v_sort);
end
$$;


--
-- Name: fn_type_delete(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_type_delete(p_kind text, p_value text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_locked boolean;
  v_used   bigint;
begin
  if coalesce(p_kind, '') not in ('block_kind', 'relation_type') then
    raise exception '类型类别不正确：p_kind 须为 block_kind 或 relation_type（本次传入 %）', coalesce(p_kind, '(null)');
  end if;
  select t.locked into v_locked from public.type_dict t where t.kind = p_kind and t.value = p_value;
  if not found then
    raise exception '类型不存在：% / %', p_kind, coalesce(p_value, '(null)');
  end if;
  if v_locked then
    raise exception '「%」是系统内置类型（locked），不可删除；如不想在新建入口出现可改为停用', p_value;
  end if;
  if p_kind = 'block_kind' then
    select count(*) into v_used from public.blocks b where b.type = p_value;
  else
    select (select count(*) from public.relations r where r.type = p_value)
         + (select count(*) from public.pending_links l where l.type = p_value)
      into v_used;
  end if;
  if v_used > 0 then
    raise exception '「%」已被使用（% 处），不可删除；可改为停用（停用后不出现在新建入口，已有数据不受影响）', p_value, v_used;
  end if;
  delete from public.type_dict t where t.kind = p_kind and t.value = p_value;
  return json_build_object('deleted', true, 'kind', p_kind, 'value', p_value);
end
$$;


--
-- Name: fn_type_keys(text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_type_keys(p_kind text, p_include_disabled boolean DEFAULT false) RETURNS json
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_items jsonb;
begin
  if coalesce(p_kind, '') not in ('block_kind', 'relation_type') then
    raise exception '类型类别不正确：p_kind 须为 block_kind 或 relation_type（本次传入 %）', coalesce(p_kind, '(null)');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'value', t.value, 'display', t.display, 'disabled', t.disabled,
           'locked', t.locked, 'sortIndex', t.sort_index
         ) order by t.sort_index, t.value), '[]'::jsonb)
    into v_items
    from public.type_dict t
   where t.kind = p_kind
     and (coalesce(p_include_disabled, false) or not t.disabled);
  return json_build_object('kind', p_kind, 'items', v_items);
end
$$;


--
-- Name: fn_type_rename(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_type_rename(p_kind text, p_value text, p_display text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_disp text;
  v_old  text;
begin
  if coalesce(p_kind, '') not in ('block_kind', 'relation_type') then
    raise exception '类型类别不正确：p_kind 须为 block_kind 或 relation_type（本次传入 %）', coalesce(p_kind, '(null)');
  end if;
  v_disp := btrim(coalesce(p_display, ''));
  if char_length(v_disp) < 1 or char_length(v_disp) > 20 then
    raise exception '类型显示名须 1–20 字（本次 % 字）', char_length(v_disp);
  end if;
  select t.display into v_old from public.type_dict t where t.kind = p_kind and t.value = p_value;
  if not found then
    raise exception '类型不存在：% / %', p_kind, coalesce(p_value, '(null)');
  end if;
  update public.type_dict t set display = v_disp where t.kind = p_kind and t.value = p_value;
  return json_build_object('renamed', true, 'kind', p_kind, 'value', p_value,
                           'display', v_disp, 'displayBefore', v_old,
                           'valueUnchanged', true);
end
$$;


--
-- Name: fn_type_set_disabled(text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_type_set_disabled(p_kind text, p_value text, p_disabled boolean) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_cur boolean;
begin
  if coalesce(p_kind, '') not in ('block_kind', 'relation_type') then
    raise exception '类型类别不正确：p_kind 须为 block_kind 或 relation_type（本次传入 %）', coalesce(p_kind, '(null)');
  end if;
  if p_disabled is null then
    raise exception 'p_disabled 不能为空（true=停用 / false=启用）';
  end if;
  select t.disabled into v_cur from public.type_dict t where t.kind = p_kind and t.value = p_value;
  if not found then
    raise exception '类型不存在：% / %', p_kind, coalesce(p_value, '(null)');
  end if;
  if v_cur = p_disabled then
    return json_build_object('changed', false, 'already', true, 'kind', p_kind, 'value', p_value, 'disabled', v_cur);
  end if;
  update public.type_dict t set disabled = p_disabled where t.kind = p_kind and t.value = p_value;
  return json_build_object('changed', true, 'already', false, 'kind', p_kind, 'value', p_value, 'disabled', p_disabled);
end
$$;


--
-- Name: fn_version_counts_fill(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_counts_fill() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.payload is not null and jsonb_typeof(new.payload) = 'object' then
    if jsonb_typeof(coalesce(new.payload->'nodes', '[]'::jsonb)) = 'array' then
      new.node_count := jsonb_array_length(coalesce(new.payload->'nodes', '[]'::jsonb));
    end if;
    if jsonb_typeof(coalesce(new.payload->'blocks', '[]'::jsonb)) = 'array' then
      new.block_count := jsonb_array_length(coalesce(new.payload->'blocks', '[]'::jsonb));
    end if;
  end if;
  return new;
end $$;


--
-- Name: fn_version_delete(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_delete(p_version uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_row public.versions;
begin
  if p_version is null then
    raise exception '版本 id 不能为空';
  end if;

  select * into v_row from public.versions where id = p_version;

  -- 幂等：已删或不存在时返回 deleted=false，不抛异常，重复执行安全
  if v_row.id is null then
    return jsonb_build_object('id', p_version, 'deleted', false,
                              'reason', '版本不存在或已删除');
  end if;

  -- 里程碑是用户自己的存档点，不提供删除入口，避免误删不可回看
  if v_row.is_milestone then
    raise exception '里程碑版本不提供删除入口（版本 % ），请保留或另行确认', v_row.label;
  end if;

  delete from public.versions where id = p_version;

  insert into public.events(object_type, object_id, action, detail)
    values ('version', p_version, 'delete',
            jsonb_build_object('label', v_row.label,
                               'kind', v_row.kind,
                               'bytes', v_row.bytes,
                               'createdAt', v_row.created_at));

  return jsonb_build_object('id', p_version, 'deleted', true,
                            'label', v_row.label, 'bytes', v_row.bytes);
end $$;


--
-- Name: fn_version_delete(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_delete(p_version uuid, p_confirm text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v versions%rowtype;
begin
  if p_version is null then
    raise exception 'p_version 不能为空';
  end if;
  if coalesce(p_confirm, '') <> 'DELETE' then
    raise exception '确认参数不正确：p_confirm 必须为 DELETE（本次传入 %）', coalesce(p_confirm, '(null)');
  end if;
  select * into v from public.versions where id = p_version;
  if not found then
    raise exception '快照不存在：%', p_version;
  end if;
  if exists (select 1 from public.version_tombstones t where t.version_id = p_version) then
    return json_build_object('deleted', false, 'already', true, 'id', v.id, 'label', v.label, 'isMilestone', v.is_milestone);
  end if;
  insert into public.version_tombstones(version_id, reason) values (p_version, 'manual');
  return json_build_object('deleted', true, 'already', false, 'id', v.id, 'label', v.label, 'kind', v.kind, 'isMilestone', v.is_milestone);
end
$$;


--
-- Name: fn_version_list(integer, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_list(p_limit integer DEFAULT 50, p_module uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_n integer := greatest(coalesce(p_limit,50),1); v_items jsonb; v_count integer;
begin
  select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb), count(*) into v_items, v_count
  from (
    select v.id, v.created_at, v.kind, v.label, v.is_milestone, v.bytes,
           v.node_count, v.block_count, v.scope_module, v.note
      from public.versions v
     where (p_module is null or v.scope_module = p_module)
       and not exists (select 1 from public.version_tombstones t
                        where coalesce(to_jsonb(t)->>'version_id', to_jsonb(t)->>'id') = v.id::text)
     order by v.created_at desc, v.id desc
     limit v_n) x;
  return jsonb_build_object('count', v_count, 'items', v_items, 'module', to_jsonb(p_module));
end $$;


--
-- Name: fn_version_list_bak35(integer, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_list_bak35(p_limit integer DEFAULT 50, p_module uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select jsonb_build_object(
           'items',  coalesce(jsonb_agg(s.row_obj order by s.ord desc), '[]'::jsonb),
           'module', p_module,
           'count',  count(*)
         )
    from (
      select v.created_at as ord,
             jsonb_build_object(
               'id',           v.id,
               'kind',         v.kind,
               'bytes',        v.bytes,
               'label',        v.label,
               'created_at',   v.created_at,
               'is_milestone', v.is_milestone,
               'node_count',   v.node_count,
               'block_count',  v.block_count,
               'scope_module', v.scope_module,
               'note',         v.note
             ) as row_obj
        from public.versions v
       where p_module is null or v.scope_module = p_module
       order by v.created_at desc
       limit greatest(coalesce(p_limit, 50), 1)
    ) s;
$$;


--
-- Name: fn_version_note(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_note(p_version uuid, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_note text := coalesce(btrim(p_note), '');
begin
  if not exists (select 1 from public.versions where id = p_version) then
    raise exception '快照不存在: %', p_version;
  end if;
  update public.versions set note = v_note where id = p_version;
  return jsonb_build_object('id', p_version, 'note', v_note);
end $$;


--
-- Name: fn_version_rank(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_rank(p_version text) RETURNS integer
    LANGUAGE plpgsql IMMUTABLE
    AS $_$
declare v text; parts text[]; i int; n int := 0;
begin
  v := lower(btrim(coalesce(p_version, '')));
  if v !~ '^v[0-9]+(\.[0-9]+)*$' then return null; end if;
  parts := string_to_array(substr(v, 2), '.');
  for i in 1 .. array_length(parts, 1) loop
    n := n * 100 + least(greatest(coalesce(nullif(parts[i], '')::int, 0), 0), 99);
  end loop;
  return n;
end $_$;


--
-- Name: fn_version_retention_get(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_retention_get() RETURNS json
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_keep int;
  v_total int;
  v_active int;
  v_tomb int;
  v_mile int;
begin
  select (value #>> '{}')::int into v_keep from public.config where key = 'snapshot_keep';
  select count(*) into v_total from public.versions;
  select count(*) into v_tomb from public.version_tombstones;
  select count(*) into v_active from public.versions v
   where not exists (select 1 from public.version_tombstones t where t.version_id = v.id);
  select count(*) into v_mile from public.versions v
   where v.is_milestone and not exists (select 1 from public.version_tombstones t where t.version_id = v.id);
  return json_build_object('keep', v_keep, 'total', v_total, 'active', v_active, 'tombstoned', v_tomb, 'milestones', v_mile);
end
$$;


--
-- Name: fn_version_retention_set(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_retention_set(p_keep integer) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_r jsonb;
begin
  if p_keep is null or p_keep < 0 then
    raise exception '保留份数不合法：p_keep 须为不小于 0 的整数（本次传入 %）', coalesce(p_keep::text, '(null)');
  end if;
  insert into public.config(key, value) values ('snapshot_keep', to_jsonb(p_keep))
    on conflict (key) do update set value = excluded.value;
  v_r := public.fn_versions_purge(p_keep)::jsonb;
  return (v_r || jsonb_build_object('applied', true))::json;
end
$$;


--
-- Name: fn_version_rollback(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_rollback(p_version_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_version_scope(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_scope(p_version uuid, p_module uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old uuid;
begin
  select scope_module into v_old from public.versions where id = p_version;
  if not found then raise exception '快照不存在: %', p_version; end if;
  if p_module is not null and not exists (select 1 from public.modules where id = p_module) then
    raise exception '模块不存在: %', p_module;
  end if;
  update public.versions set scope_module = p_module where id = p_version;
  return jsonb_build_object('id', p_version, 'was', v_old, 'module', p_module);
end $$;


--
-- Name: fn_version_view(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_version_view(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: fn_versions_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_versions_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.payload    is distinct from old.payload
     or new.bytes   is distinct from old.bytes
     or new.kind    is distinct from old.kind
     or new.created_at is distinct from old.created_at
     or new.id      is distinct from old.id then
    raise exception '快照内容只读：payload / bytes / kind / created_at 不可改写（M5-F08 验收②）';
  end if;
  return new;
end $$;


--
-- Name: fn_versions_purge(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_versions_purge(p_keep integer) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_purged int;
  v_kept   int;
  v_mile   int;
begin
  if p_keep is null or p_keep < 0 then
    raise exception '保留份数不合法：p_keep 须为不小于 0 的整数（本次传入 %）', coalesce(p_keep::text, '(null)');
  end if;
  with cand as (
    select v.id
      from public.versions v
     where not v.is_milestone
       and not exists (select 1 from public.version_tombstones t where t.version_id = v.id)
     order by v.created_at desc, v.id desc
    offset p_keep
  ), ins as (
    insert into public.version_tombstones(version_id, reason)
    select id, 'retention' from cand
    on conflict (version_id) do nothing
    returning version_id
  )
  select count(*) into v_purged from ins;

  select count(*) into v_kept
    from public.versions v
   where not v.is_milestone
     and not exists (select 1 from public.version_tombstones t where t.version_id = v.id);
  select count(*) into v_mile
    from public.versions v
   where v.is_milestone
     and not exists (select 1 from public.version_tombstones t where t.version_id = v.id);

  return json_build_object('keep', p_keep, 'purged', v_purged, 'remaining', v_kept, 'milestones', v_mile);
end
$$;


--
-- Name: tg_blocks_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_blocks_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: tg_nodes_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_nodes_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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


--
-- Name: zf_rev_bump(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.zf_rev_bump() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.rev := coalesce(old.rev, 0) + 1;
  return new;
end $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    scope text NOT NULL,
    icon text,
    sort_index integer DEFAULT 100 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    handler text,
    requires jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT actions_key_fmt_chk CHECK ((key ~ '^[a-z0-9_.-]+$'::text)),
    CONSTRAINT actions_label_chk CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 32))),
    CONSTRAINT actions_requires_obj_chk CHECK (((requires IS NULL) OR (jsonb_typeof(requires) = 'object'::text))),
    CONSTRAINT actions_scope_chk CHECK ((scope = ANY (ARRAY['block'::text, 'node'::text, 'page'::text, 'global'::text])))
);


--
-- Name: attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    node_id uuid,
    material_id uuid,
    title text NOT NULL,
    kind text DEFAULT 'file'::text NOT NULL,
    url text DEFAULT ''::text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    bytes bigint,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    detached_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    file_name text,
    mime_type text,
    storage_path text,
    uploaded_by uuid,
    CONSTRAINT attachments_kind_check CHECK ((kind = ANY (ARRAY['file'::text, 'image'::text, 'link'::text])))
);


--
-- Name: batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_digest text,
    file_summary text,
    receipt jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_node_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_module_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    created_relation_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    updated_blocks jsonb DEFAULT '[]'::jsonb NOT NULL,
    undone_at timestamp with time zone,
    old_content_hash text,
    template_version text
);


--
-- Name: COLUMN batches.template_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.batches.template_version IS 'BUG-087：该批次导入时使用的模板版本（v1 / v1.2 …）；未知时为 null，界面如实显示「未记录」';


--
-- Name: blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    node_id uuid NOT NULL,
    type text NOT NULL,
    title text,
    content text DEFAULT ''::text NOT NULL,
    content_hash text,
    source_batch uuid,
    sort_index integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_sensitive boolean DEFAULT false NOT NULL,
    extra jsonb,
    source_type text,
    source_ref text,
    source_time text,
    source_credibility text,
    content_hash_prev text,
    content_hash_invalidated_at timestamp with time zone,
    source_page text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    render_mode text DEFAULT 'link'::text NOT NULL,
    source_anchor text,
    rev integer DEFAULT 0 NOT NULL,
    CONSTRAINT blocks_extra_object_chk CHECK (((extra IS NULL) OR (jsonb_typeof(extra) = 'object'::text))),
    CONSTRAINT blocks_items_array_chk CHECK ((jsonb_typeof(items) = 'array'::text)),
    CONSTRAINT blocks_render_mode_chk CHECK ((render_mode = ANY (ARRAY['link'::text, 'summary'::text, 'full'::text]))),
    CONSTRAINT blocks_rev_chk CHECK ((rev >= 0)),
    CONSTRAINT blocks_source_anchor_len_chk CHECK (((source_anchor IS NULL) OR (char_length(source_anchor) <= 200)))
);


--
-- Name: COLUMN blocks.extra; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocks.extra IS '区块可空扩展位（M3-F26）：{"属性名":"属性值"} 平铺对象，值只允许标量；无属性时为 NULL。';


--
-- Name: COLUMN blocks.source_page; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.blocks.source_page IS 'BUG-110：区块的来源页码（如 p.12 / 第 3 节）；与节点级 nodes.source_page 独立，只描述这一段出处';


--
-- Name: blocks_trash; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blocks_trash (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    block_id uuid NOT NULL,
    node_id uuid NOT NULL,
    type text NOT NULL,
    title text,
    content text DEFAULT ''::text NOT NULL,
    is_sensitive boolean DEFAULT false NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    trashed_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text DEFAULT 'delete'::text NOT NULL,
    merged_into uuid,
    payload jsonb NOT NULL
);


--
-- Name: config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.config (
    key text NOT NULL,
    value jsonb NOT NULL
);


--
-- Name: content_hash_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.content_hash_ledger (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    block_id uuid NOT NULL,
    node_id uuid,
    old_content_hash text,
    new_content_hash text,
    old_content text,
    kind text DEFAULT 'manual_save'::text NOT NULL,
    batch_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: deliverable_refs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deliverable_refs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    deliverable_id uuid NOT NULL,
    ref_kind text NOT NULL,
    node_id uuid,
    question_id uuid,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT deliverable_refs_check CHECK ((((ref_kind = 'node'::text) AND (node_id IS NOT NULL) AND (question_id IS NULL)) OR ((ref_kind = 'question'::text) AND (question_id IS NOT NULL) AND (node_id IS NULL)))),
    CONSTRAINT deliverable_refs_ref_kind_check CHECK ((ref_kind = ANY (ARRAY['node'::text, 'question'::text])))
);


--
-- Name: events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    object_type text NOT NULL,
    object_id uuid,
    action text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_page text
);


--
-- Name: interview_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.interview_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question_id uuid NOT NULL,
    version_type text DEFAULT '原始'::text NOT NULL,
    content text,
    is_standard boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT interview_answers_version_chk CHECK ((version_type = ANY (ARRAY['原始'::text, '升级'::text, '迭代'::text])))
);


--
-- Name: TABLE interview_answers; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.interview_answers IS 'M7 回答版本。标「标准」不改 version_type，只翻 is_standard（同事务清旧标）。';


--
-- Name: interview_object_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.interview_object_tags (
    object_type text NOT NULL,
    object_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT interview_object_tags_type_chk CHECK ((object_type = ANY (ARRAY['session'::text, 'question'::text, 'project'::text])))
);


--
-- Name: TABLE interview_object_tags; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.interview_object_tags IS 'M7 标签联结。标签正文只在 tags 一处，本表只存 id，避免同类问题因错字聚合不到。';


--
-- Name: COLUMN interview_object_tags.object_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.interview_object_tags.object_type IS 'session / question / project（project 由 SQL #17 放开；项目标签复用全库 tags 字典）';


--
-- Name: interview_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.interview_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    seq integer DEFAULT 1 NOT NULL,
    question text NOT NULL,
    intent text,
    speakable text DEFAULT '未练'::text NOT NULL,
    thread_topic text,
    prev_question_id uuid,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT interview_questions_prev_chk CHECK (((prev_question_id IS NULL) OR (prev_question_id <> id))),
    CONSTRAINT interview_questions_question_chk CHECK (((length(btrim(question)) >= 1) AND (length(btrim(question)) <= 5000))),
    CONSTRAINT interview_questions_seq_chk CHECK ((seq >= 1)),
    CONSTRAINT interview_questions_speakable_chk CHECK ((speakable = ANY (ARRAY['未练'::text, '能讲'::text, '能讲且有例子'::text])))
);


--
-- Name: TABLE interview_questions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.interview_questions IS 'M7 问题条目。本身不进节点树（不在 nodes），通过 relations(subject_type=interview_question) 反挂知识点/项目。';


--
-- Name: interview_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.interview_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company text NOT NULL,
    industry text,
    "position" text NOT NULL,
    round text,
    happened_at timestamp with time zone NOT NULL,
    result text,
    my_choice text,
    review_focus text,
    review_highlight text,
    review_weak text,
    review_fit text,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_summary text,
    CONSTRAINT interview_sessions_choice_chk CHECK (((my_choice IS NULL) OR (my_choice = ANY (ARRAY['进入下一轮'::text, '已入职'::text, '已放弃'::text, '待定'::text])))),
    CONSTRAINT interview_sessions_company_chk CHECK (((length(btrim(company)) >= 1) AND (length(btrim(company)) <= 100))),
    CONSTRAINT interview_sessions_position_chk CHECK (((length(btrim("position")) >= 1) AND (length(btrim("position")) <= 100))),
    CONSTRAINT interview_sessions_result_chk CHECK (((result IS NULL) OR (result = ANY (ARRAY['通过'::text, '未通过'::text, '待定'::text, '无回应'::text])))),
    CONSTRAINT interview_sessions_review_summary_len CHECK (((review_summary IS NULL) OR (char_length(review_summary) <= 4000))),
    CONSTRAINT interview_sessions_round_chk CHECK (((round IS NULL) OR (round = ANY (ARRAY['一面'::text, '二面'::text, '三面'::text, 'HR面'::text, '终面'::text, '其他'::text]))))
);


--
-- Name: TABLE interview_sessions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.interview_sessions IS 'M7 场次档案。进度（已记录/已复盘/已关联）是派生态，不落库；无任何评分列（M7-C01）。';


--
-- Name: COLUMN interview_sessions.review_summary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.interview_sessions.review_summary IS '批次134 M7-F01：整场复盘总结（≤4000 字，可空）。与 review_focus/highlight/weak/fit 四项并存，互不覆盖。写入只经 fn_interview_session_summary_set。';


--
-- Name: interviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.interviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question text NOT NULL,
    answer text,
    note text
);


--
-- Name: material_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.material_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    material_id uuid NOT NULL,
    node_id uuid NOT NULL,
    relation text DEFAULT 'derived'::text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT material_links_relation_check CHECK ((relation = ANY (ARRAY['derived'::text, 'reference'::text])))
);


--
-- Name: materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.materials (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    is_sensitive boolean DEFAULT false NOT NULL,
    status text DEFAULT '未拆解'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    material_type text DEFAULT 'other'::text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid DEFAULT auth.uid()
);


--
-- Name: COLUMN materials.material_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.materials.material_type IS '资料类型：ai / doc / image / note / other（默认 other，前端按此分栏筛选）';


--
-- Name: COLUMN materials.tags; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.materials.tags IS '资料标签；本补丁只建列不伪造内容，存量行留空';


--
-- Name: modules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    intro text,
    note text,
    sort_index integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mount_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mount_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    name text NOT NULL,
    url text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    category text DEFAULT '未分类'::text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    visibility text DEFAULT 'public'::text NOT NULL,
    storage_path text,
    CONSTRAINT chk_mount_links_private_path CHECK (((visibility <> 'private'::text) OR ((storage_path IS NOT NULL) AND (btrim(storage_path) <> ''::text)))),
    CONSTRAINT chk_mount_links_visibility CHECK ((visibility = ANY (ARRAY['public'::text, 'private'::text]))),
    CONSTRAINT mount_links_name_check CHECK ((btrim(name) <> ''::text)),
    CONSTRAINT mount_links_url_check CHECK ((btrim(url) <> ''::text))
);


--
-- Name: node_alias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.node_alias (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    node_id uuid NOT NULL,
    alias text NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT node_alias_alias_len_chk CHECK (((length(btrim(alias)) >= 1) AND (length(btrim(alias)) <= 80)))
);


--
-- Name: nodes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nodes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid NOT NULL,
    parent_id uuid,
    number text,
    title text NOT NULL,
    path text,
    status text DEFAULT '未整理'::text NOT NULL,
    mastery text DEFAULT '未学'::text NOT NULL,
    bookmark_note text,
    sort_index integer DEFAULT 0 NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    position_note text,
    source_page text,
    source_type text,
    source_ref text,
    source_time text,
    source_credibility text,
    review_stage smallint DEFAULT 1 NOT NULL,
    next_review_at date,
    last_reviewed_at date,
    review_count integer DEFAULT 0 NOT NULL,
    lapse_count integer DEFAULT 0 NOT NULL,
    review_paused boolean DEFAULT false NOT NULL,
    node_role text DEFAULT '普通'::text NOT NULL,
    rev integer DEFAULT 0 NOT NULL,
    CONSTRAINT nodes_mastery_check CHECK ((mastery = ANY (ARRAY['未学'::text, '在学'::text, '能讲清'::text]))),
    CONSTRAINT nodes_node_role_chk CHECK ((node_role = ANY (ARRAY['普通'::text, '索引页'::text]))),
    CONSTRAINT nodes_rev_chk CHECK ((rev >= 0)),
    CONSTRAINT nodes_review_count_chk CHECK (((review_count >= 0) AND (lapse_count >= 0))),
    CONSTRAINT nodes_review_stage_chk CHECK (((review_stage >= 1) AND (review_stage <= 5))),
    CONSTRAINT nodes_status_check CHECK ((status = ANY (ARRAY['未整理'::text, '整理中'::text, '已整理'::text, '待补充'::text, '待确认'::text])))
);


--
-- Name: pending_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pending_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source_type text NOT NULL,
    source_id uuid,
    node_id uuid,
    text text NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source_note text,
    deleted_at timestamp with time zone,
    delete_reason text,
    handled_as text,
    handled_node_id uuid,
    handled_at timestamp with time zone,
    created_by uuid DEFAULT auth.uid(),
    CONSTRAINT pending_items_handled_as_check CHECK (((handled_as IS NULL) OR (handled_as = ANY (ARRAY['resolve'::text, 'convert'::text, 'create_node'::text])))),
    CONSTRAINT pending_items_source_type_check CHECK ((source_type = ANY (ARRAY['block'::text, 'status'::text, 'inbox'::text, 'attachment'::text])))
);


--
-- Name: pending_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pending_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    from_node uuid NOT NULL,
    target_text text NOT NULL,
    type text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    activated_relation_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    extra jsonb DEFAULT '{}'::jsonb NOT NULL,
    confidence text,
    meta text
);


--
-- Name: project_blind_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_blind_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    project_id uuid,
    project_name text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    CONSTRAINT project_blind_items_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'assigned'::text, 'dismissed'::text])))
);


--
-- Name: project_deliverables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_deliverables (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_fields; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_fields (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    field_key text NOT NULL,
    field_value text DEFAULT ''::text NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: project_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    metric text NOT NULL,
    baseline text,
    change text,
    basis text,
    nature text NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_results_metric_chk CHECK (((length(btrim(metric)) >= 1) AND (length(btrim(metric)) <= 200))),
    CONSTRAINT project_results_nature_chk CHECK ((nature = ANY (ARRAY['实测已验证'::text, '团队共同成果'::text, '规划测算值'::text, '情景假设'::text])))
);


--
-- Name: TABLE project_results; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.project_results IS 'M6 量化结果条目。每条独立带数据性质（四选一必填），视图只做去重聚合，禁止求平均或汇总比率（F06）。';


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    company text,
    role_scope text,
    landing_scope text,
    start_date date,
    end_date date,
    note text,
    background text,
    responsibility text,
    solution text,
    deliverables text,
    progress_note text,
    retrospect text,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    client_request_id text,
    CONSTRAINT projects_date_order_chk CHECK (((start_date IS NULL) OR (end_date IS NULL) OR (start_date <= end_date))),
    CONSTRAINT projects_landing_scope_chk CHECK (((landing_scope IS NULL) OR (landing_scope = ANY (ARRAY['方案已提出'::text, '方案通过评审'::text, '已交接开发或实施'::text, '已上线验收'::text])))),
    CONSTRAINT projects_name_chk CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200))),
    CONSTRAINT projects_role_scope_chk CHECK (((role_scope IS NULL) OR (role_scope = ANY (ARRAY['个人独立负责'::text, '本人主导协同'::text, '参与或支持'::text]))))
);


--
-- Name: TABLE projects; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.projects IS 'M6 项目档案。九项档案字段（名称/公司/起止/背景痛点/角色职责/方案取舍/产出物/进展/复盘）+ 角色边界 + 落地边界；软删 30 天，写入只走 fn_project_* RPC。';


--
-- Name: COLUMN projects.role_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.projects.role_scope IS '角色边界三档：个人独立负责 / 本人主导协同 / 参与或支持；空=未标注';


--
-- Name: COLUMN projects.landing_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.projects.landing_scope IS '落地边界四档：方案已提出 / 方案通过评审 / 已交接开发或实施 / 已上线验收；每次变更写 events(object_type=project)';


--
-- Name: COLUMN projects.client_request_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.projects.client_request_id IS '幂等键：同一键重复提交返回同一行且 created=false';


--
-- Name: relations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.relations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    from_node uuid NOT NULL,
    to_node uuid NOT NULL,
    type text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    extra jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    invalidated_at timestamp with time zone,
    invalidated_reason text,
    note_updated_at timestamp with time zone,
    subject_type text DEFAULT 'node'::text,
    to_type text DEFAULT 'node'::text,
    CONSTRAINT relations_subject_type_chk CHECK ((COALESCE(subject_type, 'node'::text) = ANY (ARRAY['node'::text, 'interview_question'::text, 'project'::text]))),
    CONSTRAINT relations_to_type_chk CHECK ((COALESCE(to_type, 'node'::text) = ANY (ARRAY['node'::text, 'project'::text]))),
    CONSTRAINT relations_type_check CHECK ((type = ANY (ARRAY['上游依赖'::text, '下游延伸'::text, '对比辨析'::text, '跨模块协同'::text, '实战案例应用'::text, '面试考察记录'::text, '矛盾待裁决'::text])))
);


--
-- Name: review_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    node_id uuid NOT NULL,
    reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
    result text NOT NULL,
    stage_before smallint,
    stage_after smallint,
    interval_days integer,
    due_at date,
    client_request_id text,
    CONSTRAINT review_log_result_chk CHECK ((result = ANY (ARRAY['ok'::text, 'fuzzy'::text, 'fail'::text, 'skipped'::text])))
);


--
-- Name: snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_id uuid,
    name text NOT NULL,
    bookmark_node_id uuid,
    distribution jsonb DEFAULT '{}'::jsonb NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    definition text,
    parent_id uuid,
    merged_into uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tags_name_len_chk CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 64))),
    CONSTRAINT tags_not_self_chk CHECK (((merged_into IS NULL) OR (merged_into <> id))),
    CONSTRAINT tags_parent_not_self_chk CHECK (((parent_id IS NULL) OR (parent_id <> id)))
);


--
-- Name: type_dict; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.type_dict (
    kind text NOT NULL,
    value text NOT NULL,
    display text NOT NULL,
    disabled boolean DEFAULT false NOT NULL,
    locked boolean DEFAULT false NOT NULL,
    sort_index integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT type_dict_kind_check CHECK ((kind = ANY (ARRAY['block_kind'::text, 'relation_type'::text])))
);


--
-- Name: v_actions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_actions AS
 SELECT id,
    key,
    label,
    scope,
    icon,
    sort_index,
    handler,
    requires,
    created_at,
    updated_at
   FROM public.actions
  WHERE enabled
  ORDER BY scope, sort_index, key;


--
-- Name: v_block_ext; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_block_ext AS
 SELECT id,
    node_id,
    items,
    render_mode,
    source_anchor,
    rev
   FROM public.blocks b;


--
-- Name: v_block_sources; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_block_sources AS
 SELECT b.id AS block_id,
    b.node_id,
    n.title AS node_title,
    n.number AS node_number,
    b.title AS block_title,
    b.source_type,
    b.source_ref,
    b.source_time,
    COALESCE(b.source_credibility, '待核实'::text) AS source_credibility,
        CASE
            WHEN COALESCE(b.is_sensitive, false) THEN NULL::text
            ELSE b.content
        END AS content,
    COALESCE(b.is_sensitive, false) AS is_sensitive,
    b.sort_index,
    b.updated_at
   FROM (public.blocks b
     JOIN public.nodes n ON ((n.id = b.node_id)))
  WHERE (b.type = '来源'::text);


--
-- Name: v_block_trash; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_block_trash AS
 SELECT t.id AS trash_id,
    t.block_id,
    t.node_id,
    n.title AS node_title,
    n.number AS node_number,
    t.type,
    t.title,
        CASE
            WHEN t.is_sensitive THEN NULL::text
            ELSE t.content
        END AS content,
        CASE
            WHEN t.is_sensitive THEN '[已掩码]'::text
            ELSE t.content
        END AS content_masked,
    t.is_sensitive,
    t.sort_index,
    t.trashed_at,
    (t.trashed_at + '30 days'::interval) AS expires_at,
    t.reason,
    t.merged_into
   FROM (public.blocks_trash t
     LEFT JOIN public.nodes n ON ((n.id = t.node_id)));


--
-- Name: v_blocks; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_blocks AS
 SELECT z.id,
    z.node_id,
    z.type,
    z.title,
    z.content,
    z.content_hash,
    z.is_sensitive,
    z.source_batch,
    z.sort_index,
    z.updated_at,
    z.content_masked,
    z.extra,
    z.source_type,
    z.source_ref,
    z.source_time,
    z.source_credibility,
    b2.source_page
   FROM (( SELECT z_1.id,
            z_1.node_id,
            z_1.type,
            z_1.title,
            z_1.content,
            z_1.content_hash,
            z_1.is_sensitive,
            z_1.source_batch,
            z_1.sort_index,
            z_1.updated_at,
            z_1.content_masked,
            b2_1.extra,
            b2_1.source_type,
            b2_1.source_ref,
            b2_1.source_time,
            COALESCE(b2_1.source_credibility, '待核实'::text) AS source_credibility
           FROM (( SELECT b.id,
                    b.node_id,
                    b.type,
                    b.title,
                        CASE
                            WHEN b.is_sensitive THEN NULL::text
                            ELSE b.content
                        END AS content,
                    b.content_hash,
                    b.is_sensitive,
                    b.source_batch,
                    b.sort_index,
                    b.updated_at,
                    b.is_sensitive AS content_masked
                   FROM public.blocks b) z_1
             JOIN public.blocks b2_1 ON ((b2_1.id = z_1.id)))) z
     JOIN public.blocks b2 ON ((b2.id = z.id)));


--
-- Name: v_deliverable_refs; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_deliverable_refs AS
 SELECT r.id,
    r.deliverable_id,
    r.ref_kind,
    r.node_id,
    r.question_id,
    r.note,
    r.created_at,
    d.project_id,
    d.title AS deliverable_title,
    n.number AS node_number,
    n.title AS node_title,
    iv.question AS question_text
   FROM (((public.deliverable_refs r
     JOIN public.project_deliverables d ON ((d.id = r.deliverable_id)))
     LEFT JOIN public.nodes n ON ((n.id = r.node_id)))
     LEFT JOIN public.interviews iv ON ((iv.id = r.question_id)));


--
-- Name: v_events; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_events AS
 SELECT id,
    object_type,
    object_id,
    action,
    detail,
    created_at,
    (detail ->> 'old_status'::text) AS old_status,
    source_page
   FROM ( SELECT e.id,
            e.object_type,
            e.object_id,
            e.action,
            (((COALESCE(e.detail, '{}'::jsonb) - 'content'::text) - 'body'::text) - 'answer'::text) AS detail,
            e.created_at,
            e.source_page
           FROM public.events e) z;


--
-- Name: v_interview_answers; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_interview_answers AS
 SELECT a.id,
    a.question_id,
    a.version_type,
    a.content,
    a.is_standard,
    a.created_at,
    a.updated_at,
    q.session_id,
    q.seq,
    q.question,
    q.deleted_at AS question_deleted_at,
    s.company,
    s."position",
    s.round,
    s.happened_at,
    s.deleted_at AS session_deleted_at
   FROM ((public.interview_answers a
     JOIN public.interview_questions q ON ((q.id = a.question_id)))
     JOIN public.interview_sessions s ON ((s.id = q.session_id)));


--
-- Name: VIEW v_interview_answers; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_interview_answers IS 'M7 回答全版本（原始/升级/迭代）。v_interview_* 只暴露两段正文，版本历史与导出必须走本视图；迭代版本不进 V4 对比列。';


--
-- Name: v_interview_questions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_interview_questions AS
 SELECT q.id,
    q.session_id,
    q.seq,
    q.question,
    q.intent,
    q.speakable,
    q.thread_topic,
    q.prev_question_id,
    q.deleted_at,
    q.created_at,
    q.updated_at,
    s.company,
    s."position",
    s.round,
    s.happened_at,
    s.result,
    s.deleted_at AS session_deleted_at,
    ( SELECT count(*) AS count
           FROM public.relations r
          WHERE ((r.from_node = q.id) AND (r.subject_type = 'interview_question'::text) AND (r.invalidated_at IS NULL))) AS relation_count,
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', tg.id, 'name', tg.name) ORDER BY tg.name) AS jsonb_agg
           FROM (public.interview_object_tags ot
             JOIN public.tags tg ON ((tg.id = ot.tag_id)))
          WHERE ((ot.object_type = 'question'::text) AND (ot.object_id = q.id))), '[]'::jsonb) AS tags,
    ( SELECT a.id
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND a.is_standard)
         LIMIT 1) AS standard_answer_id,
    ( SELECT count(*) AS count
           FROM public.interview_answers a
          WHERE (a.question_id = q.id)) AS answer_count,
    ( SELECT a.content
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND (a.version_type = '原始'::text))
          ORDER BY a.created_at DESC
         LIMIT 1) AS original_answer,
    ( SELECT a.content
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND (a.version_type = '升级'::text))
          ORDER BY a.created_at DESC
         LIMIT 1) AS upgrade_answer,
    ( SELECT a.version_type
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND a.is_standard)
         LIMIT 1) AS standard_answer_version,
    ( SELECT a.content
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND a.is_standard)
         LIMIT 1) AS standard_answer_content,
    ( SELECT a.updated_at
           FROM public.interview_answers a
          WHERE ((a.question_id = q.id) AND a.is_standard)
         LIMIT 1) AS standard_answer_updated_at,
    ( SELECT count(*) AS count
           FROM public.relations r
          WHERE ((r.from_node = q.id) AND (r.subject_type = 'interview_question'::text) AND (COALESCE(r.to_type, 'node'::text) = 'node'::text) AND (r.invalidated_at IS NULL))) AS node_relation_count,
    ( SELECT count(*) AS count
           FROM public.relations r
          WHERE ((r.from_node = q.id) AND (r.subject_type = 'interview_question'::text) AND (r.to_type = 'project'::text) AND (r.invalidated_at IS NULL))) AS project_relation_count
   FROM (public.interview_questions q
     JOIN public.interview_sessions s ON ((s.id = q.session_id)));


--
-- Name: VIEW v_interview_questions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_interview_questions IS 'M7 V3/V4 数据源。SQL #17 追加标准答案版本与正文、以及「节点关联数 / 项目关联数」两个分端点计数。';


--
-- Name: v_interview_relations; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_interview_relations AS
 SELECT r.id,
    r.type,
    r.note,
    r.invalidated_at,
    r.created_at,
    r.from_node AS question_id,
    q.question,
    q.seq,
    s.id AS session_id,
    s.company,
    s."position",
    s.round,
    s.happened_at,
        CASE
            WHEN (COALESCE(r.to_type, 'node'::text) = 'node'::text) THEN r.to_node
            ELSE NULL::uuid
        END AS node_id,
    n.number AS node_number,
    n.title AS node_title,
    n.module_id,
    COALESCE(r.to_type, 'node'::text) AS to_type,
        CASE
            WHEN (r.to_type = 'project'::text) THEN r.to_node
            ELSE NULL::uuid
        END AS project_id,
    p.name AS project_name,
    p.role_scope AS project_role_scope,
    p.landing_scope AS project_landing_scope,
    p.archived_at AS project_archived_at,
    p.deleted_at AS project_deleted_at
   FROM ((((public.relations r
     JOIN public.interview_questions q ON ((q.id = r.from_node)))
     JOIN public.interview_sessions s ON ((s.id = q.session_id)))
     LEFT JOIN public.nodes n ON (((n.id = r.to_node) AND (COALESCE(r.to_type, 'node'::text) = 'node'::text))))
     LEFT JOIN public.projects p ON (((p.id = r.to_node) AND (r.to_type = 'project'::text))))
  WHERE (r.subject_type = 'interview_question'::text);


--
-- Name: VIEW v_interview_relations; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_interview_relations IS 'M7 F04 关联数据面。node_id 只在节点端点有值、project_id 只在项目端点有值；按 node_id 过滤即节点页「★项目与面试」，按 project_id 过滤即项目页「被引用的面试问题」。';


--
-- Name: v_interview_session_ext; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_interview_session_ext AS
 SELECT id,
    review_summary,
    updated_at
   FROM public.interview_sessions s
  WHERE (deleted_at IS NULL);


--
-- Name: VIEW v_interview_session_ext; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_interview_session_ext IS '批次134 M7-F01：整场复盘总结只读出口（id/review_summary/updated_at）。前端 app/mod-b134.js 缺此视图时降级为本机暂存。';


--
-- Name: v_interview_sessions; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_interview_sessions AS
 WITH q AS (
         SELECT q_1.session_id,
            count(*) FILTER (WHERE (q_1.deleted_at IS NULL)) AS question_count,
            count(*) FILTER (WHERE ((q_1.deleted_at IS NULL) AND (EXISTS ( SELECT 1
                   FROM public.relations r
                  WHERE ((r.from_node = q_1.id) AND (r.subject_type = 'interview_question'::text) AND (r.invalidated_at IS NULL)))))) AS linked_question_count,
            count(*) FILTER (WHERE ((q_1.deleted_at IS NULL) AND (EXISTS ( SELECT 1
                   FROM public.relations r
                  WHERE ((r.from_node = q_1.id) AND (r.subject_type = 'interview_question'::text) AND (r.to_type = 'project'::text) AND (r.invalidated_at IS NULL)))))) AS linked_project_question_count
           FROM public.interview_questions q_1
          GROUP BY q_1.session_id
        ), t AS (
         SELECT ot.object_id,
            jsonb_agg(jsonb_build_object('id', tg.id, 'name', tg.name) ORDER BY tg.name) AS tags
           FROM (public.interview_object_tags ot
             JOIN public.tags tg ON ((tg.id = ot.tag_id)))
          WHERE (ot.object_type = 'session'::text)
          GROUP BY ot.object_id
        ), l AS (
         SELECT r.to_node,
            count(*) AS linked_count
           FROM public.relations r
          WHERE ((r.subject_type = 'interview_question'::text) AND (r.invalidated_at IS NULL))
          GROUP BY r.to_node
        )
 SELECT s.id,
    s.company,
    s.industry,
    s."position",
    s.round,
    s.happened_at,
    s.result,
    s.my_choice,
    s.review_focus,
    s.review_highlight,
    s.review_weak,
    s.review_fit,
    COALESCE(q.question_count, (0)::bigint) AS question_count,
    COALESCE(q.linked_question_count, (0)::bigint) AS linked_question_count,
    COALESCE(t.tags, '[]'::jsonb) AS tags,
        CASE
            WHEN (s.deleted_at IS NOT NULL) THEN '已删除'::text
            WHEN (COALESCE(q.linked_question_count, (0)::bigint) > 0) THEN '已关联'::text
            WHEN (COALESCE(NULLIF(btrim(COALESCE(s.review_focus, ''::text)), ''::text), NULLIF(btrim(COALESCE(s.review_highlight, ''::text)), ''::text), NULLIF(btrim(COALESCE(s.review_weak, ''::text)), ''::text), NULLIF(btrim(COALESCE(s.review_fit, ''::text)), ''::text)) IS NOT NULL) THEN '已复盘'::text
            ELSE '已记录'::text
        END AS progress,
    s.deleted_at,
    s.created_at,
    s.updated_at,
    COALESCE(q.linked_project_question_count, (0)::bigint) AS linked_project_question_count
   FROM ((public.interview_sessions s
     LEFT JOIN q ON ((q.session_id = s.id)))
     LEFT JOIN t ON ((t.object_id = s.id)));


--
-- Name: VIEW v_interview_sessions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_interview_sessions IS 'M7 V1/V2 数据源。progress 三态递进（已记录→已复盘→已关联），派生态、不回写任何字段。SQL #17 追加 linked_project_question_count（已关联项目的题数）。';


--
-- Name: v_links; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_links AS
 SELECT id,
    from_node,
    target_text,
    type,
    note,
    activated_relation_id,
    created_at
   FROM public.pending_links;


--
-- Name: v_material_links; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_material_links AS
 SELECT l.id,
    l.material_id,
    m.title AS material_title,
    m.is_sensitive,
    l.node_id,
    n.title AS node_title,
    n.number AS node_number,
    n.path AS node_path,
    n.module_id,
    mo.name AS module_name,
    (n.deleted_at IS NOT NULL) AS node_deleted,
    l.relation,
    l.note,
    l.created_at
   FROM (((public.material_links l
     JOIN public.materials m ON ((m.id = l.material_id)))
     JOIN public.nodes n ON ((n.id = l.node_id)))
     JOIN public.modules mo ON ((mo.id = n.module_id)));


--
-- Name: v_material_stats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_material_stats AS
 SELECT material_id,
    title,
    is_sensitive,
    status,
    derived_count,
    reference_count,
    (derived_count + reference_count) AS node_count,
    status_expected,
    (status = status_expected) AS status_in_sync
   FROM ( SELECT m.id AS material_id,
            m.title,
            m.is_sensitive,
            m.status,
            COALESCE(s.derived_count, (0)::bigint) AS derived_count,
            COALESCE(s.reference_count, (0)::bigint) AS reference_count,
                CASE
                    WHEN (COALESCE(s.derived_count, (0)::bigint) > 0) THEN '已拆解'::text
                    WHEN (COALESCE(s.reference_count, (0)::bigint) > 0) THEN '已引用'::text
                    ELSE '未拆解'::text
                END AS status_expected
           FROM (public.materials m
             LEFT JOIN ( SELECT material_links.material_id,
                    count(*) FILTER (WHERE (material_links.relation = 'derived'::text)) AS derived_count,
                    count(*) FILTER (WHERE (material_links.relation = 'reference'::text)) AS reference_count
                   FROM public.material_links
                  GROUP BY material_links.material_id) s ON ((s.material_id = m.id)))) x;


--
-- Name: v_materials_base; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_materials_base AS
 SELECT id,
    title,
        CASE
            WHEN is_sensitive THEN NULL::text
            ELSE body
        END AS body,
    is_sensitive,
    status,
    created_at,
    is_sensitive AS content_masked
   FROM public.materials m;


--
-- Name: VIEW v_materials_base; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_materials_base IS 'v_materials 的原定义（掩码逻辑），仅供 v_materials 包装视图读取，不对外授权';


--
-- Name: v_materials; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_materials AS
 SELECT id,
    title,
    body,
    is_sensitive,
    status,
    created_at,
    content_masked,
    material_type,
    tags,
    ( SELECT count(*) AS count
           FROM public.material_links l
          WHERE (l.material_id = z.id)) AS link_count
   FROM ( SELECT b.id,
            b.title,
            b.body,
            b.is_sensitive,
            b.status,
            b.created_at,
            b.content_masked,
            m.material_type,
            m.tags
           FROM (public.v_materials_base b
             JOIN public.materials m ON ((m.id = b.id)))) z;


--
-- Name: v_module_stats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_module_stats AS
 SELECT m.id AS module_id,
    m.name,
    m.intro,
    m.note,
    m.sort_index,
    m.archived_at,
    COALESCE(n.node_count, (0)::bigint) AS node_count,
    COALESCE(n.done_count, (0)::bigint) AS done_count,
    n.last_updated
   FROM (public.modules m
     LEFT JOIN ( SELECT nodes.module_id,
            count(*) FILTER (WHERE (nodes.deleted_at IS NULL)) AS node_count,
            count(*) FILTER (WHERE ((nodes.deleted_at IS NULL) AND (nodes.status = '已整理'::text))) AS done_count,
            max(nodes.updated_at) FILTER (WHERE (nodes.deleted_at IS NULL)) AS last_updated
           FROM public.nodes
          GROUP BY nodes.module_id) n ON ((n.module_id = m.id)));


--
-- Name: v_node_aliases; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_node_aliases AS
 SELECT a.id,
    a.node_id,
    n.title AS node_title,
    n.number AS node_number,
    a.alias,
    a.sort_index,
    a.created_at,
    ( SELECT (count(*))::integer AS count
           FROM (public.node_alias b
             JOIN public.nodes bn ON ((bn.id = b.node_id)))
          WHERE ((lower(b.alias) = lower(a.alias)) AND (b.node_id <> a.node_id) AND (bn.deleted_at IS NULL))) AS conflict_count
   FROM (public.node_alias a
     JOIN public.nodes n ON ((n.id = a.node_id)))
  WHERE (n.deleted_at IS NULL);


--
-- Name: v_node_attachments; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_node_attachments AS
 SELECT a.id,
    a.node_id,
    n.title AS node_title,
    n.number AS node_number,
    a.material_id,
    m.title AS material_title,
    a.title,
    a.kind,
    a.url,
    a.note,
    a.bytes,
    a.detached_at,
    a.created_at
   FROM ((public.attachments a
     LEFT JOIN public.nodes n ON ((n.id = a.node_id)))
     LEFT JOIN public.materials m ON ((m.id = a.material_id)))
  WHERE (a.deleted_at IS NULL);


--
-- Name: v_node_ext; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_node_ext AS
 SELECT id,
    node_role,
    rev
   FROM public.nodes n;


--
-- Name: v_node_materials; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_node_materials AS
 SELECT l.node_id,
    l.material_id,
    m.title AS material_title,
    m.is_sensitive,
    m.status AS material_status,
    l.relation,
    l.created_at
   FROM (public.material_links l
     JOIN public.materials m ON ((m.id = l.material_id)));


--
-- Name: v_node_sources; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_node_sources AS
 SELECT n.id,
    n.module_id,
    m.name AS module_name,
    n.number,
    n.title,
    n.path,
    n.source_type,
    n.source_ref,
    n.source_time,
    COALESCE(n.source_credibility, '待核实'::text) AS source_credibility,
    n.updated_at
   FROM (public.nodes n
     JOIN public.modules m ON ((m.id = n.module_id)))
  WHERE ((n.deleted_at IS NULL) AND ((n.source_type IS NOT NULL) OR (n.source_ref IS NOT NULL) OR (n.source_time IS NOT NULL) OR (n.source_credibility IS NOT NULL)));


--
-- Name: v_nodes; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_nodes AS
 SELECT z.id,
    z.module_id,
    z.module_name,
    z.parent_id,
    z.number,
    z.title,
    z.status,
    z.mastery,
    z.tags,
    z.bookmark_note,
    z.sort_index,
    z.created_at,
    z.updated_at,
    z.deleted_at,
    z.path,
    z.position_note,
    z.source_page,
    z.source_type,
    z.source_ref,
    z.source_time,
    z.source_credibility,
    n2.review_stage,
    n2.next_review_at,
    n2.last_reviewed_at,
    n2.review_count,
    n2.lapse_count,
    n2.review_paused
   FROM (( SELECT z_1.id,
            z_1.module_id,
            z_1.module_name,
            z_1.parent_id,
            z_1.number,
            z_1.title,
            z_1.status,
            z_1.mastery,
            z_1.tags,
            z_1.bookmark_note,
            z_1.sort_index,
            z_1.created_at,
            z_1.updated_at,
            z_1.deleted_at,
            z_1.path,
            z_1.position_note,
            z_1.source_page,
            n2_1.source_type,
            n2_1.source_ref,
            n2_1.source_time,
            COALESCE(n2_1.source_credibility, '待核实'::text) AS source_credibility
           FROM (( SELECT z_1_1.id,
                    z_1_1.module_id,
                    z_1_1.module_name,
                    z_1_1.parent_id,
                    z_1_1.number,
                    z_1_1.title,
                    z_1_1.status,
                    z_1_1.mastery,
                    z_1_1.tags,
                    z_1_1.bookmark_note,
                    z_1_1.sort_index,
                    z_1_1.created_at,
                    z_1_1.updated_at,
                    z_1_1.deleted_at,
                    z_1_1.path,
                    n2_1_1.position_note,
                    n2_1_1.source_page
                   FROM (( SELECT n.id,
                            n.module_id,
                            m.name AS module_name,
                            n.parent_id,
                            n.number,
                            n.title,
                            n.status,
                            n.mastery,
                            n.tags,
                            n.bookmark_note,
                            n.sort_index,
                            n.created_at,
                            n.updated_at,
                            n.deleted_at,
                            n.path
                           FROM (public.nodes n
                             JOIN public.modules m ON ((m.id = n.module_id)))) z_1_1
                     JOIN public.nodes n2_1_1 ON ((n2_1_1.id = z_1_1.id)))) z_1
             JOIN public.nodes n2_1 ON ((n2_1.id = z_1.id)))) z
     JOIN public.nodes n2 ON ((n2.id = z.id)));


--
-- Name: v_pending_live; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_pending_live AS
 SELECT p.id,
    p.source_type,
    p.source_id,
    p.node_id,
    p.text,
    p.source_note,
    p.created_at,
    n.title AS node_title,
    n.number AS node_number
   FROM (public.pending_items p
     LEFT JOIN public.nodes n ON ((n.id = p.node_id)))
  WHERE ((p.resolved_at IS NULL) AND (p.deleted_at IS NULL) AND ((p.node_id IS NULL) OR (n.deleted_at IS NULL)));


--
-- Name: v_project_blind_items; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_project_blind_items AS
 SELECT i.id,
    i.title,
    i.note,
    i.project_id,
    i.project_name,
    pr.name AS project_name_current,
    i.status,
    i.created_at,
    i.resolved_at
   FROM (public.project_blind_items i
     LEFT JOIN public.projects pr ON ((pr.id = i.project_id)));


--
-- Name: v_project_deliverables; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_project_deliverables AS
 SELECT id,
    project_id,
    title,
    body,
    sort_index,
    created_at,
    updated_at,
    ( SELECT count(*) AS count
           FROM public.deliverable_refs r
          WHERE (r.deliverable_id = d.id)) AS ref_count
   FROM public.project_deliverables d;


--
-- Name: v_project_fields; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_project_fields AS
 SELECT id,
    project_id,
    field_key,
    field_value,
    sort_index,
    created_at,
    updated_at
   FROM public.project_fields;


--
-- Name: v_projects; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_projects AS
 WITH rel AS (
         SELECT p_1.id AS project_id,
            count(*) FILTER (WHERE ((r.subject_type = 'project'::text) AND (COALESCE(r.to_type, 'node'::text) = 'node'::text) AND (r.invalidated_at IS NULL))) AS related_node_count,
            count(*) FILTER (WHERE ((r.subject_type = 'interview_question'::text) AND (r.to_type = 'project'::text) AND (r.invalidated_at IS NULL))) AS related_question_count
           FROM (public.projects p_1
             LEFT JOIN public.relations r ON ((((r.subject_type = 'project'::text) AND (r.from_node = p_1.id)) OR ((r.subject_type = 'interview_question'::text) AND (r.to_type = 'project'::text) AND (r.to_node = p_1.id)))))
          GROUP BY p_1.id
        ), res AS (
         SELECT pr.project_id,
            count(*) AS result_count,
            jsonb_agg(DISTINCT pr.nature) AS result_natures
           FROM public.project_results pr
          GROUP BY pr.project_id
        ), land AS (
         SELECT e.object_id,
            max(e.created_at) AS landing_changed_at
           FROM public.events e
          WHERE ((e.object_type = 'project'::text) AND (e.action = 'project_landing_change'::text))
          GROUP BY e.object_id
        ), tg AS (
         SELECT ot.object_id,
            jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) ORDER BY t.name) AS tags
           FROM (public.interview_object_tags ot
             JOIN public.tags t ON ((t.id = ot.tag_id)))
          WHERE (ot.object_type = 'project'::text)
          GROUP BY ot.object_id
        )
 SELECT p.id,
    p.name,
    p.company,
    p.role_scope,
    p.landing_scope,
    p.start_date,
    p.end_date,
    COALESCE(NULLIF(btrim(COALESCE(p.role_scope, ''::text)), ''::text), '未标注'::text) AS role_label,
    COALESCE(NULLIF(btrim(COALESCE(p.landing_scope, ''::text)), ''::text), '未标注'::text) AS landing_label,
    COALESCE(rel.related_node_count, (0)::bigint) AS related_node_count,
    COALESCE(rel.related_question_count, (0)::bigint) AS related_question_count,
    COALESCE(res.result_count, (0)::bigint) AS result_count,
    COALESCE(res.result_natures, '[]'::jsonb) AS result_natures,
    land.landing_changed_at,
    COALESCE(tg.tags, '[]'::jsonb) AS tags,
    p.note,
    p.background,
    p.responsibility,
    p.solution,
    p.deliverables,
    p.progress_note,
    p.retrospect,
    p.archived_at,
    p.deleted_at,
    p.created_at,
    p.updated_at,
        CASE
            WHEN (p.deleted_at IS NOT NULL) THEN '已删除'::text
            WHEN (p.archived_at IS NOT NULL) THEN '已归档'::text
            WHEN (NULLIF(btrim(COALESCE(p.retrospect, ''::text)), ''::text) IS NOT NULL) THEN '已复盘'::text
            WHEN ((p.end_date IS NOT NULL) AND (p.end_date < CURRENT_DATE)) THEN '已结束'::text
            ELSE '进行中'::text
        END AS progress
   FROM ((((public.projects p
     LEFT JOIN rel ON ((rel.project_id = p.id)))
     LEFT JOIN res ON ((res.project_id = p.id)))
     LEFT JOIN land ON ((land.object_id = p.id)))
     LEFT JOIN tg ON ((tg.object_id = p.id)));


--
-- Name: VIEW v_projects; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_projects IS 'M6 V1/V2 数据源。关联知识数/被引用问题数/落地变更时间/数据性质去重数组全部派生，不落统计列；result_natures 只供筛选（禁止求平均或汇总比率）。';


--
-- Name: v_relation_repairs; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_relation_repairs AS
 SELECT r.id AS relation_id,
    r.type,
    r.note,
    r.invalidated_at,
    r.invalidated_reason,
    r.from_node,
    fn.title AS from_title,
    fn.number AS from_number,
    fn.module_id AS from_module,
    fm.name AS from_module_name,
    fn.deleted_at AS from_deleted_at,
    r.to_node,
    tn.title AS to_title,
    tn.number AS to_number,
    tn.module_id AS to_module,
    tm.name AS to_module_name,
    tn.deleted_at AS to_deleted_at,
    ((fn.deleted_at IS NULL) AND (tn.deleted_at IS NULL)) AS both_active,
        CASE
            WHEN ((fn.deleted_at IS NULL) AND (tn.deleted_at IS NULL)) THEN 'ready_to_revive'::text
            ELSE 'waiting_restore'::text
        END AS repair_status,
    (r.invalidated_at + '30 days'::interval) AS expires_at,
    COALESCE(fm.name, '未归属模块'::text) AS repair_group
   FROM ((((public.relations r
     JOIN public.nodes fn ON ((fn.id = r.from_node)))
     JOIN public.nodes tn ON ((tn.id = r.to_node)))
     LEFT JOIN public.modules fm ON ((fm.id = fn.module_id)))
     LEFT JOIN public.modules tm ON ((tm.id = tn.module_id)))
  WHERE (r.invalidated_at IS NOT NULL);


--
-- Name: v_relations; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_relations AS
 SELECT z.id,
    z.from_node,
    z.to_node,
    z.type,
    z.note,
    z.created_at,
    z.from_title,
    z.from_number,
    z.to_title,
    z.to_number,
    z.invalidated_at,
    z.invalidated_reason,
    r2.extra,
    NULLIF((r2.extra ->> 'dimension'::text), ''::text) AS dimension,
    NULLIF((r2.extra ->> 'verdict'::text), ''::text) AS verdict,
    NULLIF((r2.extra ->> 'verdict_at'::text), ''::text) AS verdict_at,
    NULLIF((r2.extra ->> 'interface'::text), ''::text) AS interface,
    (r2.extra -> 'dims'::text) AS dims,
    r2.note_updated_at
   FROM (( SELECT z_1.id,
            z_1.from_node,
            z_1.to_node,
            z_1.type,
            z_1.note,
            z_1.created_at,
            z_1.from_title,
            z_1.from_number,
            z_1.to_title,
            z_1.to_number,
            r2_1.invalidated_at,
            r2_1.invalidated_reason
           FROM (( SELECT r.id,
                    r.from_node,
                    r.to_node,
                    r.type,
                    r.note,
                    r.created_at,
                    a.title AS from_title,
                    a.number AS from_number,
                    b.title AS to_title,
                    b.number AS to_number
                   FROM ((public.relations r
                     JOIN public.nodes a ON ((a.id = r.from_node)))
                     JOIN public.nodes b ON ((b.id = r.to_node)))) z_1
             JOIN public.relations r2_1 ON ((r2_1.id = z_1.id)))) z
     JOIN public.relations r2 ON ((r2.id = z.id)));


--
-- Name: v_review_log; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_review_log WITH (security_invoker=off) AS
 SELECT l.id,
    l.node_id,
    n.title AS node_title,
    n.number AS node_number,
    n.module_id,
    m.name AS module_name,
    l.reviewed_at,
    l.result,
        CASE l.result
            WHEN 'ok'::text THEN '记得'::text
            WHEN 'fuzzy'::text THEN '有点模糊'::text
            WHEN 'fail'::text THEN '忘了'::text
            ELSE '跳过'::text
        END AS result_label,
    l.stage_before,
    l.stage_after,
    l.interval_days,
    l.due_at,
    l.client_request_id
   FROM ((public.review_log l
     JOIN public.nodes n ON ((n.id = l.node_id)))
     LEFT JOIN public.modules m ON ((m.id = n.module_id)));


--
-- Name: v_tag_usage; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_tag_usage AS
 SELECT t.id,
    t.name,
    t.definition,
    t.parent_id,
    t.merged_into,
    COALESCE(m.name, t.name) AS canonical_name,
    ( SELECT count(*) AS count
           FROM public.nodes n
          WHERE ((n.deleted_at IS NULL) AND (COALESCE(m.name, t.name) = ANY (COALESCE(n.tags, '{}'::text[]))))) AS usage_count,
    t.created_at,
    t.updated_at
   FROM (public.tags t
     LEFT JOIN public.tags m ON ((m.id = t.merged_into)));


--
-- Name: VIEW v_tag_usage; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_tag_usage IS '标签列表 + 派生态使用计数（M3-F22）：usage_count 由 nodes.tags 现算，无计数列、无缓存。';


--
-- Name: version_tombstones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.version_tombstones (
    version_id uuid NOT NULL,
    deleted_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text DEFAULT 'manual'::text NOT NULL,
    CONSTRAINT version_tombstones_reason_check CHECK ((reason = ANY (ARRAY['manual'::text, 'retention'::text])))
);


--
-- Name: versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'auto'::text NOT NULL,
    label text,
    is_milestone boolean DEFAULT false NOT NULL,
    payload jsonb NOT NULL,
    bytes integer NOT NULL,
    node_count integer,
    block_count integer,
    scope_module uuid,
    note text DEFAULT ''::text NOT NULL,
    CONSTRAINT versions_kind_check CHECK ((kind = ANY (ARRAY['auto'::text, 'manual'::text, 'pre-rollback'::text, 'pre-undo'::text, 'pre-delete'::text])))
);


--
-- Name: actions actions_key_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.actions
    ADD CONSTRAINT actions_key_uq UNIQUE (key);


--
-- Name: actions actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.actions
    ADD CONSTRAINT actions_pkey PRIMARY KEY (id);


--
-- Name: attachments attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_pkey PRIMARY KEY (id);


--
-- Name: batches batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_pkey PRIMARY KEY (id);


--
-- Name: blocks blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (id);


--
-- Name: blocks_trash blocks_trash_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks_trash
    ADD CONSTRAINT blocks_trash_pkey PRIMARY KEY (id);


--
-- Name: config config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.config
    ADD CONSTRAINT config_pkey PRIMARY KEY (key);


--
-- Name: content_hash_ledger content_hash_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.content_hash_ledger
    ADD CONSTRAINT content_hash_ledger_pkey PRIMARY KEY (id);


--
-- Name: deliverable_refs deliverable_refs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliverable_refs
    ADD CONSTRAINT deliverable_refs_pkey PRIMARY KEY (id);


--
-- Name: events events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);


--
-- Name: interview_answers interview_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_answers
    ADD CONSTRAINT interview_answers_pkey PRIMARY KEY (id);


--
-- Name: interview_object_tags interview_object_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_object_tags
    ADD CONSTRAINT interview_object_tags_pkey PRIMARY KEY (object_type, object_id, tag_id);


--
-- Name: interview_questions interview_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_questions
    ADD CONSTRAINT interview_questions_pkey PRIMARY KEY (id);


--
-- Name: interview_sessions interview_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_sessions
    ADD CONSTRAINT interview_sessions_pkey PRIMARY KEY (id);


--
-- Name: interviews interviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interviews
    ADD CONSTRAINT interviews_pkey PRIMARY KEY (id);


--
-- Name: material_links material_links_material_id_node_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_links
    ADD CONSTRAINT material_links_material_id_node_id_key UNIQUE (material_id, node_id);


--
-- Name: material_links material_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_links
    ADD CONSTRAINT material_links_pkey PRIMARY KEY (id);


--
-- Name: materials materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_pkey PRIMARY KEY (id);


--
-- Name: modules modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.modules
    ADD CONSTRAINT modules_pkey PRIMARY KEY (id);


--
-- Name: mount_links mount_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mount_links
    ADD CONSTRAINT mount_links_pkey PRIMARY KEY (id);


--
-- Name: node_alias node_alias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.node_alias
    ADD CONSTRAINT node_alias_pkey PRIMARY KEY (id);


--
-- Name: nodes nodes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nodes
    ADD CONSTRAINT nodes_pkey PRIMARY KEY (id);


--
-- Name: pending_items pending_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_items
    ADD CONSTRAINT pending_items_pkey PRIMARY KEY (id);


--
-- Name: pending_links pending_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_links
    ADD CONSTRAINT pending_links_pkey PRIMARY KEY (id);


--
-- Name: project_blind_items project_blind_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_blind_items
    ADD CONSTRAINT project_blind_items_pkey PRIMARY KEY (id);


--
-- Name: project_deliverables project_deliverables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_deliverables
    ADD CONSTRAINT project_deliverables_pkey PRIMARY KEY (id);


--
-- Name: project_fields project_fields_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_fields
    ADD CONSTRAINT project_fields_pkey PRIMARY KEY (id);


--
-- Name: project_results project_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_results
    ADD CONSTRAINT project_results_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: relations relations_from_node_to_node_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.relations
    ADD CONSTRAINT relations_from_node_to_node_type_key UNIQUE (from_node, to_node, type);


--
-- Name: relations relations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.relations
    ADD CONSTRAINT relations_pkey PRIMARY KEY (id);


--
-- Name: review_log review_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_log
    ADD CONSTRAINT review_log_pkey PRIMARY KEY (id);


--
-- Name: snapshots snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_pkey PRIMARY KEY (id);


--
-- Name: tags tags_name_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_name_uq UNIQUE (name);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: type_dict type_dict_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.type_dict
    ADD CONSTRAINT type_dict_pkey PRIMARY KEY (kind, value);


--
-- Name: version_tombstones version_tombstones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_tombstones
    ADD CONSTRAINT version_tombstones_pkey PRIMARY KEY (version_id);


--
-- Name: versions versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.versions
    ADD CONSTRAINT versions_pkey PRIMARY KEY (id);


--
-- Name: actions_scope_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX actions_scope_idx ON public.actions USING btree (scope, sort_index);


--
-- Name: attachments_material_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attachments_material_idx ON public.attachments USING btree (material_id) WHERE (deleted_at IS NULL);


--
-- Name: attachments_node_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attachments_node_idx ON public.attachments USING btree (node_id) WHERE (deleted_at IS NULL);


--
-- Name: attachments_storage_path_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX attachments_storage_path_uidx ON public.attachments USING btree (storage_path) WHERE ((storage_path IS NOT NULL) AND (deleted_at IS NULL));


--
-- Name: blocks_extra_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_extra_gin ON public.blocks USING gin (extra jsonb_path_ops);


--
-- Name: blocks_node_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_node_idx ON public.blocks USING btree (node_id);


--
-- Name: blocks_sensitive_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_sensitive_idx ON public.blocks USING btree (is_sensitive) WHERE is_sensitive;


--
-- Name: blocks_source_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_source_type_idx ON public.blocks USING btree (source_type) WHERE (source_type IS NOT NULL);


--
-- Name: blocks_title_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_title_trgm_idx ON public.blocks USING gin (title public.gin_trgm_ops);


--
-- Name: blocks_trash_node_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_trash_node_idx ON public.blocks_trash USING btree (node_id, trashed_at DESC);


--
-- Name: blocks_trash_trashed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_trash_trashed_idx ON public.blocks_trash USING btree (trashed_at DESC);


--
-- Name: blocks_type_idx2; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX blocks_type_idx2 ON public.blocks USING btree (type);


--
-- Name: content_hash_ledger_block_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX content_hash_ledger_block_idx ON public.content_hash_ledger USING btree (block_id, created_at DESC);


--
-- Name: deliverable_refs_node_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX deliverable_refs_node_uq ON public.deliverable_refs USING btree (deliverable_id, node_id) WHERE (ref_kind = 'node'::text);


--
-- Name: deliverable_refs_question_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX deliverable_refs_question_uq ON public.deliverable_refs USING btree (deliverable_id, question_id) WHERE (ref_kind = 'question'::text);


--
-- Name: idx_events_open_obj; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_open_obj ON public.events USING btree (object_type, object_id, action, created_at DESC, id DESC) WHERE (action = ANY (ARRAY['node_open'::text, 'project_open'::text, 'interview_open'::text]));


--
-- Name: idx_mount_links_user_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mount_links_user_sort ON public.mount_links USING btree (user_id, sort);


--
-- Name: interview_answers_question_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_answers_question_idx ON public.interview_answers USING btree (question_id, version_type, created_at DESC);


--
-- Name: interview_answers_standard_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX interview_answers_standard_uq ON public.interview_answers USING btree (question_id) WHERE is_standard;


--
-- Name: interview_object_tags_tag_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_object_tags_tag_idx ON public.interview_object_tags USING btree (tag_id);


--
-- Name: interview_questions_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_questions_session_idx ON public.interview_questions USING btree (session_id, seq, created_at);


--
-- Name: interview_questions_thread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_questions_thread_idx ON public.interview_questions USING btree (thread_topic) WHERE (thread_topic IS NOT NULL);


--
-- Name: interview_questions_trash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_questions_trash_idx ON public.interview_questions USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: interview_sessions_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_sessions_company_idx ON public.interview_sessions USING btree (lower(company));


--
-- Name: interview_sessions_happened_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_sessions_happened_idx ON public.interview_sessions USING btree (happened_at DESC);


--
-- Name: interview_sessions_trash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interview_sessions_trash_idx ON public.interview_sessions USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: interviews_question_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX interviews_question_trgm_idx ON public.interviews USING gin (question public.gin_trgm_ops);


--
-- Name: material_links_material_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX material_links_material_idx ON public.material_links USING btree (material_id);


--
-- Name: material_links_node_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX material_links_node_idx ON public.material_links USING btree (node_id);


--
-- Name: materials_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX materials_type_idx ON public.materials USING btree (material_type);


--
-- Name: materials_updated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX materials_updated_idx ON public.materials USING btree (updated_at DESC);


--
-- Name: modules_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX modules_name_trgm_idx ON public.modules USING gin (name public.gin_trgm_ops);


--
-- Name: modules_note_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX modules_note_trgm_idx ON public.modules USING gin (note public.gin_trgm_ops);


--
-- Name: node_alias_alias_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX node_alias_alias_idx ON public.node_alias USING btree (lower(alias));


--
-- Name: node_alias_node_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX node_alias_node_uq ON public.node_alias USING btree (node_id, lower(alias));


--
-- Name: nodes_module_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_module_idx ON public.nodes USING btree (module_id);


--
-- Name: nodes_next_review_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_next_review_at_idx ON public.nodes USING btree (next_review_at) WHERE ((next_review_at IS NOT NULL) AND (deleted_at IS NULL));


--
-- Name: nodes_parent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_parent_idx ON public.nodes USING btree (parent_id);


--
-- Name: nodes_path_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_path_trgm_idx ON public.nodes USING gin (path public.gin_trgm_ops);


--
-- Name: nodes_tags_gin_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_tags_gin_idx ON public.nodes USING gin (tags);


--
-- Name: nodes_title_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX nodes_title_trgm_idx ON public.nodes USING gin (title public.gin_trgm_ops);


--
-- Name: pending_items_deleted_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pending_items_deleted_idx ON public.pending_items USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: pending_items_live_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX pending_items_live_idx ON public.pending_items USING btree (created_at) WHERE ((resolved_at IS NULL) AND (deleted_at IS NULL));


--
-- Name: project_blind_items_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_blind_items_status_idx ON public.project_blind_items USING btree (status, created_at DESC);


--
-- Name: project_deliverables_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_deliverables_project_idx ON public.project_deliverables USING btree (project_id, sort_index);


--
-- Name: project_fields_project_key_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX project_fields_project_key_uq ON public.project_fields USING btree (project_id, field_key);


--
-- Name: project_results_nature_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_results_nature_idx ON public.project_results USING btree (nature);


--
-- Name: project_results_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_results_project_idx ON public.project_results USING btree (project_id, sort_index, created_at);


--
-- Name: projects_archived_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_archived_idx ON public.projects USING btree (archived_at) WHERE (archived_at IS NOT NULL);


--
-- Name: projects_client_request_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX projects_client_request_uq ON public.projects USING btree (client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: projects_landing_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_landing_idx ON public.projects USING btree (landing_scope) WHERE (deleted_at IS NULL);


--
-- Name: projects_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_name_idx ON public.projects USING btree (lower(name));


--
-- Name: projects_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_name_trgm_idx ON public.projects USING gin (name public.gin_trgm_ops);


--
-- Name: projects_role_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_role_idx ON public.projects USING btree (role_scope) WHERE (deleted_at IS NULL);


--
-- Name: projects_trash_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_trash_idx ON public.projects USING btree (deleted_at) WHERE (deleted_at IS NOT NULL);


--
-- Name: relations_boundary_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX relations_boundary_idx ON public.relations USING btree (from_node, to_node) WHERE (invalidated_at IS NULL);


--
-- Name: relations_note_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX relations_note_trgm_idx ON public.relations USING gin (note public.gin_trgm_ops);


--
-- Name: review_log_idem_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX review_log_idem_uq ON public.review_log USING btree (node_id, client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: review_log_node_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX review_log_node_idx ON public.review_log USING btree (node_id, reviewed_at DESC);


--
-- Name: tags_merged_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tags_merged_idx ON public.tags USING btree (merged_into);


--
-- Name: versions_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX versions_created_idx ON public.versions USING btree (created_at DESC);


--
-- Name: versions_scope_module_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX versions_scope_module_idx ON public.versions USING btree (scope_module, created_at DESC);


--
-- Name: blocks blocks_log_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER blocks_log_event AFTER INSERT OR DELETE OR UPDATE ON public.blocks FOR EACH ROW EXECUTE FUNCTION public.tg_blocks_event();


--
-- Name: nodes nodes_log_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER nodes_log_event AFTER INSERT OR UPDATE ON public.nodes FOR EACH ROW EXECUTE FUNCTION public.tg_nodes_event();


--
-- Name: blocks trg_blocks_position_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_blocks_position_sync AFTER INSERT OR DELETE OR UPDATE OF type, content ON public.blocks FOR EACH ROW EXECUTE FUNCTION public.fn_blocks_position_sync();


--
-- Name: blocks trg_blocks_rev; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_blocks_rev BEFORE UPDATE ON public.blocks FOR EACH ROW EXECUTE FUNCTION public.zf_rev_bump();


--
-- Name: blocks trg_blocks_source_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_blocks_source_sync BEFORE INSERT OR UPDATE OF type, content ON public.blocks FOR EACH ROW EXECUTE FUNCTION public.fn_blocks_source_sync();


--
-- Name: events trg_events_prune_open; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_events_prune_open AFTER INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION public.fn_events_prune_open();


--
-- Name: events trg_events_source_page_fill; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_events_source_page_fill BEFORE INSERT ON public.events FOR EACH ROW EXECUTE FUNCTION public.fn_events_source_page_fill();


--
-- Name: material_links trg_material_links_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_material_links_sync AFTER INSERT OR DELETE OR UPDATE OF material_id, relation ON public.material_links FOR EACH ROW EXECUTE FUNCTION public.fn_material_links_sync();


--
-- Name: materials trg_materials_type_fill; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_materials_type_fill BEFORE INSERT OR UPDATE ON public.materials FOR EACH ROW EXECUTE FUNCTION public.fn_materials_type_fill();


--
-- Name: mount_links trg_mount_links_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_mount_links_touch BEFORE UPDATE ON public.mount_links FOR EACH ROW EXECUTE FUNCTION public.fn_mount_links_touch();


--
-- Name: nodes trg_node_attachments_detach; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_node_attachments_detach AFTER UPDATE OF deleted_at ON public.nodes FOR EACH ROW EXECUTE FUNCTION public.fn_node_attachments_detach();


--
-- Name: nodes trg_nodes_rev; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_nodes_rev BEFORE UPDATE ON public.nodes FOR EACH ROW EXECUTE FUNCTION public.zf_rev_bump();


--
-- Name: relations trg_relations_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_relations_event AFTER INSERT OR DELETE ON public.relations FOR EACH ROW EXECUTE FUNCTION public.fn_relations_event();


--
-- Name: relations trg_relations_subject_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_relations_subject_guard BEFORE INSERT OR UPDATE OF from_node, to_node, subject_type, to_type ON public.relations FOR EACH ROW EXECUTE FUNCTION public.fn_relations_subject_guard();


--
-- Name: nodes trg_tags_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tags_sync AFTER INSERT OR UPDATE OF tags ON public.nodes FOR EACH ROW EXECUTE FUNCTION public.fn_tags_sync();


--
-- Name: versions trg_versions_counts; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_versions_counts BEFORE INSERT OR UPDATE ON public.versions FOR EACH ROW EXECUTE FUNCTION public.fn_version_counts_fill();


--
-- Name: versions trg_versions_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_versions_guard BEFORE UPDATE ON public.versions FOR EACH ROW EXECUTE FUNCTION public.fn_versions_guard();


--
-- Name: attachments attachments_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.materials(id) ON DELETE SET NULL;


--
-- Name: attachments attachments_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE SET NULL;


--
-- Name: blocks blocks_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: deliverable_refs deliverable_refs_deliverable_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliverable_refs
    ADD CONSTRAINT deliverable_refs_deliverable_id_fkey FOREIGN KEY (deliverable_id) REFERENCES public.project_deliverables(id) ON DELETE CASCADE;


--
-- Name: deliverable_refs deliverable_refs_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliverable_refs
    ADD CONSTRAINT deliverable_refs_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: deliverable_refs deliverable_refs_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deliverable_refs
    ADD CONSTRAINT deliverable_refs_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.interviews(id) ON DELETE CASCADE;


--
-- Name: interview_answers interview_answers_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_answers
    ADD CONSTRAINT interview_answers_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.interview_questions(id) ON DELETE CASCADE;


--
-- Name: interview_object_tags interview_object_tags_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_object_tags
    ADD CONSTRAINT interview_object_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.tags(id) ON DELETE CASCADE;


--
-- Name: interview_questions interview_questions_prev_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_questions
    ADD CONSTRAINT interview_questions_prev_question_id_fkey FOREIGN KEY (prev_question_id) REFERENCES public.interview_questions(id) ON DELETE SET NULL;


--
-- Name: interview_questions interview_questions_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.interview_questions
    ADD CONSTRAINT interview_questions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.interview_sessions(id) ON DELETE CASCADE;


--
-- Name: material_links material_links_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_links
    ADD CONSTRAINT material_links_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.materials(id) ON DELETE CASCADE;


--
-- Name: material_links material_links_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_links
    ADD CONSTRAINT material_links_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: node_alias node_alias_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.node_alias
    ADD CONSTRAINT node_alias_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: nodes nodes_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nodes
    ADD CONSTRAINT nodes_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.modules(id) ON DELETE CASCADE;


--
-- Name: nodes nodes_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nodes
    ADD CONSTRAINT nodes_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: pending_items pending_items_handled_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_items
    ADD CONSTRAINT pending_items_handled_node_id_fkey FOREIGN KEY (handled_node_id) REFERENCES public.nodes(id) ON DELETE SET NULL;


--
-- Name: pending_items pending_items_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_items
    ADD CONSTRAINT pending_items_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: pending_links pending_links_activated_relation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_links
    ADD CONSTRAINT pending_links_activated_relation_id_fkey FOREIGN KEY (activated_relation_id) REFERENCES public.relations(id) ON DELETE SET NULL;


--
-- Name: pending_links pending_links_from_node_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pending_links
    ADD CONSTRAINT pending_links_from_node_fkey FOREIGN KEY (from_node) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: project_blind_items project_blind_items_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_blind_items
    ADD CONSTRAINT project_blind_items_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: project_deliverables project_deliverables_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_deliverables
    ADD CONSTRAINT project_deliverables_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_fields project_fields_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_fields
    ADD CONSTRAINT project_fields_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_results project_results_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_results
    ADD CONSTRAINT project_results_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: review_log review_log_node_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_log
    ADD CONSTRAINT review_log_node_id_fkey FOREIGN KEY (node_id) REFERENCES public.nodes(id) ON DELETE CASCADE;


--
-- Name: snapshots snapshots_module_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.snapshots
    ADD CONSTRAINT snapshots_module_id_fkey FOREIGN KEY (module_id) REFERENCES public.modules(id) ON DELETE SET NULL;


--
-- Name: tags tags_merged_into_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_merged_into_fkey FOREIGN KEY (merged_into) REFERENCES public.tags(id) ON DELETE SET NULL;


--
-- Name: tags tags_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.tags(id) ON DELETE SET NULL;


--
-- Name: version_tombstones version_tombstones_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.version_tombstones
    ADD CONSTRAINT version_tombstones_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.versions(id) ON DELETE CASCADE;


--
-- Name: versions versions_scope_module_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.versions
    ADD CONSTRAINT versions_scope_module_fkey FOREIGN KEY (scope_module) REFERENCES public.modules(id) ON DELETE SET NULL;


--
-- Name: attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: batches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;

--
-- Name: blocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

--
-- Name: config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.config ENABLE ROW LEVEL SECURITY;

--
-- Name: deliverable_refs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.deliverable_refs ENABLE ROW LEVEL SECURITY;

--
-- Name: events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

--
-- Name: interview_answers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.interview_answers ENABLE ROW LEVEL SECURITY;

--
-- Name: interview_object_tags; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.interview_object_tags ENABLE ROW LEVEL SECURITY;

--
-- Name: interview_questions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.interview_questions ENABLE ROW LEVEL SECURITY;

--
-- Name: interview_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.interview_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: interviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;

--
-- Name: materials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;

--
-- Name: modules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;

--
-- Name: mount_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mount_links ENABLE ROW LEVEL SECURITY;

--
-- Name: nodes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.nodes ENABLE ROW LEVEL SECURITY;

--
-- Name: attachments owner_all_attachments; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_attachments ON public.attachments TO authenticated USING (true) WITH CHECK (true);


--
-- Name: batches owner_all_batches; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_batches ON public.batches TO authenticated USING (true) WITH CHECK (true);


--
-- Name: blocks owner_all_blocks; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_blocks ON public.blocks TO authenticated USING (true) WITH CHECK (true);


--
-- Name: config owner_all_config; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_config ON public.config TO authenticated USING (true) WITH CHECK (true);


--
-- Name: deliverable_refs owner_all_deliverable_refs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_deliverable_refs ON public.deliverable_refs TO authenticated USING (true) WITH CHECK (true);


--
-- Name: events owner_all_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_events ON public.events TO authenticated USING (true) WITH CHECK (true);


--
-- Name: interview_answers owner_all_interview_answers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_interview_answers ON public.interview_answers TO authenticated USING (true) WITH CHECK (true);


--
-- Name: interview_object_tags owner_all_interview_object_tags; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_interview_object_tags ON public.interview_object_tags TO authenticated USING (true) WITH CHECK (true);


--
-- Name: interview_questions owner_all_interview_questions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_interview_questions ON public.interview_questions TO authenticated USING (true) WITH CHECK (true);


--
-- Name: interview_sessions owner_all_interview_sessions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_interview_sessions ON public.interview_sessions TO authenticated USING (true) WITH CHECK (true);


--
-- Name: interviews owner_all_interviews; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_interviews ON public.interviews TO authenticated USING (true) WITH CHECK (true);


--
-- Name: materials owner_all_materials; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_materials ON public.materials TO authenticated USING (true) WITH CHECK (true);


--
-- Name: modules owner_all_modules; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_modules ON public.modules TO authenticated USING (true) WITH CHECK (true);


--
-- Name: mount_links owner_all_mount_links; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_mount_links ON public.mount_links TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));


--
-- Name: nodes owner_all_nodes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_nodes ON public.nodes TO authenticated USING (true) WITH CHECK (true);


--
-- Name: pending_items owner_all_pending_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_pending_items ON public.pending_items TO authenticated USING (true) WITH CHECK (true);


--
-- Name: pending_links owner_all_pending_links; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_pending_links ON public.pending_links TO authenticated USING (true) WITH CHECK (true);


--
-- Name: project_blind_items owner_all_project_blind_items; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_project_blind_items ON public.project_blind_items TO authenticated USING (true) WITH CHECK (true);


--
-- Name: project_deliverables owner_all_project_deliverables; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_project_deliverables ON public.project_deliverables TO authenticated USING (true) WITH CHECK (true);


--
-- Name: project_fields owner_all_project_fields; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_project_fields ON public.project_fields TO authenticated USING (true) WITH CHECK (true);


--
-- Name: project_results owner_all_project_results; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_project_results ON public.project_results TO authenticated USING (true) WITH CHECK (true);


--
-- Name: projects owner_all_projects; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_projects ON public.projects TO authenticated USING (true) WITH CHECK (true);


--
-- Name: relations owner_all_relations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_relations ON public.relations TO authenticated USING (true) WITH CHECK (true);


--
-- Name: review_log owner_all_review_log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_review_log ON public.review_log FOR SELECT TO authenticated USING (true);


--
-- Name: snapshots owner_all_snapshots; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_snapshots ON public.snapshots TO authenticated USING (true) WITH CHECK (true);


--
-- Name: versions owner_all_versions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY owner_all_versions ON public.versions TO authenticated USING (true) WITH CHECK (true);


--
-- Name: pending_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pending_items ENABLE ROW LEVEL SECURITY;

--
-- Name: pending_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pending_links ENABLE ROW LEVEL SECURITY;

--
-- Name: project_blind_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_blind_items ENABLE ROW LEVEL SECURITY;

--
-- Name: project_deliverables; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_deliverables ENABLE ROW LEVEL SECURITY;

--
-- Name: project_fields; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_fields ENABLE ROW LEVEL SECURITY;

--
-- Name: project_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_results ENABLE ROW LEVEL SECURITY;

--
-- Name: projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

--
-- Name: relations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.relations ENABLE ROW LEVEL SECURITY;

--
-- Name: review_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.review_log ENABLE ROW LEVEL SECURITY;

--
-- Name: snapshots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: type_dict; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.type_dict ENABLE ROW LEVEL SECURITY;

--
-- Name: version_tombstones; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.version_tombstones ENABLE ROW LEVEL SECURITY;

--
-- Name: versions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.versions ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION fn_action_list(p_scope text, p_include_disabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_action_list(p_scope text, p_include_disabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_action_list(p_scope text, p_include_disabled boolean) TO authenticated;


--
-- Name: FUNCTION fn_action_set_enabled(p_key text, p_enabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_action_set_enabled(p_key text, p_enabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_action_set_enabled(p_key text, p_enabled boolean) TO authenticated;


--
-- Name: FUNCTION fn_action_upsert(p_key text, p_label text, p_scope text, p_icon text, p_sort integer, p_enabled boolean, p_handler text, p_requires jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_action_upsert(p_key text, p_label text, p_scope text, p_icon text, p_sort integer, p_enabled boolean, p_handler text, p_requires jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_action_upsert(p_key text, p_label text, p_scope text, p_icon text, p_sort integer, p_enabled boolean, p_handler text, p_requires jsonb) TO authenticated;


--
-- Name: FUNCTION fn_alias_add(p_node uuid, p_alias text, p_sort integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_alias_add(p_node uuid, p_alias text, p_sort integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_alias_add(p_node uuid, p_alias text, p_sort integer) TO authenticated;


--
-- Name: FUNCTION fn_alias_list(p_node uuid, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_alias_list(p_node uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_alias_list(p_node uuid, p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_alias_remove(p_alias uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_alias_remove(p_alias uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_alias_remove(p_alias uuid) TO authenticated;


--
-- Name: FUNCTION fn_apply_import(p_plan jsonb, p_bookmark boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_apply_import(p_plan jsonb, p_bookmark boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_apply_import(p_plan jsonb, p_bookmark boolean) TO authenticated;


--
-- Name: FUNCTION fn_attachment_add(p_title text, p_kind text, p_url text, p_node uuid, p_material uuid, p_note text, p_bytes bigint, p_to_library boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_add(p_title text, p_kind text, p_url text, p_node uuid, p_material uuid, p_note text, p_bytes bigint, p_to_library boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_add(p_title text, p_kind text, p_url text, p_node uuid, p_material uuid, p_note text, p_bytes bigint, p_to_library boolean) TO authenticated;


--
-- Name: FUNCTION fn_attachment_delete(p_attachment uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_delete(p_attachment uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_delete(p_attachment uuid) TO authenticated;


--
-- Name: FUNCTION fn_attachment_link(p_attachment uuid, p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_link(p_attachment uuid, p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_link(p_attachment uuid, p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_attachment_list(p_node uuid, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_list(p_node uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_list(p_node uuid, p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_attachment_orphans(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_orphans() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_orphans() TO authenticated;


--
-- Name: FUNCTION fn_attachment_path_ok(p_path text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_path_ok(p_path text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_path_ok(p_path text) TO authenticated;


--
-- Name: FUNCTION fn_attachment_register(p_node uuid, p_file_name text, p_mime_type text, p_size_bytes bigint, p_storage_path text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_attachment_register(p_node uuid, p_file_name text, p_mime_type text, p_size_bytes bigint, p_storage_path text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_attachment_register(p_node uuid, p_file_name text, p_mime_type text, p_size_bytes bigint, p_storage_path text) TO authenticated;


--
-- Name: FUNCTION fn_backup(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_backup() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_backup() TO authenticated;


--
-- Name: FUNCTION fn_backup_full(p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_backup_full(p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_backup_full(p_note text) TO authenticated;


--
-- Name: FUNCTION fn_backup_full_bak36(p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_backup_full_bak36(p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_backup_full_bak36(p_note text) TO authenticated;


--
-- Name: FUNCTION fn_backup_preview(p_backup jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_backup_preview(p_backup jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_backup_preview(p_backup jsonb) TO authenticated;


--
-- Name: FUNCTION fn_batch_delete(p_batch uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_batch_delete(p_batch uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_batch_delete(p_batch uuid) TO authenticated;


--
-- Name: FUNCTION fn_batch_list(p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_batch_list(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_batch_list(p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_batch_template_set(p_batch uuid, p_version text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_batch_template_set(p_batch uuid, p_version text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_batch_template_set(p_batch uuid, p_version text) TO authenticated;


--
-- Name: FUNCTION fn_batch_undo(p_batch uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_batch_undo(p_batch uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_batch_undo(p_batch uuid) TO authenticated;


--
-- Name: FUNCTION fn_block_copy(p_block uuid, p_node uuid, p_sort integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_copy(p_block uuid, p_node uuid, p_sort integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_copy(p_block uuid, p_node uuid, p_sort integer) TO authenticated;


--
-- Name: FUNCTION fn_block_create(p_node uuid, p_type text, p_title text, p_content text, p_sensitive boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_create(p_node uuid, p_type text, p_title text, p_content text, p_sensitive boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_create(p_node uuid, p_type text, p_title text, p_content text, p_sensitive boolean) TO authenticated;


--
-- Name: FUNCTION fn_block_delete(p_block uuid, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_delete(p_block uuid, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_delete(p_block uuid, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_extra_clear(p_block uuid, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_extra_clear(p_block uuid, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_extra_clear(p_block uuid, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_extra_set(p_block uuid, p_extra jsonb, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_extra_set(p_block uuid, p_extra jsonb, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_extra_set(p_block uuid, p_extra jsonb, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_hash_history(p_block uuid, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_hash_history(p_block uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_hash_history(p_block uuid, p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_block_hash_ledger_add(p_block uuid, p_node uuid, p_old_hash text, p_new_hash text, p_old_content text, p_kind text, p_batch uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_hash_ledger_add(p_block uuid, p_node uuid, p_old_hash text, p_new_hash text, p_old_content text, p_kind text, p_batch uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_hash_ledger_add(p_block uuid, p_node uuid, p_old_hash text, p_new_hash text, p_old_content text, p_kind text, p_batch uuid) TO authenticated;


--
-- Name: FUNCTION fn_block_hash_restore(p_block uuid, p_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_hash_restore(p_block uuid, p_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_hash_restore(p_block uuid, p_hash text) TO authenticated;


--
-- Name: FUNCTION fn_block_import_is_duplicate(p_block uuid, p_content text, p_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_import_is_duplicate(p_block uuid, p_content text, p_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_import_is_duplicate(p_block uuid, p_content text, p_hash text) TO authenticated;


--
-- Name: FUNCTION fn_block_items_set(p_block uuid, p_items jsonb, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_items_set(p_block uuid, p_items jsonb, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_items_set(p_block uuid, p_items jsonb, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_move(p_block uuid, p_dir integer, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_move(p_block uuid, p_dir integer, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_move(p_block uuid, p_dir integer, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_purge(p_block uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_purge(p_block uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_purge(p_block uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_block_relocate(p_block uuid, p_node uuid, p_sort integer, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_relocate(p_block uuid, p_node uuid, p_sort integer, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_relocate(p_block uuid, p_node uuid, p_sort integer, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_rename(p_block uuid, p_title text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_rename(p_block uuid, p_title text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_rename(p_block uuid, p_title text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_render_mode_set(p_block uuid, p_mode text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_render_mode_set(p_block uuid, p_mode text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_render_mode_set(p_block uuid, p_mode text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_restore(p_trash uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_restore(p_trash uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_restore(p_trash uuid) TO authenticated;


--
-- Name: FUNCTION fn_block_reveal(p_block uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_reveal(p_block uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_reveal(p_block uuid) TO authenticated;


--
-- Name: FUNCTION fn_block_save(p_block uuid, p_content text, p_content_hash text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_save(p_block uuid, p_content text, p_content_hash text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_save(p_block uuid, p_content text, p_content_hash text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_set_sensitive(p_block uuid, p_sensitive boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_set_sensitive(p_block uuid, p_sensitive boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_set_sensitive(p_block uuid, p_sensitive boolean) TO authenticated;


--
-- Name: FUNCTION fn_block_source_anchor_set(p_block uuid, p_anchor text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_source_anchor_set(p_block uuid, p_anchor text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_source_anchor_set(p_block uuid, p_anchor text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_source_page_set(p_block uuid, p_page text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_source_page_set(p_block uuid, p_page text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_source_page_set(p_block uuid, p_page text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_source_set(p_block uuid, p_patch jsonb, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_source_set(p_block uuid, p_patch jsonb, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_source_set(p_block uuid, p_patch jsonb, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_block_trash_purge(p_trash uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_block_trash_purge(p_trash uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_block_trash_purge(p_trash uuid) TO authenticated;


--
-- Name: FUNCTION fn_blocks_position_sync(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_blocks_position_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_blocks_position_sync() TO authenticated;


--
-- Name: FUNCTION fn_blocks_source_sync(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_blocks_source_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_blocks_source_sync() TO authenticated;


--
-- Name: FUNCTION fn_compliance_bad_keys(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_compliance_bad_keys(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_compliance_bad_keys(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_compliance_is_scoring_key(p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_compliance_is_scoring_key(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_compliance_is_scoring_key(p_key text) TO authenticated;


--
-- Name: FUNCTION fn_compliance_no_scoring(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_compliance_no_scoring(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_compliance_no_scoring(p_payload jsonb) TO authenticated;


--
-- Name: FUNCTION fn_create_version(p_kind text, p_label text, p_milestone boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_create_version(p_kind text, p_label text, p_milestone boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_create_version(p_kind text, p_label text, p_milestone boolean) TO authenticated;


--
-- Name: FUNCTION fn_event_add(p_object text, p_id uuid, p_action text, p_detail jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_event_add(p_object text, p_id uuid, p_action text, p_detail jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_event_add(p_object text, p_id uuid, p_action text, p_detail jsonb) TO authenticated;


--
-- Name: FUNCTION fn_event_write_enabled(p_table text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_event_write_enabled(p_table text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_event_write_enabled(p_table text) TO authenticated;


--
-- Name: FUNCTION fn_events_muted(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_events_muted() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_events_muted() TO authenticated;


--
-- Name: FUNCTION fn_export(p_opts jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_export(p_opts jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_export(p_opts jsonb) TO authenticated;


--
-- Name: FUNCTION fn_import_version_check(p_version text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_import_version_check(p_version text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_import_version_check(p_version text) TO authenticated;


--
-- Name: FUNCTION fn_inbox_add(p_text text, p_source_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_inbox_add(p_text text, p_source_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_inbox_add(p_text text, p_source_note text) TO authenticated;


--
-- Name: FUNCTION fn_inbox_list(p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_inbox_list(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_inbox_list(p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_interview_compare(p_tag text, p_cols integer, p_max integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_compare(p_tag text, p_cols integer, p_max integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_compare(p_tag text, p_cols integer, p_max integer) TO authenticated;


--
-- Name: FUNCTION fn_interview_delete(p_object text, p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_delete(p_object text, p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_delete(p_object text, p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_export(p_session uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_export(p_session uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_export(p_session uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_export_session(p_session uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_export_session(p_session uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_export_session(p_session uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_no_scoring_ddl(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_no_scoring_ddl() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_no_scoring_ddl() TO authenticated;


--
-- Name: FUNCTION fn_interview_purge(p_object text, p_id uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_purge(p_object text, p_id uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_purge(p_object text, p_id uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_interview_relation_create(p_question uuid, p_node uuid, p_type text, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_relation_create(p_question uuid, p_node uuid, p_type text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_relation_create(p_question uuid, p_node uuid, p_type text, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_interview_relation_remove(p_relation uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_relation_remove(p_relation uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_relation_remove(p_relation uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_reorder_questions(p_session uuid, p_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_reorder_questions(p_session uuid, p_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_reorder_questions(p_session uuid, p_ids uuid[]) TO authenticated;


--
-- Name: FUNCTION fn_interview_restore(p_object text, p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_restore(p_object text, p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_restore(p_object text, p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_search(p_query text, p_limit integer, p_offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_search(p_query text, p_limit integer, p_offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_search(p_query text, p_limit integer, p_offset integer) TO authenticated;


--
-- Name: FUNCTION fn_interview_session_summary_set(p_session uuid, p_summary text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_session_summary_set(p_session uuid, p_summary text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_session_summary_set(p_session uuid, p_summary text) TO authenticated;


--
-- Name: FUNCTION fn_interview_set_standard(p_question uuid, p_answer uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_set_standard(p_question uuid, p_answer uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_set_standard(p_question uuid, p_answer uuid) TO authenticated;


--
-- Name: FUNCTION fn_interview_tag_add(p_object_type text, p_object_id uuid, p_tag text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_tag_add(p_object_type text, p_object_id uuid, p_tag text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_tag_add(p_object_type text, p_object_id uuid, p_tag text) TO authenticated;


--
-- Name: FUNCTION fn_interview_tag_detach(p_object_type text, p_object_id uuid, p_tag text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_tag_detach(p_object_type text, p_object_id uuid, p_tag text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_tag_detach(p_object_type text, p_object_id uuid, p_tag text) TO authenticated;


--
-- Name: FUNCTION fn_interview_upsert_answer(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_upsert_answer(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_upsert_answer(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_interview_upsert_question(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_upsert_question(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_upsert_question(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_interview_upsert_session(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_interview_upsert_session(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_interview_upsert_session(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_link_create(p_from uuid, p_target_text text, p_type text, p_note text, p_extra jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_link_create(p_from uuid, p_target_text text, p_type text, p_note text, p_extra jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_link_create(p_from uuid, p_target_text text, p_type text, p_note text, p_extra jsonb) TO authenticated;


--
-- Name: FUNCTION fn_link_delete(p_from uuid, p_target_text text, p_type text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_link_delete(p_from uuid, p_target_text text, p_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_link_delete(p_from uuid, p_target_text text, p_type text) TO authenticated;


--
-- Name: FUNCTION fn_mask_payload(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_mask_payload(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_mask_payload(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_masked_count(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_masked_count(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_masked_count(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_material_add(p_title text, p_body text, p_is_sensitive boolean, p_type text, p_tags text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_add(p_title text, p_body text, p_is_sensitive boolean, p_type text, p_tags text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_add(p_title text, p_body text, p_is_sensitive boolean, p_type text, p_tags text[]) TO authenticated;


--
-- Name: FUNCTION fn_material_delete(p_material uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_delete(p_material uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_delete(p_material uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_material_link(p_material uuid, p_node uuid, p_relation text, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_link(p_material uuid, p_node uuid, p_relation text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_link(p_material uuid, p_node uuid, p_relation text, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_material_links_sync(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_links_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_links_sync() TO authenticated;


--
-- Name: FUNCTION fn_material_recount(p_material uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_recount(p_material uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_recount(p_material uuid) TO authenticated;


--
-- Name: FUNCTION fn_material_reveal(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_reveal(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_reveal(p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_material_split(p_material uuid, p_node_ids uuid[], p_force boolean, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_split(p_material uuid, p_node_ids uuid[], p_force boolean, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_split(p_material uuid, p_node_ids uuid[], p_force boolean, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_material_tags_set(p_material uuid, p_tags text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_tags_set(p_material uuid, p_tags text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_tags_set(p_material uuid, p_tags text[]) TO authenticated;


--
-- Name: FUNCTION fn_material_unlink(p_material uuid, p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_unlink(p_material uuid, p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_unlink(p_material uuid, p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_material_update(p_id uuid, p_title text, p_body text, p_expect_rev timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_material_update(p_id uuid, p_title text, p_body text, p_expect_rev timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_material_update(p_id uuid, p_title text, p_body text, p_expect_rev timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION fn_materials_type_fill(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_materials_type_fill() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_materials_type_fill() TO authenticated;


--
-- Name: FUNCTION fn_module_archive(p_module uuid, p_flag boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_archive(p_module uuid, p_flag boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_archive(p_module uuid, p_flag boolean) TO authenticated;


--
-- Name: FUNCTION fn_module_create(p_name text, p_intro text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_create(p_name text, p_intro text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_create(p_name text, p_intro text) TO authenticated;


--
-- Name: FUNCTION fn_module_delete(p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_delete(p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_delete(p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_module_impact(p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_impact(p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_impact(p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_module_reorder(p_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_reorder(p_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_reorder(p_ids uuid[]) TO authenticated;


--
-- Name: FUNCTION fn_module_update(p_module uuid, p_patch jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_module_update(p_module uuid, p_patch jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_module_update(p_module uuid, p_patch jsonb) TO authenticated;


--
-- Name: FUNCTION fn_node_attachments_detach(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_attachments_detach() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_attachments_detach() TO authenticated;


--
-- Name: FUNCTION fn_node_bookmark_set(p_node uuid, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_bookmark_set(p_node uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_bookmark_set(p_node uuid, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_node_copy(p_node uuid, p_target_parent uuid, p_mode text, p_renames jsonb, p_dry_run boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_copy(p_node uuid, p_target_parent uuid, p_mode text, p_renames jsonb, p_dry_run boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_copy(p_node uuid, p_target_parent uuid, p_mode text, p_renames jsonb, p_dry_run boolean) TO authenticated;


--
-- Name: FUNCTION fn_node_create(p_module uuid, p_parent uuid, p_number text, p_title text, p_path text, p_status text, p_mastery text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_create(p_module uuid, p_parent uuid, p_number text, p_title text, p_path text, p_status text, p_mastery text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_create(p_module uuid, p_parent uuid, p_number text, p_title text, p_path text, p_status text, p_mastery text) TO authenticated;


--
-- Name: FUNCTION fn_node_delete_preview(p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_delete_preview(p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_delete_preview(p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_node_merge(p_source uuid, p_target uuid, p_keep_blocks uuid[], p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_merge(p_source uuid, p_target uuid, p_keep_blocks uuid[], p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_merge(p_source uuid, p_target uuid, p_keep_blocks uuid[], p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_node_move(p_node uuid, p_new_parent uuid, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_move(p_node uuid, p_new_parent uuid, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_move(p_node uuid, p_new_parent uuid, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_node_open(p_node uuid, p_detail jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_open(p_node uuid, p_detail jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_open(p_node uuid, p_detail jsonb) TO authenticated;


--
-- Name: FUNCTION fn_node_purge(p_node uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_purge(p_node uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_purge(p_node uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_node_restore(p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_restore(p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_restore(p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_node_role_set(p_node uuid, p_role text, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_role_set(p_node uuid, p_role text, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_role_set(p_node uuid, p_role text, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_node_set_status(p_node uuid, p_status text, p_detail jsonb, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_set_status(p_node uuid, p_status text, p_detail jsonb, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_set_status(p_node uuid, p_status text, p_detail jsonb, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_node_subtree_ids(p_node uuid, p_include_deleted boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_subtree_ids(p_node uuid, p_include_deleted boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_subtree_ids(p_node uuid, p_include_deleted boolean) TO authenticated;


--
-- Name: FUNCTION fn_node_trash(p_node uuid, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_trash(p_node uuid, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_trash(p_node uuid, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_node_update(p_node uuid, p_patch jsonb, p_expect_rev integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_node_update(p_node uuid, p_patch jsonb, p_expect_rev integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_node_update(p_node uuid, p_patch jsonb, p_expect_rev integer) TO authenticated;


--
-- Name: FUNCTION fn_nodes_rebuild_path(p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nodes_rebuild_path(p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_nodes_rebuild_path(p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_pending_convert(p_id uuid, p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_convert(p_id uuid, p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_convert(p_id uuid, p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_pending_create_node(p_id uuid, p_module uuid, p_title text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_create_node(p_id uuid, p_module uuid, p_title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_create_node(p_id uuid, p_module uuid, p_title text) TO authenticated;


--
-- Name: FUNCTION fn_pending_delete(p_id uuid, p_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_delete(p_id uuid, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_delete(p_id uuid, p_reason text) TO authenticated;


--
-- Name: FUNCTION fn_pending_deleted_list(p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_deleted_list(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_deleted_list(p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_pending_handled_list(p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_handled_list(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_handled_list(p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_pending_list(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_list() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_list() TO authenticated;


--
-- Name: FUNCTION fn_pending_remaining(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_remaining() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_remaining() TO authenticated;


--
-- Name: FUNCTION fn_pending_reopen(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_reopen(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_reopen(p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_pending_reopen_bak40(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_reopen_bak40(p_id uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_pending_resolve(p_item uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_resolve(p_item uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_resolve(p_item uuid) TO authenticated;


--
-- Name: FUNCTION fn_pending_resolve_node(p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_resolve_node(p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_resolve_node(p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_pending_restore(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pending_restore(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pending_restore(p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_archive(p_project uuid, p_archived boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_archive(p_project uuid, p_archived boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_archive(p_project uuid, p_archived boolean) TO authenticated;


--
-- Name: FUNCTION fn_project_blind_create(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_blind_create(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_blind_create(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_project_blind_list(p_status text, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_blind_list(p_status text, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_blind_list(p_status text, p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_project_blind_resolve(p_item uuid, p_action text, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_blind_resolve(p_item uuid, p_action text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_blind_resolve(p_item uuid, p_action text, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_project_delete(p_project uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_delete(p_project uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_delete(p_project uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_deliverable_delete(p_deliverable uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_deliverable_delete(p_deliverable uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_deliverable_delete(p_deliverable uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_deliverable_link(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_deliverable_link(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_deliverable_link(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_project_deliverable_unlink(p_ref uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_deliverable_unlink(p_ref uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_deliverable_unlink(p_ref uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_deliverable_upsert(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_deliverable_upsert(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_deliverable_upsert(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_project_field_delete(p_field uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_field_delete(p_field uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_field_delete(p_field uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_field_upsert(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_field_upsert(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_field_upsert(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_project_link_node(p_project uuid, p_node uuid, p_type text, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_link_node(p_project uuid, p_node uuid, p_type text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_link_node(p_project uuid, p_node uuid, p_type text, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_project_link_remove(p_relation uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_link_remove(p_relation uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_link_remove(p_relation uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_link_remove_nodeonly(p_relation uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_link_remove_nodeonly(p_relation uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_link_remove_nodeonly(p_relation uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_purge(p_project uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_purge(p_project uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_purge(p_project uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_project_restore(p_project uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_restore(p_project uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_restore(p_project uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_result_delete(p_result uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_result_delete(p_result uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_result_delete(p_result uuid) TO authenticated;


--
-- Name: FUNCTION fn_project_result_upsert(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_result_upsert(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_result_upsert(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_project_search(p_query text, p_limit integer, p_offset integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_search(p_query text, p_limit integer, p_offset integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_search(p_query text, p_limit integer, p_offset integer) TO authenticated;


--
-- Name: FUNCTION fn_project_stats(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_stats() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_stats() TO authenticated;


--
-- Name: FUNCTION fn_project_upsert(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_project_upsert(p jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_project_upsert(p jsonb) TO authenticated;


--
-- Name: FUNCTION fn_relation_boundary_ids(p_module uuid, p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_boundary_ids(p_module uuid, p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_boundary_ids(p_module uuid, p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_relation_create(p_from uuid, p_to uuid, p_type text, p_note text, p_extra jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_create(p_from uuid, p_to uuid, p_type text, p_note text, p_extra jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_create(p_from uuid, p_to uuid, p_type text, p_note text, p_extra jsonb) TO authenticated;


--
-- Name: FUNCTION fn_relation_create_to_project(p_question uuid, p_project uuid, p_type text, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_create_to_project(p_question uuid, p_project uuid, p_type text, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_create_to_project(p_question uuid, p_project uuid, p_type text, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_relation_delete(p_relation uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_delete(p_relation uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_delete(p_relation uuid) TO authenticated;


--
-- Name: FUNCTION fn_relation_extra_keys(p_type text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_extra_keys(p_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_extra_keys(p_type text) TO authenticated;


--
-- Name: FUNCTION fn_relation_extra_keys_bak(p_type text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_extra_keys_bak(p_type text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_extra_keys_bak(p_type text) TO authenticated;


--
-- Name: FUNCTION fn_relation_extra_set(p_relation uuid, p_extra jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_extra_set(p_relation uuid, p_extra jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_extra_set(p_relation uuid, p_extra jsonb) TO authenticated;


--
-- Name: FUNCTION fn_relation_invalidate(p_module uuid, p_node uuid, p_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_invalidate(p_module uuid, p_node uuid, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_invalidate(p_module uuid, p_node uuid, p_reason text) TO authenticated;


--
-- Name: FUNCTION fn_relation_repoint(p_relation uuid, p_to uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_repoint(p_relation uuid, p_to uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_repoint(p_relation uuid, p_to uuid) TO authenticated;


--
-- Name: FUNCTION fn_relation_revive(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_revive() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_revive() TO authenticated;


--
-- Name: FUNCTION fn_relation_revive_one(p_relation uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_revive_one(p_relation uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_revive_one(p_relation uuid) TO authenticated;


--
-- Name: FUNCTION fn_relation_update(p_relation uuid, p_note text, p_expect_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relation_update(p_relation uuid, p_note text, p_expect_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relation_update(p_relation uuid, p_note text, p_expect_note text) TO authenticated;


--
-- Name: FUNCTION fn_relations_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relations_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relations_event() TO authenticated;


--
-- Name: FUNCTION fn_relations_for(p_node uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relations_for(p_node uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relations_for(p_node uuid) TO authenticated;


--
-- Name: FUNCTION fn_relations_subject_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_relations_subject_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_relations_subject_guard() TO authenticated;


--
-- Name: FUNCTION fn_review_add(p_node uuid, p_result text, p_client_request_id text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_review_add(p_node uuid, p_result text, p_client_request_id text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_review_add(p_node uuid, p_result text, p_client_request_id text) TO authenticated;


--
-- Name: FUNCTION fn_review_due_list(p_today date, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_review_due_list(p_today date, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_review_due_list(p_today date, p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_search(p_q text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_search(p_q text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_search(p_q text) TO authenticated;


--
-- Name: FUNCTION fn_skeleton_apply(p_node uuid, p_skeleton text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_skeleton_apply(p_node uuid, p_skeleton text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_skeleton_apply(p_node uuid, p_skeleton text) TO authenticated;


--
-- Name: FUNCTION fn_snapshot_payload(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_snapshot_payload() FROM PUBLIC;


--
-- Name: FUNCTION fn_source_parse(p_content text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_source_parse(p_content text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_source_parse(p_content text) TO authenticated;


--
-- Name: FUNCTION fn_stats(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_stats() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_stats() TO authenticated;


--
-- Name: FUNCTION fn_stats_raw(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_stats_raw() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_stats_raw() TO authenticated;


--
-- Name: FUNCTION fn_tag_create(p_name text, p_definition text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_create(p_name text, p_definition text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_create(p_name text, p_definition text) TO authenticated;


--
-- Name: FUNCTION fn_tag_definition_set(p_tag uuid, p_definition text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_definition_set(p_tag uuid, p_definition text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_definition_set(p_tag uuid, p_definition text) TO authenticated;


--
-- Name: FUNCTION fn_tag_delete(p_tag uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_delete(p_tag uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_delete(p_tag uuid) TO authenticated;


--
-- Name: FUNCTION fn_tag_detach_all(p_tag uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_detach_all(p_tag uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_detach_all(p_tag uuid) TO authenticated;


--
-- Name: FUNCTION fn_tag_list(p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_list(p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_list(p_limit integer) TO authenticated;


--
-- Name: FUNCTION fn_tag_merge(p_from uuid, p_to uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_merge(p_from uuid, p_to uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_merge(p_from uuid, p_to uuid) TO authenticated;


--
-- Name: FUNCTION fn_tag_parent_set(p_tag uuid, p_parent uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_parent_set(p_tag uuid, p_parent uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_parent_set(p_tag uuid, p_parent uuid) TO authenticated;


--
-- Name: FUNCTION fn_tag_purge_unused(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_purge_unused() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_purge_unused() TO authenticated;


--
-- Name: FUNCTION fn_tag_rename(p_tag uuid, p_name text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_rename(p_tag uuid, p_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_rename(p_tag uuid, p_name text) TO authenticated;


--
-- Name: FUNCTION fn_tag_upsert(p_name text, p_definition text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tag_upsert(p_name text, p_definition text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tag_upsert(p_name text, p_definition text) TO authenticated;


--
-- Name: FUNCTION fn_tags_sync(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tags_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tags_sync() TO authenticated;


--
-- Name: FUNCTION fn_template_version(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_template_version() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_template_version() TO authenticated;


--
-- Name: FUNCTION fn_template_version_set(p_version text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_template_version_set(p_version text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_template_version_set(p_version text) TO authenticated;


--
-- Name: FUNCTION fn_test_age_pending_item(p_item uuid, p_created_at timestamp with time zone, p_reason text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_test_age_pending_item(p_item uuid, p_created_at timestamp with time zone, p_reason text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_test_age_pending_item(p_item uuid, p_created_at timestamp with time zone, p_reason text) TO authenticated;


--
-- Name: FUNCTION fn_type_add(p_kind text, p_value text, p_display text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_type_add(p_kind text, p_value text, p_display text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_type_add(p_kind text, p_value text, p_display text) TO authenticated;


--
-- Name: FUNCTION fn_type_delete(p_kind text, p_value text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_type_delete(p_kind text, p_value text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_type_delete(p_kind text, p_value text) TO authenticated;


--
-- Name: FUNCTION fn_type_keys(p_kind text, p_include_disabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_type_keys(p_kind text, p_include_disabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_type_keys(p_kind text, p_include_disabled boolean) TO authenticated;


--
-- Name: FUNCTION fn_type_rename(p_kind text, p_value text, p_display text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_type_rename(p_kind text, p_value text, p_display text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_type_rename(p_kind text, p_value text, p_display text) TO authenticated;


--
-- Name: FUNCTION fn_type_set_disabled(p_kind text, p_value text, p_disabled boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_type_set_disabled(p_kind text, p_value text, p_disabled boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_type_set_disabled(p_kind text, p_value text, p_disabled boolean) TO authenticated;


--
-- Name: FUNCTION fn_version_counts_fill(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_counts_fill() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_counts_fill() TO authenticated;


--
-- Name: FUNCTION fn_version_delete(p_version uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_delete(p_version uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_delete(p_version uuid) TO authenticated;


--
-- Name: FUNCTION fn_version_delete(p_version uuid, p_confirm text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_delete(p_version uuid, p_confirm text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_delete(p_version uuid, p_confirm text) TO authenticated;


--
-- Name: FUNCTION fn_version_list(p_limit integer, p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_list(p_limit integer, p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_list(p_limit integer, p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_version_list_bak35(p_limit integer, p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_list_bak35(p_limit integer, p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_list_bak35(p_limit integer, p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_version_note(p_version uuid, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_note(p_version uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_note(p_version uuid, p_note text) TO authenticated;


--
-- Name: FUNCTION fn_version_rank(p_version text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_rank(p_version text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_rank(p_version text) TO authenticated;


--
-- Name: FUNCTION fn_version_retention_get(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_retention_get() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_retention_get() TO authenticated;


--
-- Name: FUNCTION fn_version_retention_set(p_keep integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_retention_set(p_keep integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_retention_set(p_keep integer) TO authenticated;


--
-- Name: FUNCTION fn_version_rollback(p_version_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_rollback(p_version_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_rollback(p_version_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_version_scope(p_version uuid, p_module uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_scope(p_version uuid, p_module uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_scope(p_version uuid, p_module uuid) TO authenticated;


--
-- Name: FUNCTION fn_version_view(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_version_view(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_version_view(p_id uuid) TO authenticated;


--
-- Name: FUNCTION fn_versions_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_versions_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_versions_guard() TO authenticated;


--
-- Name: FUNCTION fn_versions_purge(p_keep integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_versions_purge(p_keep integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_versions_purge(p_keep integer) TO authenticated;


--
-- Name: FUNCTION tg_blocks_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tg_blocks_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tg_blocks_event() TO authenticated;


--
-- Name: FUNCTION tg_nodes_event(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tg_nodes_event() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tg_nodes_event() TO authenticated;


--
-- Name: FUNCTION zf_rev_bump(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.zf_rev_bump() FROM PUBLIC;
GRANT ALL ON FUNCTION public.zf_rev_bump() TO authenticated;


--
-- Name: TABLE actions; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.actions TO service_role;


--
-- Name: TABLE attachments; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.attachments TO anon;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.attachments TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.attachments TO service_role;


--
-- Name: TABLE batches; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.batches TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.batches TO service_role;


--
-- Name: COLUMN batches.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.source_digest; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_digest) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.file_summary; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(file_summary) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.receipt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(receipt) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.created_node_ids; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_node_ids) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.created_module_ids; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_module_ids) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.created_relation_ids; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_relation_ids) ON TABLE public.batches TO authenticated;


--
-- Name: COLUMN batches.undone_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(undone_at) ON TABLE public.batches TO authenticated;


--
-- Name: TABLE blocks; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocks TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocks TO service_role;


--
-- Name: COLUMN blocks.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.node_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_id) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(type) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.content_hash; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_hash) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.source_batch; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_batch) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.sort_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(sort_index) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.blocks TO authenticated;


--
-- Name: COLUMN blocks.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.blocks TO authenticated;


--
-- Name: TABLE blocks_trash; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocks_trash TO anon;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocks_trash TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.blocks_trash TO service_role;


--
-- Name: TABLE config; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.config TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.config TO service_role;


--
-- Name: TABLE content_hash_ledger; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.content_hash_ledger TO service_role;


--
-- Name: TABLE deliverable_refs; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.deliverable_refs TO service_role;


--
-- Name: TABLE events; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.events TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.events TO service_role;


--
-- Name: TABLE interview_answers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_answers TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_answers TO service_role;


--
-- Name: TABLE interview_object_tags; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_object_tags TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_object_tags TO service_role;


--
-- Name: TABLE interview_questions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_questions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_questions TO service_role;


--
-- Name: TABLE interview_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_sessions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interview_sessions TO service_role;


--
-- Name: TABLE interviews; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interviews TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.interviews TO service_role;


--
-- Name: TABLE material_links; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.material_links TO service_role;


--
-- Name: TABLE materials; Type: ACL; Schema: public; Owner: -
--

GRANT INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.materials TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.materials TO service_role;


--
-- Name: COLUMN materials.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.materials TO authenticated;


--
-- Name: COLUMN materials.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.materials TO authenticated;


--
-- Name: COLUMN materials.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.materials TO authenticated;


--
-- Name: COLUMN materials.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.materials TO authenticated;


--
-- Name: COLUMN materials.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.materials TO authenticated;


--
-- Name: TABLE modules; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.modules TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.modules TO service_role;


--
-- Name: TABLE mount_links; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.mount_links TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.mount_links TO service_role;


--
-- Name: TABLE node_alias; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.node_alias TO anon;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.node_alias TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.node_alias TO service_role;


--
-- Name: TABLE nodes; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.nodes TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.nodes TO service_role;


--
-- Name: TABLE pending_items; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pending_items TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pending_items TO service_role;


--
-- Name: TABLE pending_links; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pending_links TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.pending_links TO service_role;


--
-- Name: TABLE project_blind_items; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_blind_items TO service_role;


--
-- Name: TABLE project_deliverables; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_deliverables TO service_role;


--
-- Name: TABLE project_fields; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_fields TO service_role;


--
-- Name: TABLE project_results; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_results TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.project_results TO service_role;


--
-- Name: TABLE projects; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.projects TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.projects TO service_role;


--
-- Name: TABLE relations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.relations TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.relations TO service_role;


--
-- Name: TABLE review_log; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.review_log TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.review_log TO service_role;


--
-- Name: TABLE snapshots; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.snapshots TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.snapshots TO service_role;


--
-- Name: TABLE tags; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.tags TO service_role;


--
-- Name: TABLE type_dict; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.type_dict TO service_role;


--
-- Name: TABLE v_actions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_actions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_actions TO service_role;


--
-- Name: TABLE v_block_ext; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_ext TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_ext TO service_role;


--
-- Name: TABLE v_block_sources; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_sources TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_sources TO service_role;


--
-- Name: COLUMN v_block_sources.block_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(block_id) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.node_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_id) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.node_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_title) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.node_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_number) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.block_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(block_title) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.source_type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_type) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.source_ref; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_ref) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.source_time; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_time) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.source_credibility; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_credibility) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.content; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.sort_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(sort_index) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: COLUMN v_block_sources.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.v_block_sources TO authenticated;


--
-- Name: TABLE v_block_trash; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_trash TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_block_trash TO service_role;


--
-- Name: COLUMN v_block_trash.trash_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(trash_id) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.block_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(block_id) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.node_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_id) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.node_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_title) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.node_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_number) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(type) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.content; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.content_masked; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_masked) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.sort_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(sort_index) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.trashed_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(trashed_at) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.expires_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(expires_at) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.reason; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(reason) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: COLUMN v_block_trash.merged_into; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(merged_into) ON TABLE public.v_block_trash TO authenticated;


--
-- Name: TABLE v_blocks; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_blocks TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_blocks TO service_role;


--
-- Name: COLUMN v_blocks.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.node_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(node_id) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(type) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.content; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.content_hash; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_hash) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_batch; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_batch) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.sort_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(sort_index) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.content_masked; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_masked) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.extra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(extra) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_type) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_ref; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_ref) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_time; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_time) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_credibility; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_credibility) ON TABLE public.v_blocks TO authenticated;


--
-- Name: COLUMN v_blocks.source_page; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_page) ON TABLE public.v_blocks TO authenticated;


--
-- Name: TABLE v_deliverable_refs; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_deliverable_refs TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_deliverable_refs TO service_role;


--
-- Name: TABLE v_events; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_events TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_events TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_events TO service_role;


--
-- Name: TABLE v_interview_answers; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_answers TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_answers TO service_role;


--
-- Name: TABLE v_interview_questions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_questions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_questions TO service_role;


--
-- Name: TABLE v_interview_relations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_relations TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_relations TO service_role;


--
-- Name: TABLE v_interview_session_ext; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_session_ext TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_session_ext TO service_role;


--
-- Name: TABLE v_interview_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_sessions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_interview_sessions TO service_role;


--
-- Name: TABLE v_links; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_links TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_links TO service_role;


--
-- Name: TABLE v_material_links; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_material_links TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_material_links TO service_role;


--
-- Name: TABLE v_material_stats; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_material_stats TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_material_stats TO service_role;


--
-- Name: TABLE v_materials_base; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_materials_base TO service_role;


--
-- Name: TABLE v_materials; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_materials TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_materials TO service_role;


--
-- Name: COLUMN v_materials.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.body; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(body) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.is_sensitive; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_sensitive) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.content_masked; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(content_masked) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.material_type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(material_type) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.tags; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(tags) ON TABLE public.v_materials TO authenticated;


--
-- Name: COLUMN v_materials.link_count; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(link_count) ON TABLE public.v_materials TO authenticated;


--
-- Name: TABLE v_module_stats; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_module_stats TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_module_stats TO service_role;


--
-- Name: TABLE v_node_aliases; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_aliases TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_aliases TO service_role;


--
-- Name: TABLE v_node_attachments; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_attachments TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_attachments TO service_role;


--
-- Name: TABLE v_node_ext; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_ext TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_ext TO service_role;


--
-- Name: TABLE v_node_materials; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_materials TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_materials TO service_role;


--
-- Name: TABLE v_node_sources; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_sources TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_node_sources TO service_role;


--
-- Name: TABLE v_nodes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_nodes TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_nodes TO service_role;


--
-- Name: COLUMN v_nodes.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.module_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(module_id) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.module_name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(module_name) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.parent_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(parent_id) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(number) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(title) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(status) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.mastery; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(mastery) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.tags; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(tags) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.bookmark_note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(bookmark_note) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.sort_index; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(sort_index) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.updated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(updated_at) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.deleted_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(deleted_at) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.path; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(path) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.position_note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(position_note) ON TABLE public.v_nodes TO authenticated;


--
-- Name: COLUMN v_nodes.source_page; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(source_page) ON TABLE public.v_nodes TO authenticated;


--
-- Name: TABLE v_pending_live; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_pending_live TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_pending_live TO service_role;


--
-- Name: TABLE v_project_blind_items; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_blind_items TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_blind_items TO service_role;


--
-- Name: TABLE v_project_deliverables; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_deliverables TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_deliverables TO service_role;


--
-- Name: TABLE v_project_fields; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_fields TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_project_fields TO service_role;


--
-- Name: TABLE v_projects; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_projects TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_projects TO service_role;


--
-- Name: TABLE v_relation_repairs; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_relation_repairs TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_relation_repairs TO service_role;


--
-- Name: COLUMN v_relation_repairs.relation_id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(relation_id) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(type) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(note) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.invalidated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(invalidated_at) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.invalidated_reason; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(invalidated_reason) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_node; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_node) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_title) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_number) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_module; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_module) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_module_name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_module_name) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.from_deleted_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_deleted_at) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_node; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_node) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_title) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_number) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_module; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_module) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_module_name; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_module_name) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.to_deleted_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_deleted_at) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.both_active; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(both_active) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.repair_status; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(repair_status) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: COLUMN v_relation_repairs.expires_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(expires_at) ON TABLE public.v_relation_repairs TO authenticated;


--
-- Name: TABLE v_relations; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_relations TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_relations TO service_role;


--
-- Name: COLUMN v_relations.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.from_node; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_node) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.to_node; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_node) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.type; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(type) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.note; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(note) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.from_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_title) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.from_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(from_number) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.to_title; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_title) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.to_number; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(to_number) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.invalidated_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(invalidated_at) ON TABLE public.v_relations TO authenticated;


--
-- Name: COLUMN v_relations.invalidated_reason; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(invalidated_reason) ON TABLE public.v_relations TO authenticated;


--
-- Name: TABLE v_review_log; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_review_log TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_review_log TO service_role;


--
-- Name: TABLE v_tag_usage; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_tag_usage TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.v_tag_usage TO service_role;


--
-- Name: TABLE version_tombstones; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.version_tombstones TO service_role;


--
-- Name: TABLE versions; Type: ACL; Schema: public; Owner: -
--

GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.versions TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.versions TO service_role;


--
-- Name: COLUMN versions.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.versions TO authenticated;


--
-- Name: COLUMN versions.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.versions TO authenticated;


--
-- Name: COLUMN versions.kind; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(kind) ON TABLE public.versions TO authenticated;


--
-- Name: COLUMN versions.label; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(label) ON TABLE public.versions TO authenticated;


--
-- Name: COLUMN versions.is_milestone; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(is_milestone) ON TABLE public.versions TO authenticated;


--
-- Name: COLUMN versions.bytes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(bytes) ON TABLE public.versions TO authenticated;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--

\unrestrict ptdLwXgct9n83jZlicrzKc7uaSHpQmaZVBJyRwubGyMKsd5QO6kdbswtNAiVHhT


-- ============ 种子数据：config 台账（导出时点值） ============
INSERT INTO public.config (key, value) VALUES ('event_retention', '200');
INSERT INTO public.config (key, value) VALUES ('template_version', '"v1"');
INSERT INTO public.config (key, value) VALUES ('sql41_report', '{"view": "v_interview_session_ext", "batch": "134", "patch": 41, "column": "interview_sessions.review_summary", "feature": "M7-F01 整场复盘总结", "function": "fn_interview_session_summary_set(uuid,text)", "applied_at": "2026-12-14 01:25:07.285641+00", "limit_chars": 4000, "rls_changed": false}');
INSERT INTO public.config (key, value) VALUES ('sql41_applied_at', '"2026-12-14 01:25:07.285641+00"');
INSERT INTO public.config (key, value) VALUES ('sql42_report', '{"bug": "BUG-225 面试时间 +8h 时区偏移（存量校正）", "batch": "137", "patch": 42, "table": "interview_sessions", "column": "happened_at", "boundary": "created_at < 2026-12-13T11:39:16Z (前端修复 c6a3c54 的 Pages 部署成功时刻)", "timezone": "Asia/Shanghai (+08:00, 无夏令时)", "operation": "happened_at := happened_at - interval ''8 hours''", "applied_at": "2026-12-14 01:25:08.848873+00", "rls_changed": false, "rows_shifted": 24, "updated_at_changed": false}');
INSERT INTO public.config (key, value) VALUES ('sql16_report', '{"rpc": ["fn_review_add(uuid,text,text)", "fn_review_due_list(date,int)"], "views": ["v_nodes(+6 cols)", "v_review_log"], "checks": 33, "applied_at": "2026-12-11T05:53:56.570231+00:00", "stage_ladder": "1→1d,2→3d,3→7d,4→15d,5→30d", "checks_failed": 0}');
INSERT INTO public.config (key, value) VALUES ('sql42_applied_at', '"2026-12-14 01:25:08.848873+00"');
INSERT INTO public.config (key, value) VALUES ('sql42_backup', '[{"id": "cc8df57e-c701-42ae-9a1f-f32f73710554", "after": "2026-12-11 07:18:00+00", "before": "2026-12-11 15:18:00+00", "company": "字节跳动", "created_at": "2026-12-11 07:19:13.366155+00", "soft_deleted": false}, {"id": "0e8b4478-30e2-4971-86c3-848f3191f882", "after": "2026-12-11 07:42:00+00", "before": "2026-12-11 15:42:00+00", "company": "【测试-QA】公司1211", "created_at": "2026-12-11 07:43:10.249144+00", "soft_deleted": false}, {"id": "d212ac1b-d1bd-497c-b1ff-93bb425d504a", "after": "2026-11-30 16:00:00+00", "before": "2026-12-01 00:00:00+00", "company": "【B79-QA】甲司", "created_at": "2026-12-12 17:47:04.980586+00", "soft_deleted": true}, {"id": "e2d3adab-7c0b-4a36-9ac8-25741a5cf1bd", "after": "2026-12-01 16:00:00+00", "before": "2026-12-02 00:00:00+00", "company": "【B79-QA】乙司", "created_at": "2026-12-12 17:47:05.894329+00", "soft_deleted": true}, {"id": "a15c45d2-481b-4b02-a97f-53b6fd4856bc", "after": "2026-12-02 16:00:00+00", "before": "2026-12-03 00:00:00+00", "company": "【B79-QA】丙司", "created_at": "2026-12-12 17:47:06.693297+00", "soft_deleted": true}, {"id": "10690b6a-28d9-49a7-9791-fa44d6ca0c43", "after": "2026-12-03 16:00:00+00", "before": "2026-12-04 00:00:00+00", "company": "【B79-QA】丁司", "created_at": "2026-12-12 17:47:07.546259+00", "soft_deleted": true}, {"id": "6ef233b7-ca26-4c86-bd5d-9be7ad2adbd0", "after": "2026-12-04 16:00:00+00", "before": "2026-12-05 00:00:00+00", "company": "【B79-QA】戊司", "created_at": "2026-12-12 17:47:08.112814+00", "soft_deleted": true}, {"id": "f4f12c39-d657-4943-8500-211f106069ce", "after": "2026-12-01 02:00:00+00", "before": "2026-12-01 10:00:00+00", "company": "B117cmp夹具场1", "created_at": "2026-12-13 02:01:06.261281+00", "soft_deleted": true}, {"id": "09b39bbc-a90f-4d45-8001-18fe852ccdb9", "after": "2026-12-02 02:00:00+00", "before": "2026-12-02 10:00:00+00", "company": "B117cmp夹具场2", "created_at": "2026-12-13 02:01:07.47231+00", "soft_deleted": true}, {"id": "11d05cf7-1c58-4227-ac8d-df75b5dd6e3a", "after": "2026-12-03 02:00:00+00", "before": "2026-12-03 10:00:00+00", "company": "B117cmp夹具场3", "created_at": "2026-12-13 02:01:08.356342+00", "soft_deleted": true}, {"id": "6bcdd858-c2f3-4e12-912e-6c566dde5c32", "after": "2026-12-04 02:00:00+00", "before": "2026-12-04 10:00:00+00", "company": "B117cmp夹具场4", "created_at": "2026-12-13 02:01:09.223239+00", "soft_deleted": true}, {"id": "e5f9465b-120a-44a9-81b0-c8272ac7d21a", "after": "2026-12-05 02:00:00+00", "before": "2026-12-05 10:00:00+00", "company": "B117cmp夹具场5", "created_at": "2026-12-13 02:01:10.342897+00", "soft_deleted": true}, {"id": "fec9c89e-c0a9-448f-9685-738b0ca55f7f", "after": "2026-12-01 02:00:00+00", "before": "2026-12-01 10:00:00+00", "company": "B117cmp复测场1", "created_at": "2026-12-13 02:36:29.083298+00", "soft_deleted": true}, {"id": "08d87ddc-f9af-4237-9ae6-f8258614c0e4", "after": "2026-12-02 02:00:00+00", "before": "2026-12-02 10:00:00+00", "company": "B117cmp复测场2", "created_at": "2026-12-13 02:36:30.120884+00", "soft_deleted": true}, {"id": "40f45509-6ba4-405e-901d-16520a3fc42c", "after": "2026-12-03 02:00:00+00", "before": "2026-12-03 10:00:00+00", "company": "B117cmp复测场3", "created_at": "2026-12-13 02:36:31.092676+00", "soft_deleted": true}, {"id": "e3f7ef61-139c-411a-9c8b-a986953a5a65", "after": "2026-12-04 02:00:00+00", "before": "2026-12-04 10:00:00+00", "company": "B117cmp复测场4", "created_at": "2026-12-13 02:36:32.096847+00", "soft_deleted": true}, {"id": "0f864c00-de36-40e2-8f99-09e9776645f6", "after": "2026-12-05 02:00:00+00", "before": "2026-12-05 10:00:00+00", "company": "B117cmp复测场5", "created_at": "2026-12-13 02:36:33.062985+00", "soft_deleted": true}, {"id": "a68e1a7b-34a8-425f-b94f-1f11d92fd23e", "after": "2026-12-13 06:58:00+00", "before": "2026-12-13 14:58:00+00", "company": "B124夹具公司", "created_at": "2026-12-13 06:59:08.259821+00", "soft_deleted": false}, {"id": "662365c9-2d0d-4834-943e-719f722e9843", "after": "2026-12-13 02:00:00+00", "before": "2026-12-13 10:00:00+00", "company": "M7探针夹具2", "created_at": "2026-12-13 08:16:32.472547+00", "soft_deleted": true}, {"id": "c3f339a9-7941-4c81-84a3-0ed237a4baff", "after": "2026-12-13 02:00:00+00", "before": "2026-12-13 10:00:00+00", "company": "__smoke_m7x_海信江门", "created_at": "2026-12-13 08:36:39.080891+00", "soft_deleted": true}, {"id": "e1cc2fff-0c4f-4064-9e5c-b8bd542a4d9d", "after": "2026-12-12 18:00:00+00", "before": "2026-12-13 02:00:00+00", "company": "B134自测场｜单场复盘总结", "created_at": "2026-12-13 08:43:07.16729+00", "soft_deleted": false}, {"id": "d39d3115-0237-4b4c-b7fb-e6dda8566769", "after": "2026-12-13 09:25:00+00", "before": "2026-12-13 17:25:00+00", "company": "B135验证场A", "created_at": "2026-12-13 09:28:42.93244+00", "soft_deleted": false}, {"id": "c247fb35-b9ea-4b02-938f-e75b6a2087bb", "after": "2026-12-13 09:39:00+00", "before": "2026-12-13 17:39:00+00", "company": "B134线上验收场", "created_at": "2026-12-13 09:44:23.827938+00", "soft_deleted": false}, {"id": "945e745a-8ff4-41ea-aa6b-3b6327d63d6f", "after": "2026-12-13 08:40:00+00", "before": "2026-12-13 16:40:00+00", "company": "B135QA公司", "created_at": "2026-12-13 11:14:10.701937+00", "soft_deleted": true}]');
INSERT INTO public.config (key, value) VALUES ('sql47_report', '{"bug": "BUG-270（reczz28ljKBcgEXJ · 2026-12-15 用户拍板：材料删除功能必须做）", "rls": "全程 RLS 保持开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文改函数/授权）", "batch": "批次287（fn_material_delete 链接守卫 + 返回结构对齐）", "patch": "SQL #47", "grants": "EXECUTE 仅 authenticated；public/anon 零（§5 反向断言守护）；materials 基表授权面不动、RLS 保持开启；material_links 保持红线②零授权姿态（未开 RLS）", "findings": ["施工前实测（2026-12-15 测试账号会话直探产库 PostgREST）：fn_material_delete 二参已在产库（#39 体）；批286 QA 探测的 fn_material_del / fn_material_purge / fn_material_trash 均不存在（404 系测错函数名）", "现行 v1 缺口实锤：带 1 条链接的自建夹具被 v1 直接删除（返回 links:1, deleted:true）——「有引用不硬拦」，本补丁链接守卫关闭之", "BUG-270 触发案例（QA286-资料·源 f58e4682-…，无链接孤儿）已于施工前经现行 v1 删净（deleted:true），触发案例闭环", "前端调用点核查：mod-b112 已就绪（批278 二参契约），本补丁零前端改动"], "appliedAt": "2026-12-15T07:46:42.990536+00:00", "dependsOn": "SQL #39（4.22→4.23，user_id 列与 v1 函数体）——本补丁版本闸要求 4.28（即 SQL #46 已执行）", "functions": {"replaced": ["fn_material_delete(p_material uuid, p_confirm text) v2——增量：①链接守卫（material_links 外键精确计数 > 0 → P0001「请先解除全部关联」防误删）②owner 校验（auth.uid() 为空拒；user_id 印章非空且≠调用者拒；NULL 印章按单账号部署等价放行——严格相等会使全部存量资料不可删，故沿用 #39 口径）③返回补 material_id（保留 id 兼容）；不变：p_confirm 逐字确认 / 幂等 already:true / events 审计 action=delete / 只删库行不碰 storage（红线4） / blockRefs 尽力匹配如实返回"]}, "schemaVersion": "4.28 → 4.29"}');
INSERT INTO public.config (key, value) VALUES ('sql31_report', '{"rls": "project_blind_items 全程 RLS 开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文建表/授权）", "batch": "批次九十六（M6-F09 项目盲区条目持久化 + 全库待确认清单 · 数据层）", "patch": "SQL #31", "grants": "三 RPC EXECUTE 与视图 SELECT 仅 authenticated；public/anon 零（§9 反向断言守护）；RLS 全程保持开启", "findings": ["前端 mod-m6x.js（批次91）待确认清单为 localStorage（zf_m6_blind_items）：跨设备即丢，页面已标注「跨设备同步需 SQL #31」；契约名 fn_project_blind_* + v_project_blind_items（DEV_HANDBOOK 登记）产库 PGRST202 不存在", "mod-m6x.js 尚无 RPC 探测/自动切换代码：本补丁落地后数据层即刻可用，前端切库端持久化需一个小接线批次（按本契约对接，零 SQL 变更）"], "revision": "v1", "appliedAt": "2026-12-14T01:25:10.556614+00:00", "dependsOn": "SQL #28（4.11→4.12）、#29（4.12→4.13）、#30（4.13→4.14）——本补丁版本闸要求先执行", "functions": {"new": ["fn_project_blind_create(jsonb)——白名单三键、title trim 必填 ≤200、note ≤2000、project_id 可空但给了必须存在且未软删、project_name 服务端实查快照", "fn_project_blind_list(text,integer)——全库清单查询：状态三值过滤（null=全部）、limit 钳制 1..1000 缺省 200、created_at 倒序、返回 {items,status,limit}", "fn_project_blind_resolve(uuid,text,text)——assign/dismiss 二值；已是目标状态 changed:false 幂等；否则改状态+resolved_at，附言非空才覆盖 note"]}, "schemaVersion": "4.14 → 4.15", "structuralChanges": ["新建 project_blind_items 表（条目名/说明/来源项目 on delete set null + 项目名快照/status 三值 CHECK（pending 待确认/assigned 已归属/dismissed 已驳回）/created_at/resolved_at；RLS 开启 + owner_all；基表 authenticated 零直接授权）", "新建 v_project_blind_items 视图（条目全列 + project_name_current 活名），SELECT 仅 authenticated"]}');
INSERT INTO public.config (key, value) VALUES ('last_version_at', '"2026-12-18T05:55:56.244523+00:00"');
INSERT INTO public.config (key, value) VALUES ('last_backup_at', '"2026-12-15T03:34:49.543358+00:00"');
INSERT INTO public.config (key, value) VALUES ('last_backup_bytes', '569660');
INSERT INTO public.config (key, value) VALUES ('sql10_report', '{"name": "SQL #10 · 来源结构化 + 区块回收站 + 事件补全 + 模板版本 + 排序契约", "after": {"nodes": 76, "blocks": 61, "events": 682, "relations": 4, "custom_blocks": 12, "source_blocks": 0}, "patch": "batch10_sql10_v37", "ranAt": "2026-12-10T07:06:30.424512+00:00", "views": {"new_views": ["v_block_sources", "v_block_trash", "v_relation_repairs"], "blocks_appended": ["content_hash_prev", "content_hash_invalidated_at"], "batches_appended": ["old_content_hash"], "v_blocks_columns": "id,node_id,type,title,content,content_hash,is_sensitive,source_batch,sort_index,updated_at,content_masked,extra,source_type,source_ref,source_time,source_credibility", "v_nodes_appended": ["position_note", "source_page"], "v_blocks_appended": ["extra", "source_type", "source_ref", "source_time", "source_credibility"], "v_events_appended": ["old_status"], "v_materials_appended": ["link_count"], "v_relations_appended": ["invalidated_at", "invalidated_reason"]}, "before": {"nodes": 76, "blocks": 61, "events": 635, "relations": 4, "custom_blocks": 12, "source_blocks": 0}, "checks": [{"ok": true, "seq": 1, "name": "8.1 列与视图追加", "detail": "blocks/nodes 列 + 4 个视图列尾追加"}, {"ok": true, "seq": 2, "name": "8.2 来源解析两写法", "detail": "新/旧写法 + 缺失字段如实为空"}, {"ok": true, "seq": 3, "name": "8.3 来源触发器", "detail": "写入即解析，可信度缺省=待核实"}, {"ok": true, "seq": 4, "name": "8.4 来源可查询", "detail": "v_blocks + v_block_sources 均按 source_type 命中原块"}, {"ok": true, "seq": 5, "name": "8.5 位置说明单向同步", "detail": "blocks→nodes.position_note→v_nodes，删块即回退"}, {"ok": true, "seq": 6, "name": "8.6 回收站往返", "detail": "delete→v_block_trash→restore，extra/来源字段完整"}, {"ok": true, "seq": 7, "name": "8.7 节点事件", "detail": "线上已有触发器，函数级写入已跳过"}, {"ok": true, "seq": 8, "name": "8.8 关联事件触发器", "detail": "after insert/delete on relations"}, {"ok": true, "seq": 9, "name": "8.9 模板版本", "detail": "config.template_version 可读、导入核对 pass/warn 判定正确"}, {"ok": true, "seq": 10, "name": "8.10 区块排序契约", "detail": "相邻交换 + 首末位 atBoundary + 非法方向 raise"}, {"ok": true, "seq": 11, "name": "8.11 数据面守恒", "detail": "节点 76 不变；区块 现存 61 = 前 61 - 合并入回收站 0"}, {"ok": true, "seq": 12, "name": "8.12 schemaVersion", "detail": "3.7"}, {"ok": true, "seq": 13, "name": "8.13 授权面", "detail": "anon 全无；authenticated 列级 select + 函数 execute"}, {"ok": true, "seq": 14, "name": "8.14 模块删除预演=实删", "detail": "crossRels=2 = invalidatedRelations=2；关联总数 7 不变；待修复清单 2 条"}, {"ok": true, "seq": 15, "name": "8.15 节点删除预演=实删", "detail": "preview=2 = trash=2，还原复活 2 条，待修复清单清零"}, {"ok": true, "seq": 16, "name": "8.17 手动改后重复导入跳过", "detail": "oldContentHash=h1 失效；重复片段 duplicates=1 / written=0；正文未被覆盖"}, {"ok": true, "seq": 17, "name": "8.17b 新片段追加与幂等", "detail": "written=1 且账本落行；同片段再导 duplicates=1 / written=0"}, {"ok": true, "seq": 18, "name": "8.18 指纹可恢复且拒绝伪造", "detail": "h1 从账本恢复正文与指纹；未入账指纹 raise"}, {"ok": true, "seq": 19, "name": "8.19 待确认计数单一口径", "detail": "base=9，list/stats/remaining 同值；软删 −1；还原回 9；处理后进回收站"}], "grants": {"views": "revoke public/anon；authenticated 列级 select（逐列枚举）", "functions": "revoke public/anon；authenticated execute（按 oidvectortypes 定签名）"}, "revision": "3.7.1", "this_run": {"merged_source_blocks": 0, "backfilled_source_fields": 0, "normalized_custom_to_source": 0}, "decisions": {"event_dedup": "fn_event_write_enabled 检测到非内置行触发器时跳过函数级写入，避免线上双写", "relation_types": "保持 derived/reference 两值（第三类经需求方确认不需要，本补丁不加）", "version_auto_tag": "NOT_IMPLEMENTED", "bug084_hash_policy": "A：content_hash 收敛为「最后一次导入写入的片段指纹」，只在导入路径写；手动保存（hash 为空）→ 旧指纹置为失效（content_hash=null / content_hash_prev=旧值 / content_hash_invalidated_at=now()），下次导入按正文重新对比（整段相同或正文已含该片段即跳过，不再覆盖手动正文）；真正改正文前先写 content_hash_ledger（旧指纹+旧正文），fn_block_hash_restore 只恢复账本内指纹（拒绝伪造）；append / fill / replace 三策略与 fn_block_save 同步；updated_blocks 保留 oldHash 并新增 skipped/oldContentHash/oldHashValid，receipt 加 duplicates/written，batches 加 old_content_hash", "bug084_undo_policy": "fn_batch_undo 跳过 skipped 条目（导入时没改正文，撤销也不能反向覆盖），恢复正文时同时恢复指纹与失效态；新建区块进回收站（reason=batch_undo）；全跳过批次撤销不产生正文副作用", "legacy_source_merge": "同一节点多条来源区块保留 sort_index 最小者，其余入 blocks_trash(reason=merged) 可找回，不硬删", "bug111_pending_policy": "A：唯一计数 fn_pending_remaining()（resolved_at is null 且 node_id 为空或节点未软删），fn_pending_list.total / fn_stats.pendingItems / 两个 resolve 的 remaining 全走它；区块型待确认处理改走 fn_block_delete（进回收站，不再硬删）", "bug082_relation_policy": "A：删除节点/模块时关联**打失效标记但保留**（relations.invalidated_at + invalidated_reason），不 delete、不级联；预演与实删共用 fn_relation_boundary_ids，crossRels == invalidatedRelations（根治此前「差 1」）；待修复走 v_relation_repairs，两端活跃即 ready_to_revive", "version_auto_tag_reason": "versions 表无 node_id/module_id；payload 由 fn_snapshot_payload 生成全库快照，只能靠手工 scope_module 标注。自动打标须先改表结构与快照口径，不在本补丁范围，维持手动（报告与配置字段已可读）。"}, "functions": ["fn_source_parse", "fn_blocks_source_sync", "fn_blocks_position_sync", "fn_event_add", "fn_event_write_enabled", "fn_block_delete", "fn_block_restore", "fn_block_trash_purge", "fn_block_rename", "fn_material_add", "fn_version_rank", "fn_template_version", "fn_template_version_set", "fn_import_version_check", "fn_block_move", "fn_block_save", "fn_node_update", "fn_relations_event", "fn_node_subtree_ids", "fn_relation_boundary_ids", "fn_relation_invalidate", "fn_relation_revive", "fn_module_impact", "fn_module_delete", "fn_node_delete_preview", "fn_node_trash", "fn_node_restore", "fn_block_hash_ledger_add", "fn_block_hash_history", "fn_block_hash_restore", "fn_block_import_is_duplicate", "fn_apply_import", "fn_batch_undo", "fn_pending_remaining", "fn_pending_list", "fn_pending_resolve", "fn_pending_resolve_node", "fn_stats"], "checks_total": 19, "checks_failed": 0, "schemaVersion": "3.7"}');
INSERT INTO public.config (key, value) VALUES ('sql17_report', '{"notes": ["本补丁只做后端数据面：前端 V1 项目列表 / V2 项目详情 / V3 量化结果 / V4 三向关联页由后续前端批次接；本批不产任何页面或可讲文案", "B1 双落点：任务书写的是 interview_object_tags.object_type 扩 project（标签面），需求文档 8.2 写的是 relations.to_type 加 project（关联面）；两者都做了，缺一条就有一半场景用不成", "relations 的 from_node / to_node 单向外键在 SQL #14 与本批各放开一次：来源与目标的存在性改由 fn_relations_subject_guard 按 subject_type / to_type 校验", "§11 的 normalization 计数来自 §1.2 的临时表，同会话有效；跨会话重跑时该表不存在，计数记 0（不伪造历史数字）", "存量自由文本归一使用 NOT VALID → VALIDATE 两步；存量脏数据无法校验时保持 NOT VALID，新写入仍受 CHECK 约束", "fn_project_purge 的 30 天闸门在自检里靠直接改 deleted_at 制造时间差，仅为验证闸门，未新增任何业务写入口", "fn_interview_export 一次给出场次+问题(含全版本答案)+标签+关联；两条 relations 数组分别是「场次级」与「题内级」，同名不同深度，前端按位置取用", "备份清单由 14 扩为 15；payload 里 projects 与 project_results 显式按主键排序，保证两次备份逐表 sha256 一致", "未做：fn_project_export（单项目导出 JSON）与项目↔项目关联；M6 需求文档未列为验收项，留待下一批"], "patch": "SQL #17", "module": "M6 项目库后端（M6-F01/F03/F06/F08/F11）+ M7 三处缺口（B1 问题→项目 / B2 标准答案版本 / B3 场次归档导出全量）", "rpcsNew": ["fn_project_upsert(jsonb)", "fn_project_delete(uuid)", "fn_project_restore(uuid)", "fn_project_archive(uuid,boolean)", "fn_project_purge(uuid,text)", "fn_project_result_upsert(jsonb)", "fn_project_result_delete(uuid)", "fn_project_link_node(uuid,uuid,text,text)", "fn_project_link_remove(uuid)", "fn_relation_create_to_project(uuid,uuid,text,text)", "fn_project_search(text,integer,integer)", "fn_project_stats()", "fn_interview_export(uuid)", "fn_interview_export_session(uuid)", "fn_interview_reorder_questions(uuid,uuid[])", "v_interview_answers（视图）"], "selfTest": {"mode": "事务内自检（夹具按 id 精确创建与清理，可安全重跑）", "items": 34, "groups": ["结构 4", "F01-F11 业务 13", "M7 三缺口 7", "备份与权限 9", "清理 1"]}, "viewsBuilt": ["v_projects", "v_interview_answers"], "authSurface": {"granted": ["authenticated:select on 2 表 + 5 视图", "authenticated:execute on 18 个入口"], "revoked": ["public", "anon"], "anonSmoke": "anon 实调 fn_project_stats() 得 insufficient_privilege（42501）", "rlsPolicies": ["owner_all_projects", "owner_all_project_results"], "directTableWrite": "none（authenticated 无 insert/update/delete，写入只经 RPC）"}, "f02Contract": "所有写路径只走 fn_ RPC（表对 authenticated 只读）+ 18 个入口函数存在性断言", "rpcsRebuilt": ["fn_relations_subject_guard()", "fn_relation_revive()", "fn_interview_tag_add(text,uuid,text)", "fn_interview_tag_detach(text,uuid,text)", "fn_interview_compare(text,integer,integer)", "fn_project_upsert 内含幂等与落地事件", "fn_backup_full(text)", "fn_backup_preview(jsonb)"], "tablesBuilt": ["project_results"], "backupTables": 15, "indexesAdded": ["projects_role_idx", "projects_landing_idx", "projects_name_idx", "projects_archived_idx", "projects_trash_idx", "projects_client_request_uq", "project_results_project_idx", "project_results_nature_idx"], "viewsRebuilt": ["v_interview_questions", "v_interview_sessions", "v_interview_relations"], "normalization": {"principle": "认不出的自由文本不丢，原文写回 note 并打【原角色边界·SQL17归一】/【原落地边界·SQL17归一】标记后列置空", "roleFixed": 0, "landingFixed": 0, "roleMovedToNote": 0, "landingMovedToNote": 0}, "schemaVersion": "4.3", "tablesAltered": ["projects", "relations", "interview_object_tags"], "idempotencyKey": "projects.client_request_id（部分唯一索引；重复提交返回同 id + duplicate=true）", "softDeleteDays": 30, "eventObjectType": ["project", "interview"], "projectRpcCount": 12, "constraintsAdded": ["projects_name_chk", "projects_role_scope_chk", "projects_landing_scope_chk", "projects_date_order_chk", "projects_client_request_uq（部分唯一索引）", "project_results_metric_chk", "project_results_nature_chk", "relations_to_type_chk", "relations_subject_type_chk（放开 project）", "interview_object_tags_type_chk（放开 project）"], "frontendIncluded": false, "backupAddedTables": ["project_results"], "eventActionsAdded": ["project_create", "project_update", "project_landing_change", "project_trash", "project_restore", "project_archive", "project_unarchive", "project_purge", "project_result_create", "project_result_update", "project_result_delete", "project_link_create", "project_link_remove", "interview_reorder_questions"], "interviewContractRef": "M7 13 RPC 同名同形：增删改查 / 状态流转 / 关联 / 统计；新入口一律 security definer + set search_path", "projectsColumnsAdded": ["background", "responsibility", "solution", "deliverables", "progress_note", "retrospect", "archived_at", "deleted_at", "created_at", "updated_at", "client_request_id"], "projectsColumnsAfter": 19, "baselineSchemaVersion": "4.2", "backupPreviewIntegrity": "project_results.project_id 需存在对应项目，否则 abnormal 计数并不允许整包写入"}');
INSERT INTO public.config (key, value) VALUES ('sql53_fn_node_copy_backup', '"CREATE OR REPLACE FUNCTION public.fn_node_copy(p_node uuid, p_target_parent uuid DEFAULT NULL::uuid, p_mode text DEFAULT ''full''::text, p_renames jsonb DEFAULT NULL::jsonb, p_dry_run boolean DEFAULT false)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\ndeclare\n  v_src public.nodes;\n  v_parent public.nodes;\n  v_mode text;\n  v_node_cnt int;\n  v_block_cnt int;\n  v_conflicts jsonb := ''[]''::jsonb;\n  v_root_new uuid;\n  v_sort int;\n  v_r record;\n  v_rn jsonb;\n  v_renamed boolean := false;\n  v_map jsonb := ''{}''::jsonb;\nbegin\n  if p_node is null then\n    raise exception ''p_node 必填'';\n  end if;\n  v_mode := coalesce(p_mode, ''full'');\n  if v_mode not in (''structure'', ''full'') then\n    raise exception ''p_mode 只接受 structure（仅结构）/ full（结构加内容），收到: %'', p_mode;\n  end if;\n  if p_renames is not null and jsonb_typeof(p_renames) <> ''object'' then\n    raise exception ''p_renames 必须是 JSON 对象（源节点id → {number,title}）'';\n  end if;\n\n  select n.* into v_src from public.nodes n where n.id = p_node;\n  if v_src.id is null then\n    raise exception ''源节点不存在: %'', p_node;\n  end if;\n  if v_src.deleted_at is not null then\n    raise exception ''源节点「%」已在回收站，请先还原再复制'', v_src.title;\n  end if;\n\n  if p_target_parent is not null then\n    select n.* into v_parent from public.nodes n where n.id = p_target_parent;\n    if v_parent.id is null then\n      raise exception ''目标父节点不存在: %'', p_target_parent;\n    end if;\n    if v_parent.deleted_at is not null then\n      raise exception ''目标父节点「%」已在回收站，不能作为复制目标'', v_parent.title;\n    end if;\n    if v_parent.module_id <> v_src.module_id then\n      raise exception ''暂不支持跨模块复制（「%」与「%」不在同一模块）'', v_src.title, v_parent.title;\n    end if;\n  end if;\n\n  -- 子树清单（活跃节点；id 映射 + 结构字段，透传列在插入时回原表按 id 取，不猜列类型）\n  create temporary table if not exists _zf30_copy_map(\n    old_id uuid primary key, new_id uuid not null, depth int not null,\n    parent_old uuid, number text, title text, sort_index int\n  ) on commit drop;\n  delete from _zf30_copy_map where true;\n\n  with recursive sub as (\n    select n.id, n.parent_id, n.number, n.title, n.sort_index, 0 as depth\n      from public.nodes n where n.id = p_node\n    union all\n    select c.id, c.parent_id, c.number, c.title, c.sort_index, s.depth + 1\n      from public.nodes c join sub s on c.parent_id = s.id\n     where c.deleted_at is null\n  )\n  insert into _zf30_copy_map\n    select s.id, gen_random_uuid(), s.depth, s.parent_id, s.number, s.title, s.sort_index\n      from sub s;\n\n  select count(*) into v_node_cnt from _zf30_copy_map;\n  select count(*) into v_block_cnt\n    from public.blocks b join _zf30_copy_map m on b.node_id = m.old_id;\n\n  -- 编号重号检测：根副本编号 vs 目标父下既有活跃兄弟（子树内部兄弟关系原样保持，不会新产生冲突）\n  if v_src.number is not null then\n    select coalesce(jsonb_agg(jsonb_build_object(\n             ''node'', p_node, ''number'', v_src.number, ''title'', v_src.title,\n             ''conflictWith'', c.id, ''conflictTitle'', c.title)), ''[]''::jsonb)\n      into v_conflicts\n      from public.nodes c\n     where c.module_id = v_src.module_id\n       and c.deleted_at is null\n       and c.id <> p_node\n       and c.parent_id is not distinct from p_target_parent\n       and c.number = v_src.number;\n  end if;\n\n  -- 重号且未给重命名：dry_run 报告冲突；实跑直接拦下（「编号重号时才要求重命名」）\n  if jsonb_array_length(v_conflicts) > 0 then\n    v_rn := case when p_renames is null then null else p_renames -> p_node::text end;\n    if v_rn is null or nullif(btrim(coalesce(v_rn ->> ''number'', '''')), '''') is null then\n      if p_dry_run then\n        return jsonb_build_object(''dryRun'', true, ''nodeCount'', v_node_cnt, ''blockCount'', v_block_cnt,\n          ''mode'', v_mode, ''conflicts'', v_conflicts);\n      end if;\n      raise exception ''编号「%」在目标位置与「%」重号，请为新副本提供新编号（p_renames）'',\n        v_src.number,\n        coalesce((v_conflicts -> 0 ->> ''conflictTitle''), ''既有节点'');\n    end if;\n  end if;\n\n  if p_dry_run then\n    return jsonb_build_object(''dryRun'', true, ''nodeCount'', v_node_cnt, ''blockCount'', v_block_cnt,\n      ''mode'', v_mode, ''conflicts'', ''[]''::jsonb);\n  end if;\n\n  -- 根副本落位到目标父末尾\n  select coalesce(max(c.sort_index), 0) + 1 into v_sort\n    from public.nodes c\n   where c.module_id = v_src.module_id\n     and c.deleted_at is null\n     and c.parent_id is not distinct from p_target_parent;\n\n  -- 逐层插入（父先于子）：副本一律新内部 ID；复习六列/位置说明/书签不复制（回落默认）；\n  -- tags/status/mastery/来源五列从原行透传（类型以原表为准）\n  for v_r in\n    select m.old_id, m.new_id, m.depth, m.parent_old, m.number, m.title, m.sort_index,\n           n.status, n.mastery, n.tags,\n           n.source_type, n.source_ref, n.source_time, n.source_credibility, n.source_page\n      from _zf30_copy_map m join public.nodes n on n.id = m.old_id\n     order by m.depth, m.sort_index\n  loop\n    v_rn := case when p_renames is null then null else p_renames -> v_r.old_id::text end;\n    insert into public.nodes (\n      id, module_id, parent_id, number, title, path,\n      status, mastery, sort_index, tags,\n      source_type, source_ref, source_time, source_credibility, source_page\n    ) values (\n      v_r.new_id, v_src.module_id,\n      case when v_r.depth = 0 then p_target_parent\n           else (select m2.new_id from _zf30_copy_map m2 where m2.old_id = v_r.parent_old) end,\n      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> ''number'', '''')), '''') is not null\n           then btrim(v_rn ->> ''number'') else v_r.number end,\n      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> ''title'', '''')), '''') is not null\n           then btrim(v_rn ->> ''title'') else v_r.title end,\n      null,\n      v_r.status, v_r.mastery,\n      case when v_r.depth = 0 then v_sort else v_r.sort_index end,\n      v_r.tags,\n      v_r.source_type, v_r.source_ref, v_r.source_time, v_r.source_credibility, v_r.source_page\n    );\n    if v_rn is not null then v_renamed := true; end if;\n    if v_r.depth = 0 then v_root_new := v_r.new_id; end if;\n    v_map := v_map || jsonb_build_object(v_r.old_id::text, v_r.new_id::text);\n  end loop;\n\n  -- full 模式：正文区块随结构复制（指纹/来源批次不带——副本未经导入校验，下次导入按正文重新比对）\n  if v_mode = ''full'' then\n    insert into public.blocks (\n      node_id, type, title, content, sort_index, is_sensitive,\n      extra, source_type, source_ref, source_time, source_credibility, source_page\n    )\n    select m.new_id, b.type, b.title, b.content, b.sort_index, b.is_sensitive,\n           b.extra, b.source_type, b.source_ref, b.source_time, b.source_credibility, b.source_page\n      from public.blocks b\n      join _zf30_copy_map m on b.node_id = m.old_id\n     order by m.depth, b.sort_index;\n  end if;\n\n  if public.fn_event_write_enabled(''nodes'') then\n    insert into public.events (object_type, object_id, action, detail)\n    values (''node'', v_root_new, ''node_copy'', jsonb_build_object(\n      ''nodeTitle'', coalesce(nullif(btrim(coalesce(\n        (case when p_renames is null then null else p_renames -> p_node::text end) ->> ''title'', '''')), ''''), v_src.title),\n      ''sourceNode'', p_node, ''sourceTitle'', v_src.title,\n      ''targetParent'', p_target_parent, ''mode'', v_mode,\n      ''nodeCount'', v_node_cnt, ''blockCount'', case when v_mode = ''full'' then v_block_cnt else 0 end,\n      ''source'', ''sql32''));\n  end if;\n\n  return jsonb_build_object(\n    ''copied'', true, ''rootId'', v_root_new,\n    ''nodeCount'', v_node_cnt,\n    ''blockCount'', case when v_mode = ''full'' then v_block_cnt else 0 end,\n    ''mode'', v_mode, ''renamed'', v_renamed, ''idMap'', v_map);\nend $function$\n"');
INSERT INTO public.config (key, value) VALUES ('schema_version', '"4.35"');
INSERT INTO public.config (key, value) VALUES ('sql11_report', '{"total": 30, "bug089": "fn_apply_import(p_plan, p_bookmark)：true 写最后落点节点 bookmark_note，false 零写入", "bug096": "attachments 表 + 4 RPC + 节点软删转待处理触发器", "bug097": "nodes 来源四列 + v_nodes 追加 + v_node_sources", "bug099": "node_alias 表 + 3 RPC + 冲突标记视图", "bug102": "relations.note_updated_at + fn_relation_update（期望旧说明比对，冲突不覆盖）", "bug103": "fn_relation_repoint + v_relation_repairs.repair_group", "bug104": "relations.extra 单一存储 + fn_relation_extra_keys 类型白名单 + fn_relation_extra_set", "bug112": "handled_as(resolve/convert/create_node) + handled_node_id/handled_at + fn_pending_reopen", "bug114": "fn_inbox_add(p_text, p_source_note) 真字段；旧 1 参版已 drop（避免 PostgREST 重载歧义）", "checks": [{"ok": true, "name": "fn_apply_import 只剩 2 参数版", "detail": "BUG-089"}, {"ok": true, "name": "fn_inbox_add 只剩 2 参数版", "detail": "旧 1 参版必须 drop，否则 PostgREST 重载歧义"}, {"ok": true, "name": "fn_relation_create 只剩 5 参数版", "detail": "BUG-104"}, {"ok": true, "name": "nodes 来源四列齐全", "detail": "BUG-097 节点侧"}, {"ok": true, "name": "pending_items 六列齐全", "detail": "BUG-120/121/114/112 的列基座"}, {"ok": true, "name": "schema_version = 3.8", "detail": "SQL #10 是 3.7"}, {"ok": true, "name": "书签开关关闭时一个字都不写", "detail": "BUG-089 真分支"}, {"ok": true, "name": "书签开关打开时写真实备忘", "detail": "Z11.2 zf11 节点乙"}, {"ok": true, "name": "关联可带扩展字段并落库", "detail": "BUG-104 单一存储 relations.extra"}, {"ok": true, "name": "删节点 → 附件转待处理（不随删）", "detail": "attachments.node_id 置空 + 一条 attachment 待确认"}, {"ok": true, "name": "删除不存在的条目要报错", "detail": "待确认条目不存在: 00000000-0000-4000-8000-000000000000"}, {"ok": true, "name": "删除后立即脱离活跃清单", "detail": "收件箱切片与待确认总数同源"}, {"ok": true, "name": "删除留痕可查", "detail": "fn_pending_deleted_list 可读 deleted_at/delete_reason"}, {"ok": true, "name": "删除走软删（不物理删）", "detail": "行还在，只打 deleted_at/delete_reason"}, {"ok": true, "name": "同名别名跨节点标冲突", "detail": "BUG-099 冲突标记"}, {"ok": true, "name": "四个新视图存在", "detail": "v_pending_live/attachments/sources/aliases"}, {"ok": true, "name": "失效关联可重指向并复活", "detail": "BUG-103"}, {"ok": true, "name": "并发冲突不覆盖（回 conflict）", "detail": "BUG-102 期望旧说明比对"}, {"ok": true, "name": "待修复清单按模块分组", "detail": "v_relation_repairs.repair_group"}, {"ok": true, "name": "总数 = 各来源之和", "detail": "total=11 inbox=4 block=5 status=2 attachment=0"}, {"ok": true, "name": "恢复后回到活跃清单", "detail": "restore 清 deleted_at/delete_reason"}, {"ok": true, "name": "扩展字段越界要拒绝", "detail": "关联类型「对比辨析」不允许这些扩展字段: bogus（可用: dimension / dims / verdict / verdict_at）"}, {"ok": true, "name": "撤回后回到活跃", "detail": "BUG-112 撤回"}, {"ok": true, "name": "收件箱条目写入 source_note", "detail": "BUG-114 后端落点"}, {"ok": true, "name": "标签改名同步节点引用", "detail": "BUG-098"}, {"ok": true, "name": "标记已确认 = 已处理中间态", "detail": "handled_as=resolve"}, {"ok": true, "name": "节点来源四字段可写且可读", "detail": "BUG-097 节点侧 + v_node_sources"}, {"ok": true, "name": "说明可改且记改动时间", "detail": "BUG-102 主路径"}, {"ok": true, "name": "重复删除幂等（alreadyDeleted）", "detail": "不报错、不改写原因"}, {"ok": true, "name": "附件重新归位并清掉待确认", "detail": "fn_attachment_link"}], "passed": 30, "version": "3.8", "bug098_100": "标签改名/合并/删除/列表/upsert（定义与使用数由 SQL #9 的 tags.definition + v_tag_usage 承载）", "bug120_121": "收件箱与待确认条目统一软删（deleted_at + delete_reason + 事件留痕），可 restore；切片与计数同源 v_pending_live"}');
INSERT INTO public.config (key, value) VALUES ('sql45_report', '{"bug": "BUG-258", "fix": "fn_apply_import update 分支注册 v_tmp_map（其余逐字沿用 SQL #11 v3.8）", "selfcheck": {"updated": 1, "relations": 1, "guardAlive": true, "fromNodeReal": true}, "applied_at": "2026-12-15T00:47:26.902716+00:00"}');
INSERT INTO public.config (key, value) VALUES ('sql53_report', '{"patch": "#53", "scope": "BUG-309：fn_node_copy 对 renames 显式改名编号补同父同模块查重（目标父下/同 module_id/同 number/非源自身/非回收站，口径与既有 conflicts 检测一致），命中即 raise「编号重号」（文案列出冲突编号）；正常路径零变化、跨位置同号放行（BUG-302 不回归）、BUG-028 既有拦截不动；注入点=函数体首个 BEGIN 后（<<zf53_rename_guard>> 独立声明段），dry_run 同样生效", "objects": ["fn_node_copy(uuid,uuid,text,jsonb,boolean) 注入 zf53_rename_guard"], "selfcheck": {"fixture_cleaned": true, "trashed_excluded": true, "normal_rename_unchanged": true, "conflicts_detection_kept": true, "bug028_existing_block_kept": true, "rename_dup_blocked_with_number": true, "cross_position_same_number_allowed": true}, "applied_at": "2026-12-18T20:55:11.706267+00:00", "backup_key": "sql53_fn_node_copy_backup", "version_to": "4.35", "version_from": "4.34", "def_bytes_after": 8626}');
INSERT INTO public.config (key, value) VALUES ('sql18_report', '{"notes": ["本补丁不改表结构、不加列，schema_version 保持 4.3（与 SQL #16 的非结构性补丁同口径）", "v_review_log 只在「缺视图」或「列集合与 14 列不一致」时重建，其余情况保留原定义，仅改 reloption 与授权", "fn_export 的「整块丢弃」旧行为已取消：placeholder=false 时敏感区块用正文原样输出，不再静默消失", "maskedBlocks / maskedMaterials 语义由「扫描到多少条敏感」改为「本轮隐藏多少条」，这是 UI 0 与服务端 1 对不上的直接修法", "敏感资料标题同样脱敏，与既有提示文案「标题与正文均不出现在包内」对齐", "前端改动不在本 SQL 内：由独立模块文件接（预览计数读 maskedBlocks、文案统一「已隐藏 N 条」、开关状态真实透传）"], "patch": "SQL #18", "selfTest": {"mode": "事务内自检（夹具按精确 UUID 创建与清理，可安全重跑）", "items": 25, "groups": {"导出": 17, "清理": 1, "视图": 7}}, "baselineShape": {"vrl_exists": "true", "vrl_colcount": "14", "schema_version": "4.3", "vrl_reloptions": "security_invoker=on", "fn_export_exists": "true", "vrl_acl_anon_select": "false", "vrl_acl_authenticated_select": "true", "fn_export_placeholder_default": "true", "nodes_acl_authenticated_select": "false"}, "exportMasking": {"function": "public.fn_export(jsonb)", "titleMask": "（敏感标题已屏蔽）", "returnKeys": ["filename", "content", "lineCount", "maskedBlocks", "maskedMaterials", "placeholder"], "blockBodyMask": "（敏感段落正文已由服务端屏蔽）", "materialBodyMask": "（敏感资料正文已由服务端屏蔽）", "backwardCompatible": "原 5 键名字与含义不变，新增 placeholder 回显", "permissionBoundary": "不变：函数 security definer 读的是调用者有权访问的私有库全量（单用户模型，RLS using(true)）；未放宽任何跨用户边界", "placeholderSemantics": "true=标题与正文都隐藏；false=标题与正文都原样导出（用户主动关闭「排除敏感内容」）", "maskedBlocksSemantics": "本次真正隐藏的条数；placeholder=false 时为 0"}, "reviewLogView": {"fix": "security_invoker=off（definer 语义，与 v_nodes/v_blocks/v_materials 一致）+ revoke public/anon + grant select authenticated", "view": "public.v_review_log", "columns": 14, "rootCause": "security_invoker=on：权限按调用者校验，而 authenticated 对基表 nodes 无 select（红线②不授权基表）→ 42501 permission denied for table nodes", "anonPrivilege": "none（实读 42501）", "definerSemantics": true, "baseTableGrantAdded": "none（未给 authenticated 授予 nodes 任何权限）", "authenticatedPrivilege": "select"}, "schemaVersion": "4.3", "overdueFixture": {"purpose": "给 QA 造一条 next_review_at = 昨天 的逾期数据，复验节点页「逾期」标签", "location": "本文件附录 A（默认整段注释，执行后可按 A-3 回滚）", "sideEffect": "none（附录 A 不在事务内，不参与本补丁记账）"}, "frontendContract": {"hintCopy": "已隐藏 N 条敏感内容", "toggleParam": "API.exportMarkdown({placeholder: <开关状态>}) → fn_export(p_opts.placeholder)", "previewCountSource": "fn_export(...)->>maskedBlocks（服务端口径，前端不再本地数 is_sensitive）"}, "schemaVersionChanged": false}');
INSERT INTO public.config (key, value) VALUES ('sql12_report', '{"total": 27, "bug125": "v_relation_repairs 等 8 视图改发表级 SELECT（修复 select=* 的 42501）；新增 fn_relation_revive_one(uuid) 单条恢复；fn_relation_repoint 六条边界实测通过", "bug126": "fn_source_parse v2：标签式 / 竖线式 / 自由「来源：」式；日期归一 YYYY-MM(DD)；《》→书籍、http(s)→网页，其余类型留 null；解析不出保持 null", "checks": [{"ok": true, "name": "E1 expires_at 恰为 invalidated_at + 30 天", "detail": "BUG-125 保留期"}, {"ok": true, "name": "E2 一端删除时 both_active=false / waiting_restore", "detail": "BUG-125 状态"}, {"ok": true, "name": "G1 authenticated 对 v_relation_repairs 有表级 SELECT", "detail": "BUG-125 授权"}, {"ok": true, "name": "G2 authenticated 对 repair_group 列有 SELECT", "detail": "BUG-125 追加列"}, {"ok": true, "name": "G3 清单内存在的视图全部有表级 SELECT", "detail": "实际 8/8"}, {"ok": true, "name": "G4 anon 对 v_relation_repairs 无 SELECT", "detail": "BUG-125 收紧"}, {"ok": true, "name": "G5 authenticated 可 select * from v_relation_repairs", "detail": "rows=0"}, {"ok": true, "name": "P1 authenticated 可执行单条恢复", "detail": "BUG-125 授权"}, {"ok": true, "name": "P2 anon 不可执行单条恢复", "detail": "BUG-125 收紧"}, {"ok": true, "name": "P3 authenticated 可执行重指向 / 来源解析", "detail": "BUG-125/126 授权"}, {"ok": true, "name": "P4 anon 不可执行重指向 / 来源解析", "detail": "BUG-125/126 收紧"}, {"ok": true, "name": "R1 两端未全活跃时恢复被拒（revived=false）", "detail": "{\"id\": \"ac7a71a4-585b-4279-af6d-303a06dfadbc\", \"reason\": \"not_both_active\", \"message\": \"两端节点都恢复后才能恢复关联\", \"revived\": false}"}, {"ok": true, "name": "R2 两端活跃后恢复成功且清失效", "detail": "{\"id\": \"ac7a71a4-585b-4279-af6d-303a06dfadbc\", \"type\": \"上游依赖\", \"toNode\": \"f1b2c3d4-0001-4000-8000-0000000000a2\", \"revived\": true, \"fromNode\": \"f1b2c3d4-0001-4000-8000-0000000000a1\"}"}, {"ok": true, "name": "R3 已活跃再恢复是幂等 false/active，不重复写事件", "detail": "{\"id\": \"ac7a71a4-585b-4279-af6d-303a06dfadbc\", \"reason\": \"active\", \"message\": \"该关联当前是活跃状态，无需恢复\", \"revived\": false}"}, {"ok": true, "name": "R4 非删除类失效不得单条恢复", "detail": "{\"id\": \"37f3b21a-e7ee-4d48-8186-9d95edc821ec\", \"reason\": \"manual\", \"message\": \"该关联不是删除类失效，不能直接恢复\", \"revived\": false}"}, {"ok": true, "name": "R5 活跃关联重指向被拒", "detail": "BUG-125 边界"}, {"ok": true, "name": "R6 重指向到回收站节点被拒", "detail": "BUG-125 目标活跃"}, {"ok": true, "name": "R7 失效关联可重指向并复活", "detail": "{\"id\": \"80d646ac-e7bf-4edf-9548-edb7c81ee282\", \"toNode\": \"f1b2c3d4-0001-4000-8000-0000000000a4\", \"toTitle\": \"zf12 丁\", \"conflict\": false, \"fromNode\": \"f1b2c3d4-0001-4000-8000-0000000000a1\", \"toNumber\": \"Z12.4\", \"repointed\": true, \"invalidatedAt\": null}"}, {"ok": true, "name": "R8 同源同目标同类型冲突不覆盖", "detail": "{\"id\": \"aa12feca-4080-4558-88b8-a5531e053d6e\", \"message\": \"已存在同源同目标同类型的关联，未覆盖\", \"conflict\": true, \"repointed\": false, \"conflictId\": \"bf16f270-0ee9-4ef4-a84e-7e0684c72ab4\"}"}, {"ok": true, "name": "S1 《书名》第N章 + YYYY-MM + 可信度", "detail": "{\"ref\": \"《数据治理实践》第3章\", \"cred\": \"中\", \"time\": \"2024-06\", \"type\": \"书籍\"}"}, {"ok": true, "name": "S2 纪要名 + 括号日期（类型不乱填）", "detail": "{\"ref\": \"产线例会纪要\", \"cred\": null, \"time\": \"2026-11-02\", \"type\": null}"}, {"ok": true, "name": "S3 URL + 2026-1-5 归一为 2026-01-05", "detail": "{\"ref\": \"https://example.com/doc\", \"cred\": null, \"time\": \"2026-01-05\", \"type\": \"网页\"}"}, {"ok": true, "name": "S4 中文年月归一为 2024-06", "detail": "{\"ref\": \"内部规范\", \"cred\": null, \"time\": \"2024-06\", \"type\": null}"}, {"ok": true, "name": "S5 旧标签式四字段仍原样", "detail": "{\"ref\": \"产线例会\", \"cred\": \"高\", \"time\": \"2026-11-02\", \"type\": \"访谈记录\"}"}, {"ok": true, "name": "S6 旧竖线式仍原样", "detail": "{\"ref\": \"产线例会\", \"cred\": \"高\", \"time\": \"2026-11-02\", \"type\": \"访谈记录\"}"}, {"ok": true, "name": "S7 缺可信度保持 null（不乱填）", "detail": "{\"ref\": \"内部规范\", \"cred\": null, \"time\": null, \"type\": \"文档\"}"}, {"ok": true, "name": "S8 无来源写法四字段全 null", "detail": "{\"ref\": null, \"cred\": null, \"time\": null, \"type\": null}"}], "passed": 27, "cleanup": "自检夹具（1 模块 / 4 节点 / 5 关联 / 事件）已在同一事务内清空", "version": "3.9", "decisions": {"grant_scope": "视图授权从列级改为表级 SELECT（列级是表级子集，一次覆盖未来追加列；public/anon 继续 revoke）", "revive_scope": "单条恢复只在「失效原因为 node_trash/module_delete 且两端活跃」时生效；人工失效不恢复", "source_date_rule": "只认 19xx/20xx + 月（可带日）；单独年份仅在整段就是年份时取；归一 YYYY-MM / YYYY-MM-DD", "placeholder_policy": "解析函数不写「未知/待核实」占位；可信度的待核实默认值仍由 fn_blocks_source_sync 触发器负责", "source_type_inference": "仅两种无歧义形状：书名号→书籍、http(s)://→网页；其余不猜"}}');
INSERT INTO public.config (key, value) VALUES ('sql19_report', '{"batch": "批次四十二 B", "items": ["IT-02 问答对 items", "IT-03 引用三态 render_mode", "IT-10 node_role 索引页（fn_stats 排除）", "IT-11 source_anchor"], "patch": "SQL #19", "objects": {"views": ["v_block_ext", "v_node_ext"], "columns": ["blocks.items", "blocks.render_mode", "blocks.source_anchor", "nodes.node_role"], "functions": ["fn_block_items_set", "fn_block_render_mode_set", "fn_block_source_anchor_set", "fn_node_role_set", "fn_stats（wrapper）", "fn_stats_raw（线上原名改）"]}, "appliedAt": "2026-12-11T08:05:48.021724+00:00", "schemaVersion": "4.3 → 4.4"}');
INSERT INTO public.config (key, value) VALUES ('sql20_report', '{"batch": "批次四十九", "items": ["IT-09 乐观锁 rev 版本列 + 15 写函数 p_expect_rev 守卫"], "patch": "SQL #20", "objects": {"views": ["v_block_ext(+rev)", "v_node_ext(+rev)"], "columns": ["blocks.rev", "nodes.rev"], "triggers": ["trg_blocks_rev", "trg_nodes_rev"], "functionsExempt": ["fn_apply_import", "fn_batch_undo", "fn_version_rollback", "fn_skeleton_apply（签名不动，整体进位）"], "functionsGuarded": ["fn_block_save", "fn_block_rename", "fn_block_move", "fn_block_relocate", "fn_block_delete", "fn_block_extra_set", "fn_block_extra_clear", "fn_block_items_set", "fn_block_render_mode_set", "fn_block_source_anchor_set", "fn_block_source_page_set", "fn_node_update", "fn_node_role_set", "fn_node_set_status", "fn_node_trash"]}, "appliedAt": "2026-12-12T00:44:33.737488+00:00", "schemaVersion": "4.4 → 4.5"}');
INSERT INTO public.config (key, value) VALUES ('sql30_report', '{"rls": "project_deliverables / deliverable_refs 全程 RLS 开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文建表/授权）", "batch": "批次九十六（M6-F07 项目产出物实体化 · 数据层）", "patch": "SQL #30", "grants": "四 RPC EXECUTE 与两视图 SELECT 仅 authenticated；public/anon 零（§12 反向断言守护）；RLS 全程保持开启", "findings": ["前端 mod-m6x.js（批次91）产出物卡片为项目级引用预展：所有卡片共享 relations 项目级关联，无法逐条追踪；契约名 fn_project_deliverable_* + deliverable_id 实体化（DEV_HANDBOOK 登记）产库 PGRST202 不存在", "mod-m6x.js 尚无 RPC 探测/自动切换代码：本补丁落地后数据层即刻可用，前端切逐条追踪需一个小接线批次（按本契约对接，零 SQL 变更）"], "revision": "v1", "appliedAt": "2026-12-14T01:25:05.594971+00:00", "dependsOn": "SQL #28（4.11→4.12）、#29（4.12→4.13）——本补丁版本闸要求先执行", "functions": {"new": ["fn_project_deliverable_upsert(jsonb)——白名单五键、项目存在且未软删、title trim 必填 ≤120、body ≤4000、传 id 改/不传插、禁跨项目挪动、sort_index 缺省 max+1", "fn_project_deliverable_delete(uuid)——物理删除、引用级联同行、返回 refsCascaded 计数", "fn_project_deliverable_link(jsonb)——node/question 二选一校验、目标存在且未软删、同键幂等改备注（existed:true）", "fn_project_deliverable_unlink(uuid)——存在性校验后物理删除引用"]}, "schemaVersion": "4.13 → 4.14", "structuralChanges": ["新建 project_deliverables 表（project_id 外键 on delete cascade；title ≤120 + body + sort_index；RLS 开启 + owner_all；基表 authenticated 零直接授权）", "新建 deliverable_refs 表（deliverable_id 外键 on delete cascade；ref_kind node/question 二选一 CHECK；两张部分唯一索引幂等键；RLS + owner_all；基表零直接授权）", "新建 v_project_deliverables（产出物+引用计数）与 v_deliverable_refs（引用+节点/问题标签）两视图，SELECT 仅 authenticated", "存量回填：projects.deliverables 文本按前端 parseDeliverables 同款规则灌入实体表（已有行的项目跳过；原文本列保留）"]}');
INSERT INTO public.config (key, value) VALUES ('interview_ddl_guard', 'true');
INSERT INTO public.config (key, value) VALUES ('sql14_report', '{"rpcs": ["fn_interview_compare", "fn_interview_delete", "fn_interview_no_scoring_ddl", "fn_interview_purge", "fn_interview_relation_create", "fn_interview_relation_remove", "fn_interview_restore", "fn_interview_search", "fn_interview_set_standard", "fn_interview_tag_add", "fn_interview_tag_detach", "fn_interview_upsert_answer", "fn_interview_upsert_question", "fn_interview_upsert_session"], "notes": ["本补丁只做后端数据面；V1 场次列表 / V2 场次详情 / V3 问题详情 / V4 同类对比由后续前端批次实现", "进度（已记录/已复盘/已关联）由视图派生，不落库、不回写", "F02 落地为「可调用自检 + DDL 自动断言」两闸；DDL 断言若无权创建事件触发器，会降级并在本报告 ddlAutoGuard 记 false", "P2 场次归档导出按用户决策只保留入口（本批无表结构落点，未实现）", "备份包清单由 10 张扩为 14 张（补入面试 4 张），恢复预检同步覆盖"], "patch": "SQL #14", "module": "M7 面试复盘与问答库 · 首发最小闭环（后端）", "selfTest": "§8 事务内自检全绿（夹具按 id 精确清理，可安全重跑）", "viewsBuilt": ["v_interview_sessions", "v_interview_questions", "v_interview_relations"], "tablesBuilt": ["interview_sessions", "interview_questions", "interview_answers", "interview_object_tags"], "backupTables": ["modules", "nodes", "blocks", "relations", "pending_links", "pending_items", "materials", "projects", "interviews", "snapshots", "interview_sessions", "interview_questions", "interview_answers", "interview_object_tags"], "complianceOk": true, "ddlAutoGuard": true, "schemaVersion": "4.1", "eventObjectType": "interview", "frontendIncluded": false, "cardStatsContract": "场次数 = count(v_interview_sessions where deleted_at is null) / 问题数 = sum(question_count) / 已关联问题数 = sum(linked_question_count)", "relationsSubjectType": true, "complianceColumnsChecked": 100, "relationsFromNodeFkDropped": true}');
INSERT INTO public.config (key, value) VALUES ('sql15_probe_cleanup', '{"mode": "physical", "note": "fn_node_purge 在位，已物理清理（模块行 + 节点 + 材料行）", "leftNodes": 0, "leftBlocks": 0, "materialId": "64c3e479-db4b-41b7-bb1f-5881fd4c81ac", "modulesSeen": 1, "nodesPurged": 0, "materialSeen": 1, "nodesSoftDeleted": 0}');
INSERT INTO public.config (key, value) VALUES ('sql15_report', '{"at": "2026-12-11T02:01:17.121943+00:00", "patch": "v2", "checks": [{"ok": true, "name": "10.1 列面", "detail": "blocks.source_page / batches.template_version / v_blocks.source_page 三处就位"}, {"ok": true, "name": "10.2 新 RPC 签名", "detail": "fn_node_set_status(uuid,text,jsonb) / fn_node_open(uuid,jsonb)"}, {"ok": true, "name": "10.3 状态 detail", "detail": "本次自检事件 1 条，detail 含 source/ui/nodeTitle + old_status/new_status；同节点另存 1 条「历史形态」残缺行（detail 无 old_status）未被判失败；自检前全库历史 node_status 残缺行 0 条，不参与判定"}, {"ok": true, "name": "10.4 node_open", "detail": "打开节点事件已写入（本次标记行 1 条，存量为 0）"}, {"ok": true, "name": "10.5 区块来源页码", "detail": "blocks.source_page + v_blocks 透出 + block_source_page 事件（本次标记 1 条）"}, {"ok": true, "name": "10.6 批次模板版本", "detail": "列 + 回执 + fn_batch_list 三处一致；非法版本被拒"}, {"ok": true, "name": "10.7 空模块删除", "detail": "archivedOnly=true / alreadyArchived=true，不再抛「模块不存在或无内容」"}, {"ok": true, "name": "10.8 42501 拦截", "detail": "anon → fn_node_open 返回 insufficient_privilege（42501），未被授权"}, {"ok": true, "name": "10.9 权限位", "detail": "authenticated execute 就位；PUBLIC / anon 已撤销"}], "grants": {"v_blocks": "authenticated 列级 select（含新列 source_page）", "functions": "revoke public/anon；grant authenticated（按 oidvectortypes 定签名）"}, "functions": ["fn_node_set_status(uuid,text,jsonb)", "fn_node_open(uuid,jsonb)", "fn_block_source_page_set(uuid,text)", "fn_batch_template_set(uuid,text)", "fn_batch_list(int) 重建", "fn_module_delete(uuid) 重建"], "checks_total": 9, "checks_failed": 0, "probe_cleanup": {"mode": "physical", "note": "fn_node_purge 在位，已物理清理（模块行 + 节点 + 材料行）", "leftNodes": 0, "leftBlocks": 0, "materialId": "64c3e479-db4b-41b7-bb1f-5881fd4c81ac", "modulesSeen": 1, "nodesPurged": 0, "materialSeen": 1, "nodesSoftDeleted": 0}, "schemaVersion": "4.2", "blocks_appended": ["source_page"], "selfcheck_scope": "§10.3/10.4/10.5/10.6 只认本次新建夹具 object_id + 本次标记（selfcheck_tag / via），另用一条「历史形态」残缺行做反向验证：存量 NULL 形态不参与判定", "batches_appended": ["template_version"], "event_write_mode": "trigger_direct(nodes/blocks 由触发器写 events，fn_event_add 自动跳过；本批改为函数内直接写 + app.silent_events 静默触发器，保证单条语义事件)", "v_blocks_appended": ["source_page"], "node_status_detail": "fn_node_set_status 把 p_detail 原样并入 events.detail，并补 field/old_status/new_status/via；事件由函数内直接 insert（不再经 fn_event_add，后者在触发器形态下会跳过）", "module_delete_policy": "零活跃节点 → 只归档（archivedOnly=true，不抛错、不产生快照）；非空模块保持 SQL #10 快照→失效→软删→归档", "legacy_node_status_without_old": 0}');
INSERT INTO public.config (key, value) VALUES ('sql22_report', '{"bugs": ["BUG-146/ARCH-07 fn_link_create 新增（待连接此前无写入入口，含幂等更新口径）", "BUG-147/ARCH-09 fn_relation_extra_keys 七类补 confidence（可信度随 extra 落库）", "BUG-149/ARCH-10 fn_relation_create duplicate 回标修复（batch11 版恒假）", "BUG-152/ARCH-11 fn_relation_extra_keys 七类补 meta（按类型补充信息随 extra 落库）", "BUG-150/ARCH-03 目标类型解析=纯前端（复用 fn_project_link_node/fn_interview_relation_create/fn_material_link）", "BUG-151/ARCH-05 说明编辑入口=纯前端（复用 fn_relation_update + fn_relation_extra_set）"], "batch": "批次五十二（关联写入链路 6 条）", "patch": "SQL #22", "grants": "fn_link_create 仅 authenticated（PUBLIC/anon 零）；三个既有函数授权幂等再断言", "appliedAt": "2026-12-12T01:53:14.11806+00:00", "functions": {"new": ["fn_link_create(uuid,text,text,text,jsonb)"], "replaced": ["fn_relation_create(uuid,uuid,text,text,jsonb)", "fn_relation_extra_keys(text)"]}, "schemaVersion": "4.6 → 4.7", "structuralChanges": "pending_links 追加 extra jsonb（唯一结构变更；不碰 v_links）"}');
INSERT INTO public.config (key, value) VALUES ('sql21_report', '{"gaps": ["P0 fn_stats() 补 grant execute（#19 只 revoke 未 grant，登录链路 boot 崩溃）", "High relations 表补 grant select/insert/update/delete + RLS owner_all_relations 确保在位（节点页关联项目 42501）", "排查追授 v_module_stats SELECT（schema 授权段早于视图定义，从未被显式授权）", "排查追授 6 helper + zf_rev_bump EXECUTE（全量口径兜底，触发器链路实测不依赖运行时 EXECUTE）", "v2 补授 v3.2 时代 5 函数 EXECUTE：fn_events_muted / fn_mask_payload / fn_masked_count / tg_blocks_event / tg_nodes_event（v1 静态清单漏授，§8.1 全目录断言拦截整份回滚）", "v3 视图面收口：§3.3 动态块统一 public 全视图 revoke public/anon + grant select authenticated（v_materials_base 按 SQL #7 内部底视图口径豁免，v2 在产库撞 §8.2 整份回滚）"], "batch": "批次五十一/五十二 QA（两轮独立复现）", "patch": "SQL #21", "granted": {"views": "public 全目录视图动态块统一 revoke public/anon + grant select authenticated（v3 起与 §8.2/§8.6 全目录断言天然对齐）", "policy": "owner_all_relations(幂等确保在位)", "tables": ["relations(select/insert/update/delete)", "v_module_stats(select)"], "exempted": ["fn_snapshot_payload()（v3.2 安全口径：SECURITY DEFINER 全量未脱敏快照仅服务端内部用，保持零授权含 authenticated，§8.1b 反向断言守护）", "v_materials_base（SQL #7 口径：v_materials 改名内化的掩码底视图，仅供包装视图以属主身份读，对任何客户端角色零授权，§8.2b 反向断言守护）"], "functions": "public 全目录函数动态块统一 revoke public/anon + grant authenticated（oid::regprocedure 拼签名，v2 起与 §8.1 全目录断言天然对齐）"}, "revision": "v3（新增 §3.3 视图动态目录块；v_materials_base 按 SQL #7 内部底视图口径豁免——§8.2 豁免 + §8.2b 反向断言 + §8.6 跳过 + §9 anon 断言；v2：§3.2 静态清单改动态目录块，根治 v3.2 时代 6 函数漏授导致的 §8.1 拦截回滚）", "verified": ["v_block_ext", "v_node_ext", "v_review_log"], "appliedAt": "2026-12-12T01:56:13.478713+00:00", "schemaVersion": "4.5 → 4.6", "structuralChanges": "无（纯授权面补丁）", "deliberatelyNotGranted": ["actions", "attachments", "blocks_trash", "content_hash_ledger", "material_links", "node_alias", "tags"]}');
INSERT INTO public.config (key, value) VALUES ('sql23_report', '{"bugs": ["BUG-157/DEV-03 附件 Storage 通道：私有桶 node-attachments + 三策略 + 登记/清单/孤儿 RPC"], "batch": "批次六十二（BUG-157 / DEV-03 节点附件上传）", "patch": "SQL #23", "grants": "fn_attachment_register/orphans/path_ok 仅 authenticated（PUBLIC/anon 零）；fn_attachment_list 幂等再断言", "limits": "MIME 白名单 14 种（不含 svg）；单文件 20 MB；单节点 50 个（客户端 + register 双层把守）", "storage": "桶 node-attachments：public=false、file_size_limit=20971520；storage.objects 三策略（read/write/delete for authenticated，路径 nodes/{node}/{uuid}.ext 且节点存在，经 fn_attachment_path_ok）；对象物理删除走客户端 Storage API，孤儿对象由 fn_attachment_orphans 兜底", "revision": "v2", "appliedAt": "2026-12-12T05:33:22.940294+00:00", "functions": {"new": ["fn_attachment_path_ok(text)", "fn_attachment_register(uuid,text,text,bigint,text)", "fn_attachment_orphans()"], "replaced": ["fn_attachment_list(uuid,integer)（旧键全保，追加 fileName/mimeType/storagePath/objectPresent/uploadedBy + 顶层 storageReady）"]}, "v2Changes": "自检段 storage 模式零写：9.5 改 fn_attachment_path_ok 纯函数断言（原直插 storage.objects 3 处），9.6 改 orphans 只读口径、清场段删 delete from storage.objects（产库 protect_delete 触发器 42501 拦截）；需真实对象行的正反用例移交 QA 批次65 界面侧覆盖；§1~§7 与 v1 一致", "schemaVersion": "4.6 → 4.7", "structuralChanges": "attachments 补 file_name/mime_type/storage_path/uploaded_by 四列 + 活行 storage_path 唯一索引；attachments 启用 RLS（owner_all_attachments，口径对齐基座，红线②零直授权不变）；storage.buckets 建 node-attachments（private，20MB）"}');
INSERT INTO public.config (key, value) VALUES ('sql26_report', '{"rule": "同模块只保留一个当前位置；设置新位置时服务端自动解除旧书签，旧值写入 events.detail", "batch": "批次七十四", "guard": "版本守卫用字符串白名单：4.9/4.10 放行，其它值只告警不中止（v1 数值比较误判中止）", "patch": "SQL #26 v2", "scope": "module_id（按需求表原文「同模块」，非跨模块全局唯一）", "function": "public.fn_node_bookmark_set(uuid uuid, p_note text) → jsonb", "applied_at": "2026-12-12T09:38:18+00", "no_trigger": "刻意不加 nodes 行触发器：会触发 fn_event_write_enabled 关闭函数级事件写入", "self_check": "passed", "requirement": "M5-F04 设置当前位置：同模块互斥 + 旧值留痕", "version_rule": "版本记账按点分整数段逐段比较（4.9 < 4.10 < 4.11），高于目标只告警不降级", "schema_version": "4.10", "no_unique_index": "刻意不加唯一索引：导入 p_bookmark=true 与存量软删带书签行会被唯一约束判失败"}');
INSERT INTO public.config (key, value) VALUES ('sql46_fn_node_copy_backup', '{"sql": "#46", "backup_at": "2026-12-15T05:04:54.590796+00:00", "def_bytes": 7306, "definition": "CREATE OR REPLACE FUNCTION public.fn_node_copy(p_node uuid, p_target_parent uuid DEFAULT NULL::uuid, p_mode text DEFAULT ''full''::text, p_renames jsonb DEFAULT NULL::jsonb, p_dry_run boolean DEFAULT false)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\ndeclare\n  v_src public.nodes;\n  v_parent public.nodes;\n  v_mode text;\n  v_node_cnt int;\n  v_block_cnt int;\n  v_conflicts jsonb := ''[]''::jsonb;\n  v_root_new uuid;\n  v_sort int;\n  v_r record;\n  v_rn jsonb;\n  v_renamed boolean := false;\n  v_map jsonb := ''{}''::jsonb;\nbegin\n  if p_node is null then\n    raise exception ''p_node 必填'';\n  end if;\n  v_mode := coalesce(p_mode, ''full'');\n  if v_mode not in (''structure'', ''full'') then\n    raise exception ''p_mode 只接受 structure（仅结构）/ full（结构加内容），收到: %'', p_mode;\n  end if;\n  if p_renames is not null and jsonb_typeof(p_renames) <> ''object'' then\n    raise exception ''p_renames 必须是 JSON 对象（源节点id → {number,title}）'';\n  end if;\n\n  select n.* into v_src from public.nodes n where n.id = p_node;\n  if v_src.id is null then\n    raise exception ''源节点不存在: %'', p_node;\n  end if;\n  if v_src.deleted_at is not null then\n    raise exception ''源节点「%」已在回收站，请先还原再复制'', v_src.title;\n  end if;\n\n  if p_target_parent is not null then\n    select n.* into v_parent from public.nodes n where n.id = p_target_parent;\n    if v_parent.id is null then\n      raise exception ''目标父节点不存在: %'', p_target_parent;\n    end if;\n    if v_parent.deleted_at is not null then\n      raise exception ''目标父节点「%」已在回收站，不能作为复制目标'', v_parent.title;\n    end if;\n    if v_parent.module_id <> v_src.module_id then\n      raise exception ''暂不支持跨模块复制（「%」与「%」不在同一模块）'', v_src.title, v_parent.title;\n    end if;\n  end if;\n\n  -- 子树清单（活跃节点；id 映射 + 结构字段，透传列在插入时回原表按 id 取，不猜列类型）\n  create temporary table if not exists _zf30_copy_map(\n    old_id uuid primary key, new_id uuid not null, depth int not null,\n    parent_old uuid, number text, title text, sort_index int\n  ) on commit drop;\n  delete from _zf30_copy_map;\n\n  with recursive sub as (\n    select n.id, n.parent_id, n.number, n.title, n.sort_index, 0 as depth\n      from public.nodes n where n.id = p_node\n    union all\n    select c.id, c.parent_id, c.number, c.title, c.sort_index, s.depth + 1\n      from public.nodes c join sub s on c.parent_id = s.id\n     where c.deleted_at is null\n  )\n  insert into _zf30_copy_map\n    select s.id, gen_random_uuid(), s.depth, s.parent_id, s.number, s.title, s.sort_index\n      from sub s;\n\n  select count(*) into v_node_cnt from _zf30_copy_map;\n  select count(*) into v_block_cnt\n    from public.blocks b join _zf30_copy_map m on b.node_id = m.old_id;\n\n  -- 编号重号检测：根副本编号 vs 目标父下既有活跃兄弟（子树内部兄弟关系原样保持，不会新产生冲突）\n  if v_src.number is not null then\n    select coalesce(jsonb_agg(jsonb_build_object(\n             ''node'', p_node, ''number'', v_src.number, ''title'', v_src.title,\n             ''conflictWith'', c.id, ''conflictTitle'', c.title)), ''[]''::jsonb)\n      into v_conflicts\n      from public.nodes c\n     where c.module_id = v_src.module_id\n       and c.deleted_at is null\n       and c.id <> p_node\n       and c.parent_id is not distinct from p_target_parent\n       and c.number = v_src.number;\n  end if;\n\n  -- 重号且未给重命名：dry_run 报告冲突；实跑直接拦下（「编号重号时才要求重命名」）\n  if jsonb_array_length(v_conflicts) > 0 then\n    v_rn := case when p_renames is null then null else p_renames -> p_node::text end;\n    if v_rn is null or nullif(btrim(coalesce(v_rn ->> ''number'', '''')), '''') is null then\n      if p_dry_run then\n        return jsonb_build_object(''dryRun'', true, ''nodeCount'', v_node_cnt, ''blockCount'', v_block_cnt,\n          ''mode'', v_mode, ''conflicts'', v_conflicts);\n      end if;\n      raise exception ''编号「%」在目标位置与「%」重号，请为新副本提供新编号（p_renames）'',\n        v_src.number,\n        coalesce((v_conflicts -> 0 ->> ''conflictTitle''), ''既有节点'');\n    end if;\n  end if;\n\n  if p_dry_run then\n    return jsonb_build_object(''dryRun'', true, ''nodeCount'', v_node_cnt, ''blockCount'', v_block_cnt,\n      ''mode'', v_mode, ''conflicts'', ''[]''::jsonb);\n  end if;\n\n  -- 根副本落位到目标父末尾\n  select coalesce(max(c.sort_index), 0) + 1 into v_sort\n    from public.nodes c\n   where c.module_id = v_src.module_id\n     and c.deleted_at is null\n     and c.parent_id is not distinct from p_target_parent;\n\n  -- 逐层插入（父先于子）：副本一律新内部 ID；复习六列/位置说明/书签不复制（回落默认）；\n  -- tags/status/mastery/来源五列从原行透传（类型以原表为准）\n  for v_r in\n    select m.old_id, m.new_id, m.depth, m.parent_old, m.number, m.title, m.sort_index,\n           n.status, n.mastery, n.tags,\n           n.source_type, n.source_ref, n.source_time, n.source_credibility, n.source_page\n      from _zf30_copy_map m join public.nodes n on n.id = m.old_id\n     order by m.depth, m.sort_index\n  loop\n    v_rn := case when p_renames is null then null else p_renames -> v_r.old_id::text end;\n    insert into public.nodes (\n      id, module_id, parent_id, number, title, path,\n      status, mastery, sort_index, tags,\n      source_type, source_ref, source_time, source_credibility, source_page\n    ) values (\n      v_r.new_id, v_src.module_id,\n      case when v_r.depth = 0 then p_target_parent\n           else (select m2.new_id from _zf30_copy_map m2 where m2.old_id = v_r.parent_old) end,\n      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> ''number'', '''')), '''') is not null\n           then btrim(v_rn ->> ''number'') else v_r.number end,\n      case when v_rn is not null and nullif(btrim(coalesce(v_rn ->> ''title'', '''')), '''') is not null\n           then btrim(v_rn ->> ''title'') else v_r.title end,\n      null,\n      v_r.status, v_r.mastery,\n      case when v_r.depth = 0 then v_sort else v_r.sort_index end,\n      v_r.tags,\n      v_r.source_type, v_r.source_ref, v_r.source_time, v_r.source_credibility, v_r.source_page\n    );\n    if v_rn is not null then v_renamed := true; end if;\n    if v_r.depth = 0 then v_root_new := v_r.new_id; end if;\n    v_map := v_map || jsonb_build_object(v_r.old_id::text, v_r.new_id::text);\n  end loop;\n\n  -- full 模式：正文区块随结构复制（指纹/来源批次不带——副本未经导入校验，下次导入按正文重新比对）\n  if v_mode = ''full'' then\n    insert into public.blocks (\n      node_id, type, title, content, sort_index, is_sensitive,\n      extra, source_type, source_ref, source_time, source_credibility, source_page\n    )\n    select m.new_id, b.type, b.title, b.content, b.sort_index, b.is_sensitive,\n           b.extra, b.source_type, b.source_ref, b.source_time, b.source_credibility, b.source_page\n      from public.blocks b\n      join _zf30_copy_map m on b.node_id = m.old_id\n     order by m.depth, b.sort_index;\n  end if;\n\n  if public.fn_event_write_enabled(''nodes'') then\n    insert into public.events (object_type, object_id, action, detail)\n    values (''node'', v_root_new, ''node_copy'', jsonb_build_object(\n      ''nodeTitle'', coalesce(nullif(btrim(coalesce(\n        (case when p_renames is null then null else p_renames -> p_node::text end) ->> ''title'', '''')), ''''), v_src.title),\n      ''sourceNode'', p_node, ''sourceTitle'', v_src.title,\n      ''targetParent'', p_target_parent, ''mode'', v_mode,\n      ''nodeCount'', v_node_cnt, ''blockCount'', case when v_mode = ''full'' then v_block_cnt else 0 end,\n      ''source'', ''sql32''));\n  end if;\n\n  return jsonb_build_object(\n    ''copied'', true, ''rootId'', v_root_new,\n    ''nodeCount'', v_node_cnt,\n    ''blockCount'', case when v_mode = ''full'' then v_block_cnt else 0 end,\n    ''mode'', v_mode, ''renamed'', v_renamed, ''idMap'', v_map);\nend $function$\n"}');
INSERT INTO public.config (key, value) VALUES ('sql46_applied_at', '"2026-12-15T05:04:54.590796+00:00"');
INSERT INTO public.config (key, value) VALUES ('sql24_report', '{"batch": "批次六十四（批次60 新发现#3/#4 待连接链路收尾 + 专项③夹具清理）", "patch": "SQL #24", "grants": "fn_link_delete/fn_link_create 仅 authenticated（PUBLIC/anon 零）；§5 红线：不开放 pending_links 表级 DELETE，写全走 RPC（v2：由断言改纠正式 revoke，归一全量重建形态）", "findings": ["新发现#3 confidence/meta 静默丢失：pending_links 补 confidence/meta 专用列 + 存量自 extra 回填 + fn_link_create 双写（extra 照旧全量留档）", "新发现#4 待连接无删除入口：新增 fn_link_delete(uuid,text,text) 三元组定位（v_links 在仓库链外不保证暴露行 id，与 fn_link_create 幂等键同口径）", "专项③夹具清理：批次60 §③清单按 ID 精确删除（锚定模式解析 + 数量护栏 + 复查 0 命中）；LIKE ''%ZF%'' 终查 0 命中"], "fixtures": "批次60 待连接探针 4e6fc3de / 【测试-PM】% / 【测试-DEV】% / %1211改名版% / QA419-M9% / d54b9730 前缀节点及关联待连接，按 ID 精确删除并复查 0 命中", "revision": "v2", "appliedAt": "2026-12-12T06:42:27.097783+00:00", "functions": {"new": ["fn_link_delete(uuid,text,text)"], "replaced": ["fn_link_create(uuid,text,text,text,jsonb)（签名/校验/幂等键全保，insert/update 双写 confidence/meta 专用列）"]}, "schemaVersion": "4.7 → 4.8", "structuralChanges": "pending_links 追加 confidence text / meta text 两列（唯一结构变更；不碰 v_links）"}');
INSERT INTO public.config (key, value) VALUES ('sql25_report', '{"batch": "批次七十（M3-F13 结构化来源字段 + M9-F31 来源标记 · 数据层）", "patch": "SQL #25", "grants": "fn_block_source_set 仅 authenticated（PUBLIC/anon 零，§5 反向断言守护）", "findings": ["全链核查：blocks.source_type/source_ref/source_time/source_credibility 四列与 v_blocks 暴露、trg_blocks_source_sync 正文解析均为 SQL #11 时代既有，本补丁零结构变更", "唯一缺口：任意区块独立编辑来源四字段的写入 RPC 缺失，前端无法在不改正文的前提下录入来源"], "revision": "v2", "appliedAt": "2026-12-12T07:00:30.335563+00:00", "dependsOn": "SQL #24（v2，4.7→4.8）——本补丁版本闸要求先执行", "functions": {"new": ["fn_block_source_set(uuid,jsonb,integer)——p_patch 白名单四键子集语义、空串归 null、长度护栏、p_expect_rev 乐观锁（SQL #20 同范式）、无变化不写库"]}, "v2Changes": "自检（二）authenticated 段零直读业务表：rev/source_type 断言改经 RPC 返回值链式校验（v1 直读 public.blocks，在产库 #21 v3 后授权矩阵下 42501 permission denied for table blocks）；§1/§2 功能主体与 v1 一致", "schemaVersion": "4.8 → 4.9", "structuralChanges": "无（四列与视图暴露均为既有；§0 断言守护，缺失即拦不硬凑）"}');
INSERT INTO public.config (key, value) VALUES ('sql27_report', '{"sql": "SQL #27", "probe": {"v_nodes": "ok", "v_events": "ok", "v_module_stats": "ok"}, "views": [{"view": "v_events", "owner": "postgres", "action": "grant+revoke", "acl_before": "postgres=arwdDxtm/postgres,authenticated=rDxtm/postgres,service_role=Dxtm/postgres", "depends_on": "events", "probe_after": "ok", "anon_select_before": false, "security_invoker_after": "(未设置 → definer 语义)", "security_invoker_before": "(未设置 → definer 语义)", "authenticated_select_before": true, "authenticated_can_read_depends": false}, {"view": "v_module_stats", "owner": "postgres", "action": "grant+revoke", "acl_before": "postgres=arwdDxtm/postgres,authenticated=rDxtm/postgres,service_role=Dxtm/postgres", "depends_on": "modules, nodes", "probe_after": "ok", "anon_select_before": false, "security_invoker_after": "(未设置 → definer 语义)", "security_invoker_before": "(未设置 → definer 语义)", "authenticated_select_before": true, "authenticated_can_read_depends": false}, {"view": "v_nodes", "owner": "postgres", "action": "grant+revoke", "acl_before": "postgres=arwdDxtm/postgres,authenticated=rDxtm/postgres,service_role=Dxtm/postgres", "depends_on": "modules, nodes", "probe_after": "ok", "anon_select_before": false, "security_invoker_after": "(未设置 → definer 语义)", "security_invoker_before": "(未设置 → definer 语义)", "authenticated_select_before": true, "authenticated_can_read_depends": false}], "redline": "未向 authenticated 授任何基表直读权；anon/public 对三视图零持有", "version": "v1", "applied_at": "2026-12-12 09:59:19.64507+00", "probe_mode": "authenticated实查", "self_check": "passed", "root_cause_hint": "视图 ACL 丢失 / security_invoker=on 语义 / 前端首次直读该视图，见 views[].action 与 probe", "schema_version_after": "4.11", "schema_version_before": "4.10"}');
INSERT INTO public.config (key, value) VALUES ('sql29_report', '{"rls": "project_fields 全程 RLS 开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文建表/授权）", "batch": "批次八十七（M6-F02 项目档案字段可增删 · 数据层）", "patch": "SQL #29", "grants": "两 RPC EXECUTE 与 v_project_fields SELECT 仅 authenticated；public/anon 零（§8 反向断言守护）", "findings": ["批次87 生产库探针：fn_project_field_upsert PGRST202 不存在、projects 无 extra 列、fn_project_upsert 静默忽略未知键——「字段可增删」无任何字段模型支撑", "既有九项固定字段与 v_projects/fn_project_* 链路（SQL #17 时代）全部在岗，本补丁零结构变更既有表"], "revision": "v1", "appliedAt": "2026-12-14T01:20:04.412911+00:00", "dependsOn": "SQL #28（4.11→4.12）——本补丁版本闸要求先执行", "functions": {"new": ["fn_project_field_upsert(jsonb)——白名单四键、项目存在且未软删校验、field_key trim 必填 ≤60、field_value ≤2000 可空、sort_index 缺省 max+1、同 (project_id, field_key) 幂等改值", "fn_project_field_delete(uuid)——存在性校验后物理删除（与 fn_project_result_delete 同款无回收站语义）"]}, "schemaVersion": "4.12 → 4.13", "structuralChanges": ["新建 project_fields 字表（project_id 外键 on delete cascade；unique(project_id, field_key) 幂等键；RLS 开启 + owner_all；基表 authenticated 零直接授权）", "新建 v_project_fields 视图（SELECT 仅 authenticated）"]}');
INSERT INTO public.config (key, value) VALUES ('sql38_report', '{"rls": "全程 RLS 保持开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文改表/建函数/授权）", "batch": "批次111（fn_test_age_pending_item 测试时间回填 · 决策⑤）", "patch": "SQL #38", "grants": "EXECUTE 仅 authenticated；public/anon 零（§6 反向断言守护）；pending_items 基表授权面不动、RLS 全程开启", "findings": ["施工前实测（2026-12-13 测试账号会话直探产库 PostgREST）：fn_test_age_* 不存在（PGRST202）", "pending_items 无 created_by 列——守卫②「该测试账号创建」此前无物理判据，本补丁补列并默认 auth.uid() 盖章（附件表 uploaded_by 同款，#23 v2 先例）；存量行印章为空，按单账号部署「创建者恒等于测试账号」等价放行"], "revision": "v1", "appliedAt": "2026-12-14T01:30:18.125834+00:00", "dependsOn": "SQL #37（4.20→4.21）——本补丁版本闸要求先执行", "functions": {"new": ["fn_test_age_pending_item(p_item uuid, p_created_at timestamptz, p_reason text default '')——三硬守卫（仅测试账号 uid / 行须未删除且印章相符 / events 审计 test_age）；只许改早；幂等重放 already:true"]}, "schemaVersion": "4.21 → 4.22", "structuralChanges": ["pending_items +created_by uuid（default auth.uid()，存量行 NULL 不清空不回填）"]}');
INSERT INTO public.config (key, value) VALUES ('bug240_backup', '"CREATE OR REPLACE FUNCTION public.fn_project_link_remove(p_relation uuid)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public'', ''pg_temp''\nAS $function$\r\ndeclare v_row public.relations;\r\nbegin\r\n  select * into v_row from public.relations where id = p_relation and subject_type = ''project'';\r\n  if v_row.id is null then raise exception ''项目关联不存在：%'', p_relation; end if;\r\n  delete from public.relations where id = p_relation;\r\n  return jsonb_build_object(''ok'', true, ''id'', p_relation,\r\n                            ''projectId'', v_row.from_node, ''nodeId'', v_row.to_node, ''type'', v_row.type);\r\nend $function$\n"');
INSERT INTO public.config (key, value) VALUES ('sql44_report', '{"at": "2026-12-14T05:03:45.779491+00:00", "to": "4.26", "bug": "BUG-240", "from": "4.25"}');
INSERT INTO public.config (key, value) VALUES ('sql32_report', '{"rls": "本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文建函数/授权）", "batch": "批次九十一（M2-F06 跨层级拖拽 / M2-F07 复制节点或子树 / M3-F18 节点合并 · 数据层；M3-F17 节点拆分纯前端零 SQL）", "patch": "SQL #32", "grants": "三 RPC EXECUTE 仅 authenticated；public/anon 零（§7 反向断言守护）；RLS 全程保持开启", "findings": ["批次91 生产库探针：fn_node_move / fn_node_copy / fn_node_merge 均 PGRST202 不存在，需求四行全部「未开始/不通过」", "M3-F17 拆分 = 既有 createNode + createBlock + saveBlock 前端编排（选区出块 + 文本守恒校验），零新 SQL"], "revision": "v1", "appliedAt": "2026-12-14T01:30:07.924579+00:00", "dependsOn": "SQL #28（4.11→4.12）、#29（4.12→4.13）、#30（4.13→4.14）、#31（4.14→4.15）——本补丁版本闸要求先执行", "functions": {"new": ["fn_node_move(uuid,uuid,integer)——同模块移动+循环防护+乐观锁三态+落位末尾；关联零触碰（ID 不变天然双向可跳）", "fn_node_copy(uuid,uuid,text,jsonb,boolean)——递归子树复制（structure/full 两模式），副本全新 uuid；编号重号才要 p_renames；p_dry_run 预演计划+冲突", "fn_node_merge(uuid,uuid,uuid[],integer)——保留区块迁入/舍弃进 blocks_trash(merged)；子节点过继；活跃关联逐条过户（merge_self/merge_dup 失效不删行）；待连接/别名/资料/附件跟随；源软删进回收站"]}, "schemaVersion": "4.15 → 4.16", "structuralChanges": ["零结构变更：不改表、不加列、不动授权矩阵，只新增三个 security definer 函数"]}');
INSERT INTO public.config (key, value) VALUES ('sql33_report', '{"at": "2026-12-14T01:30:09.546354+00:00", "fn": "fn_tag_parent_set(uuid,uuid)", "to": "4.17", "from": "4.16", "patch": 33, "scope": "IT-07 标签层级写入钩子（tags.parent_id 设/清，环检测，同义词双侧拒绝，幂等）", "selfcheck": "目录断言 + authenticated 行为自检（设父/幂等/两级链/成环/自指/同义词/清父/事件留痕/清场）全绿"}');
INSERT INTO public.config (key, value) VALUES ('sql34_report', '{"note": "fn_stats 索引页排除口径重建（语义同 SQL #19 §7 v48）；原始统计留存于 fn_stats_raw", "run_mode": "idempotent_rebuild", "applied_at": "2026-12-14T01:30:11.126123+00:00", "to_version": "4.18", "from_version": "4.17", "fixture_selfcheck": "passed", "had_wrapper_before": true, "fn_stats_def_before": "CREATE OR REPLACE FUNCTION public.fn_stats()\n RETURNS jsonb\n LANGUAGE plpgsql\n STABLE SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\r\ndeclare\r\n  v jsonb;\r\n  v_idx_nodes int;\r\n  v_idx jsonb;\r\n  v_key text;\r\n  v_val int;\r\nbegin\r\n  v := public.fn_stats_raw();\r\n  if v is null then return v; end if;\r\n\r\n  select count(*) into v_idx_nodes\r\n    from public.nodes n\r\n   where n.deleted_at is null and n.node_role = ''索引页'';\r\n\r\n  if v ? ''nodes'' then\r\n    v_val := greatest(coalesce((v->>''nodes'')::int, 0) - v_idx_nodes, 0);\r\n    v := jsonb_set(v, ''{nodes}'', to_jsonb(v_val));\r\n  end if;\r\n\r\n  if v ? ''mastery'' and jsonb_typeof(v->''mastery'') = ''object'' then\r\n    select coalesce(jsonb_object_agg(mastery, c), ''{}''::jsonb) into v_idx\r\n      from (select mastery, count(*) c from public.nodes n\r\n             where n.deleted_at is null and n.node_role = ''索引页'' group by mastery) s;\r\n    for v_key in select jsonb_object_keys(v_idx) loop\r\n      if v->''mastery'' ? v_key then\r\n        v_val := greatest(coalesce((v->''mastery''->>v_key)::int, 0) - (v_idx->>v_key)::int, 0);\r\n        v := jsonb_set(v, array[''mastery'', v_key], to_jsonb(v_val));\r\n      end if;\r\n    end loop;\r\n  end if;\r\n\r\n  if v ? ''statusCounts'' and jsonb_typeof(v->''statusCounts'') = ''object'' then\r\n    select coalesce(jsonb_object_agg(status, c), ''{}''::jsonb) into v_idx\r\n      from (select status, count(*) c from public.nodes n\r\n             where n.deleted_at is null and n.node_role = ''索引页'' group by status) s;\r\n    for v_key in select jsonb_object_keys(v_idx) loop\r\n      if v->''statusCounts'' ? v_key then\r\n        v_val := greatest(coalesce((v->''statusCounts''->>v_key)::int, 0) - (v_idx->>v_key)::int, 0);\r\n        v := jsonb_set(v, array[''statusCounts'', v_key], to_jsonb(v_val));\r\n      end if;\r\n    end loop;\r\n  end if;\r\n\r\n  return v;\r\nend $function$\n"}');
INSERT INTO public.config (key, value) VALUES ('sql35_report', '{"note": "快照软删（version_tombstones 墓碑表，versions 行零改动）+ 保留最近 N 份批量清理（里程碑豁免）+ retention 规则存取（config.snapshot_keep，set 同事务原子清理）+ fn_version_list 过滤包装（bak35 留存原函数）", "applied_at": "2026-12-14T01:30:12.810369+00:00", "to_version": "4.19", "from_version": "4.18", "list_signature": "p_limit, p_module", "list_def_before": "CREATE OR REPLACE FUNCTION public.fn_version_list(p_limit integer DEFAULT 50, p_module uuid DEFAULT NULL::uuid)\n RETURNS jsonb\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\r\n  select jsonb_build_object(\r\n           ''items'',  coalesce(jsonb_agg(s.row_obj order by s.ord desc), ''[]''::jsonb),\r\n           ''module'', p_module,\r\n           ''count'',  count(*)\r\n         )\r\n    from (\r\n      select v.created_at as ord,\r\n             jsonb_build_object(\r\n               ''id'',           v.id,\r\n               ''kind'',         v.kind,\r\n               ''bytes'',        v.bytes,\r\n               ''label'',        v.label,\r\n               ''created_at'',   v.created_at,\r\n               ''is_milestone'', v.is_milestone,\r\n               ''node_count'',   v.node_count,\r\n               ''block_count'',  v.block_count,\r\n               ''scope_module'', v.scope_module,\r\n               ''note'',         v.note\r\n             ) as row_obj\r\n        from public.versions v\r\n       where p_module is null or v.scope_module = p_module\r\n       order by v.created_at desc\r\n       limit greatest(coalesce(p_limit, 50), 1)\r\n    ) s;\r\n$function$\n", "fixture_selfcheck": "passed"}');
INSERT INTO public.config (key, value) VALUES ('sql36_report', '{"note": "M9-F36 类型字典库侧落地：type_dict（kind/value/display/disabled/locked/sort_index，RLS 开启零授权）+ fn_type_keys 读（停用过滤）+ fn_type_add/rename/set_disabled/delete 管理（locked 与已被使用禁删，改名不动存储值）+ fn_backup_full manifest 包装（schemaVersion/schema_version 双键注入，bak36 留存原函数，修 BUG-185 manifest 缺口）", "applied_at": "2026-12-14T01:30:14.731947+00:00", "to_version": "4.20", "from_version": "4.19", "backup_signature": "p_note", "backup_def_before": "CREATE OR REPLACE FUNCTION public.fn_backup_full(p_note text DEFAULT ''''::text)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\r\ndeclare\r\n  v_payload   jsonb;\r\n  v_bytes     int;\r\n  v_at        timestamptz := now();\r\n  v_tables    jsonb := ''[]''::jsonb;\r\n  v_manifest  jsonb;\r\n  v_hash      text;\r\n  v_payload_sha text;\r\n  v_id        uuid;\r\n  v_masked    int := 0;\r\n  v_sens_blk  int := 0;\r\n  v_sens_mat  int := 0;\r\n  v_blk_ids   jsonb := ''[]''::jsonb;\r\n  v_mat_ids   jsonb := ''[]''::jsonb;\r\n  v_att       jsonb := ''[]''::jsonb;\r\n  t           text;\r\n  v_arr       jsonb;\r\n  v_rows      int;\r\n  v_tbytes    int;\r\n  v_tsha      text;\r\nbegin\r\n  v_payload := public.fn_snapshot_payload();\r\n  if v_payload is null or jsonb_typeof(v_payload) <> ''object'' then\r\n    raise exception ''备份失败：fn_snapshot_payload() 未返回对象'';\r\n  end if;\r\n\r\n  -- 兜底：清单里的表若不在快照载荷内（或只给了计数），从实表补齐成数组。\r\n  -- 目的：备份包必须能恢复——清单条目可以对任意 JSON 值算 sha256，但非数组值还原不出行，\r\n  --      会让「刚备份的包」预检失败；这里一律以实表为准补齐，绝不拿计数当数据。\r\n\r\n  -- SQL #14：面试 4 张表并入 payload（右侧同键覆盖，重复执行不会叠加）\r\n  v_payload := v_payload || jsonb_build_object(\r\n    ''interview_sessions'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)\r\n                  from public.interview_sessions x), ''[]''::jsonb),\r\n    ''interview_questions'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)\r\n                  from public.interview_questions x), ''[]''::jsonb),\r\n    ''interview_answers'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id)\r\n                  from public.interview_answers x), ''[]''::jsonb),\r\n    ''interview_object_tags'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.object_type, x.object_id, x.tag_id)\r\n                  from public.interview_object_tags x), ''[]''::jsonb)\r\n  );\r\n\r\n  -- SQL #17：项目主表与量化结果按主键有序并入 payload（project_results 不在 fn_snapshot_payload 内，\r\n  --           projects 显式按 id 排序，保证同一数据两次备份得到同一 payloadSha256）。\r\n  v_payload := v_payload || jsonb_build_object(\r\n    ''projects'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.id)\r\n                  from public.projects x), ''[]''::jsonb),\r\n    ''project_results'',\r\n      coalesce((select jsonb_agg(to_jsonb(x) order by x.project_id, x.sort_index, x.id)\r\n                  from public.project_results x), ''[]''::jsonb)\r\n  );\r\n\r\n  foreach t in array array[''modules'',''nodes'',''blocks'',''relations'',''pending_links'',\r\n                           ''pending_items'',''materials'',''projects'',''project_results'',''interviews'',''snapshots'',\r\n                           ''interview_sessions'',''interview_questions'',''interview_answers'',\r\n                           ''interview_object_tags''] loop\r\n    if jsonb_typeof(v_payload->t) is distinct from ''array'' then\r\n      execute format(''select coalesce(jsonb_agg(to_jsonb(x)), ''''[]''''::jsonb) from public.%I x'', t)\r\n        into v_arr;\r\n      v_payload := v_payload || jsonb_build_object(t, v_arr);\r\n    end if;\r\n  end loop;\r\n\r\n  v_bytes := octet_length(v_payload::text);\r\n  v_payload_sha := encode(sha256(convert_to(v_payload::text, ''UTF8'')), ''hex'');\r\n\r\n  -- 环一 + 环二：逐表 rows / bytes / sha256（10 张基线表 + 4 张面试表 + SQL #17 的 project_results = 15 张）\r\n  foreach t in array array[''modules'',''nodes'',''blocks'',''relations'',''pending_links'',\r\n                           ''pending_items'',''materials'',''projects'',''project_results'',''interviews'',''snapshots'',\r\n                           ''interview_sessions'',''interview_questions'',''interview_answers'',\r\n                           ''interview_object_tags''] loop\r\n    v_rows := case when jsonb_typeof(v_payload->t) = ''array'' then jsonb_array_length(v_payload->t) else 0 end;\r\n    v_tbytes := octet_length(coalesce(v_payload->t, ''[]''::jsonb)::text);\r\n    v_tsha := encode(sha256(convert_to(coalesce(v_payload->t, ''[]''::jsonb)::text, ''UTF8'')), ''hex'');\r\n    v_tables := v_tables || jsonb_build_object(\r\n      ''table'', t, ''rows'', v_rows, ''bytes'', v_tbytes, ''sha256'', v_tsha\r\n    );\r\n  end loop;\r\n\r\n  -- 环三：附件（文本资料）按内容哈希去重\r\n  sele", "backup_live_check": "passed", "fixture_selfcheck": "passed"}');
INSERT INTO public.config (key, value) VALUES ('sql37_report', '{"rls": "全程 RLS 保持开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文建函数/授权）", "batch": "批次111（fn_material_split 批量血缘一等公民化 · 决策⑥）", "patch": "SQL #37", "grants": "EXECUTE 仅 authenticated；public/anon 零（§5 反向断言守护）；material_links 基表保持红线②零授权姿态（未开 RLS、零直接授权，本补丁不改动）", "findings": ["施工前实测（2026-12-13 测试账号会话直探产库 PostgREST）：fn_material_split(uuid,uuid[],boolean) 已存在（SQL #8 链路），错误文案与 #8 原文逐字一致——datadict 登记的「产库 PGRST202 缺失」已过时", "三缺口确认：幂等重放报错而非成功返回；批量建血缘零 events 审计；批量路径无 note（降级路径逐条 fn_material_link 有）"], "revision": "v1", "appliedAt": "2026-12-14T01:30:16.568337+00:00", "dependsOn": "SQL #28~#36（4.11→4.20）——本补丁版本闸要求先执行", "functions": {"replaced": ["fn_material_split——#8 全部守卫逐字保留（空数组/资料不存在/敏感资料/坏节点整批中止/重复拆解守卫）；新增幂等重放 existed:true、events 审计（action=split，仅真实建血缘时记）、p_note 血缘备注（重放不覆盖）、逐节点 created/existed 明细"]}, "schemaVersion": "4.20 → 4.21", "structuralChanges": ["旧 3 参签名 drop（#8 原文留存可回滚，云盘 NrL9bAck8oWJ17xvMJrcogwTnVf §7）", "新建 4 参签名 fn_material_split(uuid, uuid[], boolean, text)，p_note 末位带默认值，前端三参调用透明兼容"]}');
INSERT INTO public.config (key, value) VALUES ('snapshot_keep', '286');
INSERT INTO public.config (key, value) VALUES ('sql46_report', '{"bug": "BUG-266②", "change": "fn_node_copy 函数体内 `delete from _zf30_copy_map;` 补 `where true`（改写自 pg_get_functiondef 原文，逻辑零改动）", "to_schema": "4.28", "applied_at": "2026-12-15T05:04:54.590796+00:00", "from_schema": "4.27"}');
INSERT INTO public.config (key, value) VALUES ('sql49_report', '{"patch": "#49", "scope": "批355a 方案A：挂载 HTML 服务端链接清单表 mount_links（名称/链接/描述/分类/排序，RLS 开启+本人策略，表级授权进本体，updated_at 触发器）；HTML 本体继续存 GitHub 仓库不占 Supabase 存储", "objects": ["mount_links", "owner_all_mount_links", "idx_mount_links_user_sort", "fn_mount_links_touch", "trg_mount_links_touch"], "selfcheck": {"columns": 9, "index_count": 1, "rls_enabled": true, "grants_count": 4, "policy_count": 1, "fixture_cleaned": true, "updated_at_touch": true, "blank_name_rejected": true}, "applied_at": "2026-12-17T09:57:35.152543+00:00", "version_to": "4.31", "version_from": "4.30"}');
INSERT INTO public.config (key, value) VALUES ('sql39_report', '{"rls": "全程 RLS 保持开启；本脚本须在 Supabase SQL Editor 选橙色「Run without RLS」运行（definer 上下文改表/建函数/授权）", "batch": "批次111（fn_material_delete 资料删除 RPC · 决策④后端）", "patch": "SQL #39", "grants": "EXECUTE 仅 authenticated；public/anon 零（§6 反向断言守护）；materials 基表授权面不动、RLS 保持开启；material_links 保持红线②零授权姿态", "findings": ["施工前实测（2026-12-13 测试账号会话直探产库 PostgREST）：fn_material_delete 不存在（PGRST202）", "产库现存 3 份 QA 残留资料（852f6ad4 probe-only / 0fd74421 b86 冒烟夹具：模板资料 / 3954aeef B82验证资料-仅存原始资料测试）待本函数清理", "materials 无 user_id 列——owner 校验此前无物理判据，本补丁补列并默认 auth.uid() 盖章（附件表 uploaded_by 同款，#23 v2 先例）；存量行印章为空，按单账号部署「所有者恒等于唯一账号」等价放行"], "revision": "v1", "appliedAt": "2026-12-14T01:30:19.644896+00:00", "dependsOn": "SQL #38（4.21→4.22）——本补丁版本闸要求先执行", "functions": {"new": ["fn_material_delete(p_material uuid, p_confirm text)——owner 校验（user_id 印章）+ p_confirm 逐字确认资料名 + 幂等（已删返回 already:true）+ 引用计数如实返回（material_links 外键精确 / blocks.source_ref 自由文本尽力匹配，有引用不硬拦）+ events 审计（action=delete）；只删库行，storage 对象不碰（红线4）"]}, "schemaVersion": "4.22 → 4.23", "structuralChanges": ["materials +user_id uuid（default auth.uid()，存量行 NULL 不清空不回填）"]}');
INSERT INTO public.config (key, value) VALUES ('sql40_report', '{"batch": "批次115（fn_pending_reopen 撤回原子回滚包装 · M8-F02 缺陷①②库侧修复）", "patch": "SQL #40", "grants": "包装 EXECUTE 仅 authenticated；_bak40 全收权；public/anon 零（§6 反向断言守护）；各基表授权面与 RLS 姿态不动", "findings": ["批次115 探针实测（2026-12-13 测试账号会话直探产库 PostgREST）：fn_pending_reopen 缺失条目抛 P0001「待确认条目不存在: <id>」；已是待确认返 HTTP 200 {ok:false, reopened:false, alreadyPending:true}（非异常）；成功返 {id, ok:true, previous, reopened:true, remaining, inboxCount}", "转出三出口（转补充/新建节点/存资料）handled_as 恒为 resolve，mode 只存在 events(action=pending_convert) 留痕 detail 里——回滚依据只能取留痕", "QA 缺陷②「撤销失败：节点不存在或已在回收站」为二次撤回所致：首次撤回链已完整成功，台账行未消失仍可再点，二次点击走到 fn_node_trash 已回收节点抛 P0001"], "revision": "v1", "rollback": "drop function public.fn_pending_reopen(uuid); alter function public.fn_pending_reopen_bak40(uuid) rename to fn_pending_reopen;", "dependsOn": "SQL #39（4.22→4.23）——本补丁版本闸要求先执行", "functions": {"wrapped": ["fn_pending_reopen(p_id uuid)——撤回原子回滚包装；原函数留存 fn_pending_reopen_bak40（零授权，仅供包装内部调用）"]}, "schemaVersion": "4.23 → 4.24", "structuralChanges": ["fn_pending_reopen(uuid) 改名 fn_pending_reopen_bak40 并收权（红线13 原名留存）", "新建同签名包装 fn_pending_reopen(uuid)：先调 _bak40，reopened:true 时按最近转出留痕同事务回滚（block→fn_block_delete / node→fn_node_trash，已不在则 alreadyGone 跳过，material 跳过，无留痕 noTrace），返回追加 rolledBack 对象"]}');
INSERT INTO public.config (key, value) VALUES ('sql43_backup', '"CREATE OR REPLACE FUNCTION public.fn_version_list(p_limit integer, p_module uuid)\n RETURNS jsonb\n LANGUAGE plpgsql\n STABLE SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\ndeclare\n  v_r    jsonb;\n  v_b    jsonb;\n  v_kept jsonb;\n  v_cnt  int;\nbegin\n  v_r := public.fn_version_list_bak35(p_limit, p_module);\n  v_b := coalesce(v_r::jsonb, ''{}''::jsonb);\n  if jsonb_typeof(v_b -> ''items'') <> ''array'' then\n    return v_r;  /* 返回形状不符原样透传（防御：宁可不过滤，不弄坏列表） */\n  end if;\n  select coalesce(jsonb_agg(x.it order by x.o), ''[]''::jsonb), count(*)\n    into v_kept, v_cnt\n    from jsonb_array_elements(v_b -> ''items'') with ordinality as x(it, o)\n   where (x.it ->> ''id'') is null\n      or (x.it ->> ''id'') !~ ''^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$''\n      or not exists (select 1 from public.version_tombstones t\n                      where t.version_id = (x.it ->> ''id'')::uuid);\n  v_b := (v_b - ''items'' - ''count'') || jsonb_build_object(''count'', v_cnt, ''items'', v_kept);\n  return v_b::jsonb;\nend\n$function$\n"');
INSERT INTO public.config (key, value) VALUES ('sql43_applied_at', '"2026-12-14 12:54:51"');
INSERT INTO public.config (key, value) VALUES ('sql43_report', '"BUG-239：fn_version_list 改确定性排序 order by created_at desc, id desc limit N；修 p_limit-1 少返一条（满窗新增挤 2 条）"');
INSERT INTO public.config (key, value) VALUES ('sql48_report', '{"patch": "#48", "scope": "BUG-110：events.source_page 列（回填+触发器覆盖全写入路径）+ 打开类事件每对象 200 条滚动淘汰（上限读 config.event_retention）+ 批302 probe 垃圾清理", "objects": ["events.source_page", "fn_events_source_page_fill", "trg_events_source_page_fill", "fn_events_prune_open", "trg_events_prune_open", "idx_events_open_obj", "v_events(8列)"], "selfcheck": {"open_min_seq": 2, "open_201_kept": 200, "fixture_cleaned": 401, "nonopen_201_kept": 201, "source_page_fill": "selfcheck", "view_source_page_col": true, "view_grant_authenticated": true}, "applied_at": "2026-12-15T20:45:26.277329+00:00", "version_to": "4.30", "version_from": "4.29", "backfill_rows": 612, "probe_deleted": 2, "view_backup_before": {"def": " SELECT id,\n    object_type,\n    object_id,\n    action,\n    detail,\n    created_at,\n    (detail ->> ''old_status''::text) AS old_status\n   FROM ( SELECT events.id,\n            events.object_type,\n            events.object_id,\n            events.action,\n            (((COALESCE(events.detail, ''{}''::jsonb) - ''content''::text) - ''body''::text) - ''answer''::text) AS detail,\n            events.created_at\n           FROM events) z;", "owner": "postgres", "grants": [{"grantee": "postgres", "privilege": "INSERT"}, {"grantee": "postgres", "privilege": "SELECT"}, {"grantee": "postgres", "privilege": "UPDATE"}, {"grantee": "postgres", "privilege": "DELETE"}, {"grantee": "postgres", "privilege": "TRUNCATE"}, {"grantee": "postgres", "privilege": "REFERENCES"}, {"grantee": "postgres", "privilege": "TRIGGER"}, {"grantee": "authenticated", "privilege": "SELECT"}, {"grantee": "authenticated", "privilege": "TRUNCATE"}, {"grantee": "authenticated", "privilege": "REFERENCES"}, {"grantee": "authenticated", "privilege": "TRIGGER"}, {"grantee": "service_role", "privilege": "TRUNCATE"}, {"grantee": "service_role", "privilege": "REFERENCES"}, {"grantee": "service_role", "privilege": "TRIGGER"}], "reloptions": null}, "view_detail_strip_fix": {"at": "2026-12-15T20:46:08.722891+00:00", "by": "总调度", "note": "§6 重建视图时 detail 未保持旧定义的 content/body/answer 剥离语义，执行后回读比对 view_backup_before 发现，已 create or replace 恢复原语义（8 列不变，grants/owner 随 replace 保留）"}}');
INSERT INTO public.config (key, value) VALUES ('sql50_report', '{"patch": "#50", "scope": "批364 M8-F04①：fn_material_add 加可选 p_tags text[]（默认 {}，归一化 trim/去空/去重，返回形态 {id,type,title,isSensitive} 不变）+ 新增 fn_material_tags_set(uuid,text[]) 全量覆盖式改标签（非本人/不存在回 {updated:false,already:true}）；v_materials 已带 tags 列未重建", "objects": ["fn_material_add(text,text,boolean,text,text[])", "fn_material_tags_set(uuid,text[])"], "selfcheck": {"status_kept": true, "fixture_cleaned": true, "four_arg_compat": true, "tags_normalized": true, "tags_set_already": true, "tags_set_roundtrip": true, "fn_material_add_args": 5, "v_materials_tags_col": true}, "applied_at": "2026-12-18T16:33:55.130411+00:00", "version_to": "4.32", "version_from": "4.31", "func_body_before": "CREATE OR REPLACE FUNCTION public.fn_material_add(p_title text, p_body text DEFAULT ''''::text, p_is_sensitive boolean DEFAULT false, p_type text DEFAULT ''other''::text)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''public''\nAS $function$\r\ndeclare v_id uuid; v_type text;\r\nbegin\r\n  if btrim(coalesce(p_title, '''')) = '''' then raise exception ''资料标题不能为空''; end if;\r\n  v_type := coalesce(nullif(btrim(coalesce(p_type, '''')), ''''), ''other'');\r\n  if v_type not in (''ai'',''doc'',''image'',''note'',''other'') then\r\n    raise exception ''非法资料类型: %（允许 ai/doc/image/note/other）'', v_type;\r\n  end if;\r\n  insert into public.materials(title, body, is_sensitive, status, material_type)\r\n  values (btrim(p_title), coalesce(p_body, ''''), coalesce(p_is_sensitive, false), ''未拆解'', v_type)\r\n  returning id into v_id;\r\n  perform public.fn_event_add(''materials'', v_id, ''material_create'',\r\n    jsonb_build_object(''title'', btrim(p_title), ''type'', v_type, ''sensitive'', coalesce(p_is_sensitive, false)));\r\n  return jsonb_build_object(''id'', v_id, ''title'', btrim(p_title), ''type'', v_type,\r\n                            ''isSensitive'', coalesce(p_is_sensitive, false));\r\nend $function$\n"}');
INSERT INTO public.config (key, value) VALUES ('sql51_report', '{"patch": "#51", "scope": "批368 方案B+双模式：kb-materials 私有桶(public=false,50MB 上限)+storage.objects 四条 authenticated 策略+mount_links 加 visibility/storage_path（私有必须带路径 CHECK）+六西格玛种子回填私有；storage 模式只 INSERT/CREATE POLICY，自检只读，未触碰 protect_delete 红线", "objects": ["kb-materials(bucket)", "kb_materials_read", "kb_materials_insert", "kb_materials_update", "kb_materials_delete", "mount_links.visibility", "mount_links.storage_path", "chk_mount_links_visibility", "chk_mount_links_private_path"], "selfcheck": {"checks": 2, "policies": 4, "bucket_private": true, "col_visibility": 1, "fixture_cleaned": true, "col_storage_path": 1, "seed_backfill_ok": true, "fixture_public_insert": true, "bucket_file_size_limit": 52428800, "fixture_private_insert": true, "check_rejected_bad_visibility": true, "check_rejected_private_without_path": true}, "applied_at": "2026-12-18T16:35:21.88008+00:00", "version_to": "4.33", "version_from": "4.32"}');
INSERT INTO public.config (key, value) VALUES ('sql52_report', '{"patch": "#52", "scope": "总调度追补 #50 丢失副作用：fn_material_add v3 恢复 material_create 事件记账 + 类型白名单(ai/doc/image/note/other) + 参数默认值链(p_body/p_is_sensitive/p_type)，保留 p_tags 归一化与返回形态；比对依据 config.sql50_report.func_body_before", "objects": ["fn_material_add(text,text,boolean,text,text[]) v3"], "selfcheck": {"event_logged": true, "fixture_cleaned": true, "return_shape_kept": true, "tags_normalized_kept": true, "default_chain_restored": true, "type_whitelist_restored": true}, "applied_at": "2026-12-18T16:36:53.43357+00:00", "version_to": "4.34", "version_from": "4.33"}');
