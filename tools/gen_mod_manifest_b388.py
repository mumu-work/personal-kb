#!/usr/bin/env python3
"""批388：多通道预热清单生成器（tools/gen_mod_manifest_b388.py）

[是什么] 扫描 app/app.js 的 ZF_MOD_FILES 注册表，连同 app.js 本体与
         app/mod-project.js，逐文件计算 字节数 + sha256，写出
         app/mod-manifest-b388.json（boot-b388.js 的同域清单）。
[何时必须重跑] 任何提交改动了 app/app.js、app/mod-*.js、app/mod-project.js
         的内容或 ZF_MOD_FILES 清单之后（集成部署批合并后必跑一次）。
         失配后果是安全的：boot 校验不过会自动降级同域拉取，只是失去加速。
[用法] python3 tools/gen_mod_manifest_b388.py [--stamp <commit>]   （在仓库根执行）
[部署两步法] 清单内 commit 戳是 jsDelivr 钉版通道的取数版本。推送 main 后新
         commit 才存在，而清单在推送前生成——故部署批流程固定为：
         ① 合入本批、跑本生成器（stamp=推送前 HEAD）→ 推送得 commit X；
         ② 立即 `python3 tools/gen_mod_manifest_b388.py --stamp X` 重打戳
            （仅 commit 行变化）→ 再推一个戳订正小提交。
         漏第②步的后果仍安全：app.js 在钉版通道失配 → 回退同源通道（~20s），
         其余未变模块不受影响；但每冷启动白白多等 app.js 一路，务必补上。
"""
import hashlib, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'app')
MANIFEST = os.path.join(APP, 'mod-manifest-b388.json')


def main():
    appjs = open(os.path.join(APP, 'app.js'), encoding='utf-8').read()
    m = re.search(r'var ZF_MOD_FILES = \[(.*?)\];', appjs, re.S)
    if not m:
        print('FATAL: ZF_MOD_FILES not found in app/app.js'); sys.exit(1)
    body = m.group(1)
    body = re.sub(r'/\*.*?\*/', '', body, flags=re.S)   # 剥块注释（注释里含 'filter' 等引号词）
    body = re.sub(r'//[^\n]*', '', body)                 # 剥行注释
    mods = re.findall(r"'([A-Za-z0-9_]+)'", body)
    files = ['app/app.js'] + ['app/mod-%s.js' % n for n in mods] + ['app/mod-project.js']
    out = {}
    missing = []
    for rel in files:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            missing.append(rel)
            continue
        raw = open(p, 'rb').read()
        out[rel] = {'s': len(raw), 'h': hashlib.sha256(raw).hexdigest()}
    if missing:
        print('FATAL: files in ZF_MOD_FILES but missing on disk: %s' % missing)
        sys.exit(1)
    stamp = None
    if '--stamp' in sys.argv:
        i = sys.argv.index('--stamp')
        if i + 1 < len(sys.argv):
            stamp = sys.argv[i + 1].strip()
    if stamp:
        commit = stamp
    else:
        try:
            commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT).decode().strip()
        except Exception:
            commit = ''
    repo = 'mumu-work/personal-kb'
    if '--repo' in sys.argv:
        i = sys.argv.index('--repo')
        if i + 1 < len(sys.argv):
            repo = sys.argv[i + 1].strip()
    manifest = {
        'v': 1,
        'batch': 'b388',
        'commit': commit,
        'repo': repo,
        'mods': ['app/mod-%s.js' % n for n in mods],
        'files': out,
    }
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1, sort_keys=False)
        f.write('\n')
    print('OK %d files (app.js + %d mods + mod-project) -> %s' % (len(out), len(mods), os.path.relpath(MANIFEST, ROOT)))
    print('commit=%s' % commit)


if __name__ == '__main__':
    main()
