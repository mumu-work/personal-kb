/* ============================================================
 * 批次84（mod-b84）· 导入/导出/备份三缺陷修复
 * 需求登记：需求追踪表 Base JrZVbY6Gla20RssocB3cNVsenSg
 *  - BUG-184（严重，挂 M9-F17）：模板导出写入侧「确认写入」点击不触发写库（QA 批次69 实测，
 *    click/CSS/Enter 3 轮同结果）。根因：app.js 冲突闸门「首次点击只布防（importConfirmArmed=true）
 *    + setTimeout 8000ms 静默过期」，布防提示写在 #zfConflictArmed 角落文本，过期后再次点击
 *    又回到布防分支，自动化/慢速人工驱动下永远写不进去。
 *    修复：本模块 window 捕获接管 #confirmImportBtn——
 *      a. 未解决冲突 → 持久横幅 #zfB84Gate（无超时、显式「确认写入」按钮），不再静默过期；
 *      b. 横幅确认（或无冲突直接确认）→ 与 native 完全同构的写库链（zoImportSplitPlans 分批
 *         → fn_apply_import → fn_batch_set_template → 可选 fn_create_version 快照），写路径只走 RPC；
 *      c. 一切失败（RPC 错误/401）响亮 toast，不再静默。
 *    验收（M9-F17）：重导入后节点数、字段、自定义区块、关联说明无差异；关联不集体退化为待连接。
 *  - BUG-182（一般，挂 M9-F14）：导入预览后点写入偶发回「请先生成导入预览」（lastPlan 丢失，
 *    QA 复现条件未定位）。修复：镜像接管——包装 window.TemplateParser.parseTemplate 捕获
 *    {text, parsed, mods, active, moduleId}，确认写入时以「解析快照 + 当前控件值」当场重建 plan
 *    （rebuildPlan 逐行复刻 app.js buildPreview 匹配语义），完全不依赖 app.js 闭包 lastPlan；
 *    成功后镜像置 consumed，二次点击阻断防双写。
 *    已排除的丢失路径（代码审计）：lastPlan 全文件仅 3 处置空（初始化/解析失败 zoPreviewFail/
 *    写入成功），解析失败同时置 importStale=true 会优先命中 stale 文案；buildPreview 无 await
 *    同步完成无竞态；闭包变量不受 renderAll/loadAll 影响。残留风险：整页重载（自动化分步驱动
 *    每步重开页面即如此）属于运行时环境重置，无法在本页内修复——本修复使「同一会话内」
 *    预览→确认链路不再经过 lastPlan，从机制上消除该提示。
 *    验收（M9-F14）：回执数字与预览一致（除微调项）；失败条目不静默丢弃。
 *  - BUG-185（严重，挂 M9-F21）：备份包无清单/version/manifest/附件记录；恢复预检上传篡改包后
 *    四栏全程「—」零提示（原 restorePreviewBtn 是 stub，只做一次 size 校验 toast）。
 *    修复：①#backupNowBtn 接管 → fn_backup_full（批次十八已存在，产库实测返回完整 manifest：
 *    schema 'zf.backup/1'、逐表 rows/bytes/sha256、payloadSha256、attachments 清单含去重记录），
 *    客户端注入 manifest.schemaVersion（库侧直带缺口，见交付评论 SQL 声明），全响应 JSON 下载；
 *    PGRST202/404 → 明确降级提示，不回退旧版（旧版 fn_backup 无清单，不符合验收）。
 *    ②#restorePreviewBtn 接管 → 隐藏文件输入读包 → manifest/payload 结构校验 →
 *    schema 标识校验 → 逐表 rows/bytes/sha256 复算对账 → payloadSha256 整包对账 →
 *    附件清单一致性（count/sha256 格式/duplicateOf 引用）→ 反向检查（payload 表须在清单中）；
 *    任何不符：四栏异常计数 + 红字逐项指出 + 响亮 toast + 零写入；全过：按 id 对比当前库
 *    6 张主表给出 新增/覆盖/跳过=0/异常=0，未接入表列明细。
 *    验收（M9-F21）：②篡改包内任一文件或删掉一个附件后恢复被拒绝、指出不符项、库内零写入；
 *    ④恢复预览数与实际恢复结果一致，取消则零写入；⑤清单里的模型版本号与库内同值。
 *    本批覆盖②④⑤的「校验与预览」侧；①「脱离系统通读」「包内含附件内容」与恢复写库 RPC
 *    （fn_restore_* 不存在）为库侧缺口，交付评论单列。
 * 入口：#confirmImportBtn / #cancelImportBtn / #backupNowBtn / #restorePreviewBtn（导入导出面板，
 * index.html 冻结未改，全部运行时接管）。app.js 仅注册一行 'b84'；api.js 新增 backupFull 包装。
 * 数据流：导入写库仅经 RPC fn_apply_import（p_plan, p_bookmark）+ fn_batch_set_template +
 * 可选 fn_create_version；备份仅经 fn_backup_full(p_note)；恢复预检纯客户端校验，零写库。
 * 边界：不做恢复写库（无 RPC）；不改 parser/app.js 解析与匹配语义（rebuildPlan 逐行复刻
 * buildPreview，等价性以「dist 接管载荷 vs dist_before native 载荷 deepStrictEqual」冒烟背书）。
 * ============================================================ */
(function () {
  'use strict';
  var ZM = window.ZF_MOD; if (!ZM || !ZM.define) return;
  if (window.ZF_B84) return; /* 防重入 */

  ZM.define('b84', {
    init: function () {
      var api = function () { return ZM.api; };
      var dapi = function () { return ZM.api.API; };
      var q = function (s, r) { return (r || document).querySelector(s); };
      var qa = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
      function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
      function toast(m) { ZM.api.toast(m); }
      function isMissingFn(e) { return e && (e.code === 'PGRST202' || e.status === 404 || /Could not find the function|PGRST202/i.test(String(e.message || ''))); }
      function isUnauth(e) { return e && (e.status === 401 || e.code === 'unauthenticated' || /JWT|unauthorized|401/i.test(String(e.message || ''))); }
      function failToast(prefix, e) {
        if (isUnauth(e)) { toast(prefix + '：会话已失效，请重新登录'); return; }
        toast(prefix + '：' + (e && e.message ? e.message : '操作失败'));
      }

      /* ---------- PG jsonb::text 序列化移植（哈希复算配方，15/15 表已用 Python 对真实备份包验证） ----------
       * 规则：对象键按 (utf8 字节长度, 字节序) 排序；分隔符 ', ' 与 ': '；字符串 JSON 转义；
       * PG 的 \u 转义为小写 hex（JS JSON.stringify 为大写，必须小写化）；无浮点路径（整数安全）。 */
      function utf8Bytes(s) { return new TextEncoder().encode(s).length; }
      function pgKeySort(keys) {
        return keys.slice().sort(function (a, b) {
          var la = utf8Bytes(a), lb = utf8Bytes(b);
          if (la !== lb) return la - lb;
          return a < b ? -1 : (a > b ? 1 : 0);
        });
      }
      function pgStr(s) {
        return JSON.stringify(s).replace(/\\u[0-9a-fA-F]{4}/g, function (m) { return m.toLowerCase(); });
      }
      function pgText(v) {
        if (v === null || v === undefined) return 'null';
        if (v === true) return 'true';
        if (v === false) return 'false';
        if (typeof v === 'number') return String(v);
        if (typeof v === 'string') return pgStr(v);
        if (Array.isArray(v)) return '[' + v.map(pgText).join(', ') + ']';
        var keys = pgKeySort(Object.keys(v));
        return '{' + keys.map(function (k) { return pgStr(k) + ': ' + pgText(v[k]); }).join(', ') + '}';
      }
      function sha256Hex(s) {
        var data = new TextEncoder().encode(s);
        if (window.crypto && crypto.subtle && crypto.subtle.digest) {
          return crypto.subtle.digest('SHA-256', data).then(function (buf) {
            return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
          });
        }
        return Promise.reject(new Error('当前环境不支持 SHA-256（需 HTTPS 或 localhost）'));
      }

      /* ================= 第一部分：BUG-182/184 · 导入确认写入镜像接管 ================= */
      var mirror = null;       // {text, parsed, mods, active, moduleId, consumed}
      var busy = false;        // 写库中锁

      // —— 包装 parseTemplate：捕获解析快照（同源文本，与 native buildPreview 用同一份 parsed）——
      if (window.TemplateParser && typeof window.TemplateParser.parseTemplate === 'function') {
        var origParse = window.TemplateParser.parseTemplate;
        window.TemplateParser.parseTemplate = function () {
          var parsed = origParse.apply(window.TemplateParser, arguments);
          try {
            mirror = {
              text: String(arguments[0] == null ? '' : arguments[0]),
              parsed: parsed,
              mods: api().D.modules,
              active: api().D.active,
              moduleId: api().current && api().current.moduleId,
              consumed: false
            };
          } catch (e) { /* 捕获失败不阻断解析 */ }
          return parsed;
        };
      }

      function parseMirrorOK() {
        var st = q('#zfPreviewStamp');
        return !!(mirror && !mirror.consumed && st && st.dataset && st.dataset.state === 'ok');
      }

      // —— fresh plan 重建：逐行复刻 app.js buildPreview（3764-3831）的匹配语义 ——
      function rebuildPlan() {
        var P = window.TemplateParser;
        var parsed = mirror.parsed, text = mirror.text;
        var mods = mirror.mods, existing = mirror.active;
        var modByName = {};
        mods.forEach(function (m) { modByName[m.name] = m; });
        var newModules = [];
        var modIdByTmp = {};
        parsed.modules.forEach(function (m) {
          var hit = modByName[m.name];
          if (hit) { modIdByTmp[m.tmp] = hit.module_id; return; }
          newModules.push(m);
          modIdByTmp[m.tmp] = null;   /* 新模块：等 createModules 建完由 moduleTmp 解析 */
        });
        var fallbackModule = mirror.moduleId;
        function zoNodeModuleId(n) {
          if (n.moduleTmp && Object.prototype.hasOwnProperty.call(modIdByTmp, n.moduleTmp)) return modIdByTmp[n.moduleTmp];
          return fallbackModule;
        }
        /* 保守口径（M2-F04 优先）：编号在模块内唯一才自动匹配；同模块同编号 >1 时该行不自动落点 */
        var ops = [], nodeByNumber = {}, conflictOps = [];
        existing.forEach(function (n) {
          if (!n.number) return;
          var key = n.module_id + '|' + n.number;
          (nodeByNumber[key] = nodeByNumber[key] || []).push(n);
        });
        parsed.nodes.forEach(function (n) {
          var matched = null, cands = [], reason = null;
          var ownModule = zoNodeModuleId(n);
          if (n.number && ownModule) {
            cands = nodeByNumber[ownModule + '|' + n.number] || [];
            if (cands.length > 1) reason = 'duplicate-number';
            else if (cands.length === 1) matched = cands[0];
          }
          if (!reason && !matched && n.title && ownModule) {
            var same = existing.filter(function (e) { return e.module_id === ownModule && e.title === n.title; });
            if (same.length > 1) { reason = 'duplicate-title'; cands = same; }
            else if (same.length === 1) matched = same[0];
          }
          var op = {
            tmp: n.tmp, moduleId: ownModule, moduleTmp: n.moduleTmp, parentTmp: n.parentTmp,
            parentId: matched ? matched.parent_id : null, number: n.number, title: n.title,
            status: n.status, tags: n.tags || [], mode: reason ? 'conflict' : (matched ? 'update' : 'create'),
            targetId: matched ? matched.id : null, choice: null, conflictReason: reason,
            candidates: cands.map(function (c) { return { id: c.id, title: c.title, number: c.number, parentId: c.parent_id }; }),
            blocks: n.blocks.map(function (b) { return { type: b.type, title: b.title, content: b.content, hash: b.hash, sensitive: !!b.sensitive }; })
          };
          if (reason) { conflictOps.push(op); return; }
          ops.push(op);
        });
        var relOps = [];
        parsed.relations.forEach(function (r) {
          var t = existing.filter(function (e) { return e.number === r.toText || e.title === r.toText || ((e.number || '') + ' ' + e.title) === r.toText; })[0];
          relOps.push({ fromTmp: r.fromTmp, fromId: null, toId: t ? t.id : null, toText: r.toText, type: r.type, note: r.note });
        });
        return {
          strategy: 'append',
          createModules: newModules.map(function (m) { return { tmp: m.tmp, name: m.name, intro: m.intro }; }),
          nodeOps: ops, conflictOps: conflictOps, relationOps: relOps,
          newPending: parsed.unrecognized.map(function (u) { return { text: u.text, reason: u.reason }; }),
          digest: P.hash ? P.hash(text) : null, summary: '粘贴导入 · ' + text.length + ' 字符',
          templateVersion: parsed.templateVersion || 'v1'
        };
      }

      // —— 控件读法：逐字复刻 app.js 确认处理器（4811-4816）——
      function readSwitches() {
        var rows = qa('#importPreview .side-effect .switch-row input[type="checkbox"]');
        return {
          found: rows.length,
          bookmark: rows[0] ? !!rows[0].checked : true,
          replaceBlocks: rows[1] ? !!rows[1].checked : false,
          snapshot: rows[2] ? !!rows[2].checked : true
        };
      }
      function readStrategy(sw) {
        var active = q('#strategyOptions .strategy-option.active');
        var st = active && /填补/.test(active.textContent) ? 'fill' : active && /替换/.test(active.textContent) ? 'replace' : 'append';
        if (sw.found && !sw.replaceBlocks) st = 'append'; /* BUG-089 同口径 */
        return st;
      }
      function dangerZone(on) {
        qa('#importPreview .side-effect .switch-row input[type="checkbox"]').forEach(function (el) { el.disabled = !!on; });
        var so = q('#strategyOptions');
        if (so) { so.style.pointerEvents = on ? 'none' : ''; so.style.opacity = on ? '0.55' : ''; }
      }
      function stepperTo(n) { /* 与 app.js zoImportStep 同规则 */
        qa('#importStepper .step').forEach(function (s, i) {
          s.classList.toggle('active', i === n - 1);
          s.classList.toggle('done', i < n - 1);
        });
      }

      // —— 持久冲突横幅（替代 native 8 秒静默布防）——
      function gateClear() { var g = q('#zfB84Gate'); if (g) g.remove(); }
      function gateShow(count, otherRows) {
        gateClear();
        var boxH = q('#importPreview .section-head') || q('#importPreview .box-h');
        var pv = q('#importPreview');
        if (!pv) return;
        var div = document.createElement('div');
        div.id = 'zfB84Gate';
        div.style.cssText = 'margin:10px 0;padding:10px 12px;border:1px solid #d92d20;background:#fef3f2;border-radius:8px;font-size:13px;line-height:1.7;';
        div.innerHTML = '<b style="color:#b42318;">还有 ' + count + ' 条「匹配键冲突」未指定落点</b>'
          + '<div class="muted" style="margin:4px 0 8px;">'
          + (otherRows
            ? '这些行本次不会写入；点下方「确认写入」只导入其余 ' + otherRows + ' 行，或在上方冲突表中逐条指定落点后再确认。此确认不会过期。'
            : '本次没有其他可写入的行，这些行本次都不会写入；点下方「确认写入」即放弃本次导入。')
          + '</div>'
          + '<button type="button" class="btn btn-primary btn-sm" id="zfB84GateGo"><span>确认写入</span></button>'
          + ' <button type="button" class="btn btn-sm" id="zfB84GateBack"><span>返回处理冲突</span></button>';
        if (boxH) boxH.insertAdjacentElement('afterend', div); else pv.appendChild(div);
        q('#zfB84GateBack', div).addEventListener('click', function () {
          gateClear();
          dangerZone(false);
          toast('已返回，请在上方冲突表中逐条指定落点');
        });
        q('#zfB84GateGo', div).addEventListener('click', function () {
          gateClear();
          doImportWrite(true);
        });
      }

      // —— 分批：逐行复刻 app.js zoImportSplitPlans（3681-3699）——
      function splitPlans(plan) {
        var ops = (plan.nodeOps || []).slice();
        var groups = {}, keys = [];
        ops.forEach(function (o) {
          var st = o.strategy || plan.strategy || 'append';
          if (!groups[st]) { groups[st] = []; keys.push(st); }
          groups[st].push(o);
        });
        if (keys.length <= 1) return [{ plan: plan, strategy: keys[0] || (plan.strategy || 'append') }];
        return keys.map(function (st, idx) {
          var sub = JSON.parse(JSON.stringify(plan));
          sub.nodeOps = groups[st];
          sub.conflictOps = [];
          sub.relationOps = idx === 0 ? (plan.relationOps || []) : [];
          sub.newPending = idx === 0 ? (plan.newPending || []) : [];
          return { plan: sub, strategy: st };
        });
      }

      function receiptShow(plan, batchIds, skippedN, conflictN, subsN, sw) {
        var box = q('#importPreview');
        if (!box) return;
        var old = q('#zfB84Receipt'); if (old) old.remove();
        var div = document.createElement('div');
        div.id = 'zfB84Receipt';
        div.style.cssText = 'margin:12px 0;padding:12px;border:1px solid var(--line,#e2e8f0);border-radius:8px;background:#f0fdf4;font-size:13px;line-height:1.7;';
        var extra = [];
        if (conflictN) extra.push('服务端拦下 ' + conflictN + ' 条冲突行（未写入）');
        if (skippedN) extra.push('跳过 ' + skippedN);
        if (subsN > 1) extra.push('按单行策略分 ' + subsN + ' 批写入');
        div.innerHTML = '<strong>导入完成</strong>'
          + '<div>策略：' + esc(plan.strategy) + ' ｜ 更新当前位置 ' + (sw.bookmark ? '✓' : '✗')
          + ' ｜ 替换区块 ' + (sw.replaceBlocks ? '✓' : '✗') + ' ｜ 进度快照 ' + (sw.snapshot ? '✓' : '✗') + '</div>'
          + '<div>批次 ' + esc(batchIds.map(function (x) { return String(x || '').slice(0, 8); }).join(' / '))
          + '，可按批次撤销' + (extra.length ? '；' + esc(extra.join('、')) : '') + '</div>';
        var anchor = q('#zfPreviewStamp', box) || q('.section-head', box);
        if (anchor) anchor.insertAdjacentElement('afterend', div); else box.appendChild(div);
      }

      function doImportWrite(bypassGate) {
        if (busy) return;
        if (!parseMirrorOK()) { toast('预览状态已失效，请重新生成预览'); return; }
        var sw = readSwitches();
        var plan = rebuildPlan();
        plan.strategy = readStrategy(sw);
        /* 批次八十六（M9-F13 逐节点策略覆盖）：把逐条预览里改过的单行策略写回本次 plan，
           后续 splitPlans 会按单行策略分批写入（全局策略仍只作默认值）。 */
        try { if (typeof window.ZF_B86_APPLY_PLAN_OVERRIDES === 'function') window.ZF_B86_APPLY_PLAN_OVERRIDES(plan); } catch (e) { console.error(e); }
        /* BUG-088 同口径：预览里勾了「入箱」的行不写节点，改判进待确认 */
        var inboxOps = (plan.nodeOps || []).filter(function (o) { return !!o.toInbox; });
        if (inboxOps.length) {
          plan.newPending = (plan.newPending || []).concat(inboxOps.map(function (o) {
            return { text: (o.number ? o.number + ' ' : '') + (o.title || ''), reason: '预览时改判入箱' };
          }));
          plan.nodeOps = (plan.nodeOps || []).filter(function (o) { return !o.toInbox; });
        }
        var confs = (plan.conflictOps || []).slice();
        var unresolved = confs.filter(function (c) { return !c.choice; });
        /* 冲突闸门（持久横幅版）：还有没指定落点的行 → 明确提示 + 显式确认按钮，无静默过期 */
        if (unresolved.length && !bypassGate) {
          var otherRows = (plan.nodeOps || []).length;
          gateShow(unresolved.length, otherRows);
          dangerZone(true);
          toast(otherRows
            ? ('还有 ' + unresolved.length + ' 条「匹配键冲突」未指定落点：本次不写入这些行，确认后只导入其余 ' + otherRows + ' 行')
            : ('还有 ' + unresolved.length + ' 条「匹配键冲突」未指定落点：这些行本次都不会写入'));
          return;
        }
        /* 已指定落点的冲突行按用户选择落库，并带 confirmed:true 让服务端放行这一条 */
        confs.forEach(function (c) {
          if (!c.choice) return;
          c.mode = 'update'; c.targetId = c.choice; c.confirmed = true;
          plan.nodeOps.push(c);
        });
        plan.conflictOps = unresolved;
        busy = true;
        stepperTo(3);
        var cbtn = q('#confirmImportBtn');
        if (cbtn) { cbtn.disabled = true; cbtn.setAttribute('aria-busy', 'true'); }
        dangerZone(true);
        var release = function () {
          busy = false;
          if (cbtn) { cbtn.disabled = false; cbtn.removeAttribute('aria-busy'); }
          dangerZone(false);
        };
        var subs = splitPlans(plan);
        var batchIds = [], skippedN = 0, conflictN = 0;
        var chain = Promise.resolve();
        subs.forEach(function (sb) {
          chain = chain.then(function () {
            sb.plan.strategy = sb.strategy;
            return dapi().applyImport(sb.plan, sw.bookmark).then(function (r) {
              batchIds.push(r && (r.batchId || r.batch));
              var tv = (sb.plan && sb.plan.templateVersion) || '';
              if (tv && r && (r.batchId || r.batch)) {
                dapi().batchSetTemplate(r.batchId || r.batch, tv).catch(function () { /* 模板版本未写入批次不阻断 */ });
              }
              skippedN += (r && r.skipped) || 0;
              conflictN += (r && r.conflicts && r.conflicts.length) || 0;
            });
          });
        });
        chain.then(function () {
          mirror.consumed = true;
          stepperTo(4);
          toast('导入完成：批次 ' + batchIds.map(function (x) { return String(x || '').slice(0, 8); }).join(' / ') + '，可按批次撤销');
          if (sw.found && sw.snapshot) {
            dapi().createVersion('自动快照（导入后）', false).then(function () {
              toast('已按开关生成导入后进度快照');
            }).catch(function () { toast('导入后进度快照未生成（接口未就绪）'); });
          }
          receiptShow(plan, batchIds, skippedN, conflictN, subs.length, sw);
          var it = q('#importText'); if (it) it.value = '';
        }).then(function () {
          return api().refresh();
        }).catch(function (e) {
          stepperTo(2);
          failToast('导入失败', e);
        }).then(release, release);
      }

      function onConfirmImport(e) {
        /* 非本面板或解析失败/无镜像 → 放行 native（它有自己的 lastPlan/提示路径） */
        var st = q('#zfPreviewStamp');
        var stampOK = !!(st && st.dataset && st.dataset.state === 'ok');
        if (!stampOK || !mirror) return; // 放行
        e.stopPropagation();
        e.preventDefault();
        if (busy) { toast('正在导入，请稍候'); return; }
        if (mirror.consumed) { toast('本次预览已完成写入，如需再次导入请重新生成预览'); return; }
        var cur = q('#importText');
        var curText = cur ? String(cur.value || '') : '';
        if (curText.trim() !== mirror.text.trim()) {
          toast('文本已修改：请重新点「生成导入预览」后再确认写入');
          return;
        }
        doImportWrite(false);
      }

      function onCancelImport() {
        /* 放行 native 取消逻辑，本模块只清理自管 UI/状态 */
        gateClear();
        dangerZone(false);
        if (mirror) mirror.consumed = true;
        busy = false;
      }

      /* ================= 第二部分：BUG-185 · 备份导出（fn_backup_full） ================= */
      function onBackupNow(e) {
        e.stopPropagation();
        e.preventDefault();
        var btn = q('#backupNowBtn');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.classList.add('busy'); }
        dapi().backupFull('界面手动导出').then(function (r) {
          /* fn_backup_full 返回 {at, bytes, rings, payload, manifest, versionId, backupHash, restorable, maskedBlocks} 整包 */
          if (!r || !r.manifest || !r.payload) throw new Error('备份响应结构不完整（缺 manifest/payload）');
          /* 客户端注入模型版本号（库侧 manifest 暂未直带 schema_version，见交付评论 SQL 缺口声明） */
          var sv = (api().D.stats && api().D.stats.schemaVersion) || '';
          if (sv && r.manifest.schemaVersion == null) r.manifest.schemaVersion = sv;
          var stamp = new Date().toISOString().replace(/[:.]/g, '-');
          var blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'zhifan-backup-full-' + stamp + '.json';
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
          return api().refresh().then(function () {
            toast('完整备份已导出（含清单与附件记录，共 ' + (r.manifest.tables || []).length + ' 表）');
          });
        }).catch(function (err) {
          if (isMissingFn(err)) {
            toast('完整备份未就绪：请先在数据库执行备份清单补丁（fn_backup_full），暂不提供旧版无清单备份');
          } else {
            failToast('备份失败', err);
          }
        }).then(function () {
          if (btn) { btn.disabled = false; btn.classList.remove('busy'); }
        });
      }

      /* ================= 第三部分：BUG-185 · 恢复预检（清单校验 + 四栏） ================= */
      var CMP_TABLES = ['modules', 'nodes', 'blocks', 'relations', 'materials', 'pending_items'];

      function resultBox() {
        var panel = q('[data-tab-panel-id="backup"]');
        var note = q('#zfB84RestoreNote');
        if (!note && panel) {
          note = document.createElement('div');
          note.id = 'zfB84RestoreNote';
          note.style.cssText = 'font-size:12px;line-height:1.7;margin:0 0 10px;';
          var btn = q('#restorePreviewBtn', panel);
          if (btn) btn.insertAdjacentElement('beforebegin', note);
          else panel.appendChild(note);
        }
        return {
          nums: qa('[data-tab-panel-id="backup"] .side-effect .preview-metric strong'),
          note: note
        };
      }
      function setResult(add, overwrite, skip, issues, issueLines, extraNote) {
        var bx = resultBox();
        if (bx.nums.length >= 4) {
          bx.nums[0].textContent = String(add);
          bx.nums[1].textContent = String(overwrite);
          bx.nums[2].textContent = String(skip);
          bx.nums[3].textContent = String(issues);
        }
        if (bx.note) {
          var html = '';
          if (issueLines && issueLines.length) {
            html += '<div style="color:#b42318;margin:6px 0;">' + issueLines.map(function (l) { return '✗ ' + esc(l); }).join('<br>') + '</div>';
          }
          if (extraNote) html += '<div class="muted">' + esc(extraNote) + '</div>';
          bx.note.innerHTML = html;
        }
      }

      function currentIds() {
        var D = api().D;
        var sets = {};
        sets.modules = {};
        (D.modules || []).forEach(function (m) { sets.modules[m.module_id || m.id] = 1; });
        sets.nodes = {};
        (D.nodes || []).forEach(function (n) { sets.nodes[n.id] = 1; });
        sets.blocks = {};
        Object.keys(D.blocks || {}).forEach(function (k) {
          (D.blocks[k] || []).forEach(function (b) { if (b && b.id) sets.blocks[b.id] = 1; });
        });
        sets.relations = {};
        (D.relations || []).forEach(function (r) { sets.relations[r.id] = 1; });
        sets.materials = {};
        (D.materials || []).forEach(function (m) { if (m && m.id) sets.materials[m.id] = 1; });
        sets.pending_items = {};
        (D.pending || []).forEach(function (p) { if (p && p.id) sets.pending_items[p.id] = 1; });
        return sets;
      }

      function verifyBackup(pkg) {
        var issues = [];
        /* 0) 结构 */
        if (!pkg || typeof pkg !== 'object') {
          issues.push('备份包不是合法 JSON 对象');
          return Promise.resolve({ ok: false, issues: issues });
        }
        if (!pkg.manifest && pkg.payload) {
          issues.push('旧版备份包：不含清单（manifest），无法校验完整性，已拒绝预检。请使用带清单的完整备份重新导出');
          return Promise.resolve({ ok: false, issues: issues });
        }
        if (!pkg.manifest) issues.push('缺少 manifest（包根清单）');
        if (!pkg.payload) issues.push('缺少 payload（数据主体）');
        if (issues.length) return Promise.resolve({ ok: false, issues: issues });
        var mf = pkg.manifest, pl = pkg.payload;
        /* 1) schema 标识 */
        if (mf.schema !== 'zf.backup/1') issues.push('清单 schema 不符：期望 zf.backup/1，实际 ' + String(mf.schema == null ? '（空）' : mf.schema));
        /* 2) 模型版本号（验收⑤：与库内同值——不符仅警告不拒绝） */
        var warns = [];
        var sv = (api().D.stats && api().D.stats.schemaVersion) || null;
        if (mf.schemaVersion != null && sv != null && String(mf.schemaVersion) !== String(sv)) {
          warns.push('模型版本号不一致：包内 ' + mf.schemaVersion + ' / 库内 ' + sv + '（仅提示，不阻断）');
        }
        if (!Array.isArray(mf.tables) || !mf.tables.length) issues.push('清单缺少逐表条目（tables）');
        /* 3) 附件清单一致性（验收②：删掉一个附件即不符） */
        var att = mf.attachments;
        if (att) {
          if (typeof att.count === 'number' && Array.isArray(att.list) && att.count !== att.list.length) {
            issues.push('附件清单条数不符：count=' + att.count + '，实际记录 ' + att.list.length + ' 条');
          }
          (att.list || []).forEach(function (a, i) {
            if (!a || typeof a !== 'object') { issues.push('附件记录 #' + (i + 1) + ' 不是对象'); return; }
            if (!a.id) issues.push('附件记录 #' + (i + 1) + ' 缺 id');
            if (!/^[0-9a-f]{64}$/i.test(String(a.sha256 || ''))) issues.push('附件「' + (a.title || a.id || ('#' + (i + 1))) + '」sha256 缺失或格式不符');
            if (a.duplicateOf && !(att.list || []).some(function (b) { return b && b.id === a.duplicateOf; })) {
              issues.push('附件「' + (a.title || a.id || ('#' + (i + 1))) + '」duplicateOf 指向不存在的记录');
            }
          });
        }
        /* 4) 逐表对账（rows/bytes/sha256 复算）+ 反向检查 + 整包 payloadSha256 */
        var chain = Promise.resolve();
        var tables = Array.isArray(mf.tables) ? mf.tables : [];
        var listed = {};
        tables.forEach(function (t) {
          if (!t || !t.table) { issues.push('清单存在缺表名的条目'); return; }
          listed[t.table] = t;
          if (!(t.table in pl)) { issues.push('清单登记的表「' + t.table + '」在 payload 中不存在'); return; }
          var rows = pl[t.table];
          if (!Array.isArray(rows)) { issues.push('payload.' + t.table + ' 不是数组'); return; }
          if (t.rows != null && t.rows !== rows.length) {
            issues.push('表「' + t.table + '」条数不符：清单 ' + t.rows + '，实际 ' + rows.length);
          }
          chain = chain.then(function () {
            var text = pgText(rows);
            return sha256Hex(text).then(function (hex) {
              var bytes = utf8Bytes(text);
              if (t.bytes != null && t.bytes !== bytes) {
                issues.push('表「' + t.table + '」字节数不符：清单 ' + t.bytes + '，复算 ' + bytes);
              }
              if (t.sha256 && t.sha256.toLowerCase() !== hex) {
                issues.push('表「' + t.table + '」哈希不符：内容已被篡改或清单损坏（清单 ' + String(t.sha256).slice(0, 12) + '… / 复算 ' + hex.slice(0, 12) + '…）');
              }
            });
          });
        });
        Object.keys(pl).forEach(function (k) {
          if (!listed[k]) issues.push('payload 包含清单未登记的表「' + k + '」');
        });
        chain = chain.then(function () {
          if (mf.payloadSha256) {
            var all = pgText(pl);
            return sha256Hex(all).then(function (hex) {
              if (mf.payloadSha256.toLowerCase() !== hex) {
                issues.push('整包哈希不符：payload 已被篡改（payloadSha256 对不上）');
              }
            });
          }
          return null;
        });
        return chain.then(function () {
          return { ok: issues.length === 0, issues: issues, warns: warns, manifest: mf, payload: pl };
        });
      }

      function countChanges(payload) {
        var sets = currentIds();
        var add = 0, overwrite = 0, notWired = [];
        CMP_TABLES.forEach(function (t) {
          var rows = Array.isArray(payload[t]) ? payload[t] : [];
          rows.forEach(function (r) {
            if (r && r.id && sets[t] && sets[t][r.id]) overwrite++;
            else add++;
          });
        });
        Object.keys(payload).forEach(function (t) {
          if (CMP_TABLES.indexOf(t) < 0 && Array.isArray(payload[t]) && payload[t].length) {
            notWired.push(t + ' ' + payload[t].length + ' 行');
          }
        });
        return { add: add, overwrite: overwrite, notWired: notWired };
      }

      function onRestoreFile(file) {
        var reader = new FileReader();
        reader.onerror = function () { toast('备份包读取失败'); };
        reader.onload = function () {
          var text = String(reader.result || '');
          if (!text.trim()) { toast('备份包为空'); setResult(0, 0, 0, 1, ['备份包为空文件']); return; }
          var pkg;
          try { pkg = JSON.parse(text); }
          catch (err) {
            setResult(0, 0, 0, 1, ['备份包不是合法 JSON：' + (err && err.message ? err.message : '解析失败')]);
            toast('恢复预检未通过：备份包不是合法 JSON');
            return;
          }
          verifyBackup(pkg).then(function (vr) {
            if (!vr.ok) {
              setResult(0, 0, 0, vr.issues.length, vr.issues, '校验未通过，已拒绝恢复，库内零写入');
              toast('恢复预检未通过：' + vr.issues.length + ' 项不符，库内未写入');
              return;
            }
            var c = countChanges(vr.payload);
            var extra = '校验通过（manifest 清单逐项对账一致）。新增/覆盖按 id 对比当前库得出；跳过 0（预检阶段不落库）。';
            if (c.notWired.length) extra += ' 未接入对比的表：' + c.notWired.join('、') + '。';
            if (vr.warns && vr.warns.length) extra += ' 提示：' + vr.warns.join('；');
            extra += ' 恢复写库接口未开放，本次仅预检，库内零写入。';
            setResult(c.add, c.overwrite, 0, 0, null, extra);
            toast('恢复预检通过：新增 ' + c.add + ' / 覆盖 ' + c.overwrite + '（未写入）');
          }).catch(function (err) {
            setResult(0, 0, 0, 1, ['预检过程异常：' + (err && err.message ? err.message : '未知错误')]);
            toast('恢复预检失败：' + (err && err.message ? err.message : '未知错误'));
          });
        };
        reader.readAsText(file);
      }

      function onRestorePreview(e) {
        e.stopPropagation();
        e.preventDefault();
        var inp = q('#zfB84RestoreFile');
        if (!inp) {
          inp = document.createElement('input');
          inp.type = 'file';
          inp.id = 'zfB84RestoreFile';
          inp.accept = '.json,application/json';
          inp.style.display = 'none';
          document.body.appendChild(inp);
          inp.addEventListener('change', function () {
            var f = inp.files && inp.files[0];
            if (f) onRestoreFile(f);
            inp.value = '';
          });
        }
        inp.click();
      }

      /* ================= 接线 ================= */
      window.addEventListener('click', function (e) {
        var t = e.target && e.target.closest ? e.target.closest('#confirmImportBtn') : null;
        if (t) { onConfirmImport(e); return; }
        var c = e.target && e.target.closest ? e.target.closest('#cancelImportBtn') : null;
        if (c) { onCancelImport(); return; } /* 放行 native */
        var bk = e.target && e.target.closest ? e.target.closest('#backupNowBtn') : null;
        if (bk) { onBackupNow(e); return; }
        var rs = e.target && e.target.closest ? e.target.closest('#restorePreviewBtn') : null;
        if (rs) { onRestorePreview(e); return; }
      }, true);

      ZM.on('afterWrite', function () {
        /* 任意写操作后镜像作废（数据来源已变）；已消费的镜像保留（防双写提示用） */
        if (mirror && !mirror.consumed) { mirror = null; gateClear(); }
      });

      window.ZF_B84 = {
        version: 'b84',
        pgText: pgText,
        sha256Hex: sha256Hex,
        rebuildPlan: function () { return mirror ? rebuildPlan() : null; },
        verifyBackup: verifyBackup,
        mirror: function () { return mirror ? { text: mirror.text.slice(0, 40), consumed: mirror.consumed } : null; }
      };
    }
  });
})();
