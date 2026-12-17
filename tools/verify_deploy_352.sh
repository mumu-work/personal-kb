#!/usr/bin/env bash
# 批352 部署健康核验：全量改动文件 线上 content-length/sha256 对仓库 HEAD 字节
set -uo pipefail
REPO="/home/gem/.aily/workdir/task_7720147661097012429/repo"
OUT="/tmp/b352/deploy_check"
mkdir -p "$OUT"
cd "$REPO"
FILES="app/app.js app/mod-b205.js app/mod-b352.js app/mod-it18.js app/mod-m6x.js docs/DEV_HANDBOOK.md tools/live_probe_b352.cjs tools/dbg_b352_deliv.cjs tools/probe_b352_cp6.cjs tools/probe_b352_jump.cjs tools/verify_deploy_352.sh"
BASE="https://mumu-work.github.io/personal-kb"
FAIL=0
printf "%-28s %10s %10s %8s  %s\n" FILE REPO_LEN ONLINE_LEN SHA RESULT
for f in $FILES; do
  safe=$(echo "$f" | tr '/' '_')
  repo_len=$(git show HEAD:"$f" | wc -c | tr -d ' ')
  repo_sha=$(git show HEAD:"$f" | sha256sum | cut -d' ' -f1)
  meta=$(curl -sS -H 'Accept-Encoding: identity' --max-time 90 -D - -o "$OUT/$safe" -w '%{http_code} %{size_download}' "$BASE/$f" 2>/dev/null)
  code=$(echo "$meta" | tail -1 | cut -d' ' -f1)
  dlen=$(echo "$meta" | tail -1 | cut -d' ' -f2)
  if [ "$code" != "200" ]; then
    printf "%-28s %10s %10s %8s  HTTP_%s\n" "$f" "$repo_len" "$dlen" "-" "$code"
    FAIL=1; continue
  fi
  on_sha=$(sha256sum "$OUT/$safe" | cut -d' ' -f1)
  if [ "$on_sha" = "$repo_sha" ]; then res="MATCH"; else res="MISMATCH"; FAIL=1; fi
  printf "%-28s %10s %10s %8s  %s\n" "$f" "$repo_len" "$dlen" "$res" "$on_sha"
done
echo "DEPLOY_CHECK_FAIL=$FAIL"
exit $FAIL
