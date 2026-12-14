#!/usr/bin/env bash
# 批次262 部署健康核验（并行版）：单次 HEAD 合并取 http 码 + content-length
set -u
cd "$(dirname "$0")/.."
BASE="https://mumu-work.github.io/personal-kb/"
check_one() {
  f="$1"
  local_b=$(wc -c < "$f")
  hdr=$(curl -sI --max-time 20 "${BASE}${f}")
  code=$(echo "$hdr" | head -1 | tr -dc '0-9' | tail -c 3)
  len=$(echo "$hdr" | grep -i '^content-length' | tr -dc '0-9')
  if [ -z "$len" ]; then
    echo "MISS|$f|http=$code"
  elif [ "$len" != "$local_b" ]; then
    echo "DIFF|$f|local=${local_b} online=${len} http=$code"
  else
    echo "OK|$f|${local_b}"
  fi
}
export -f check_one; export BASE
xargs -P 8 -I{} bash -c 'check_one "$@"' _ {} < /tmp/site_files.txt > /tmp/b262_verify.txt
sort /tmp/b262_verify.txt > /tmp/b262_verify_sorted.txt
echo "OK=$(grep -c '^OK|' /tmp/b262_verify.txt) DIFF=$(grep -c '^DIFF|' /tmp/b262_verify.txt) MISS=$(grep -c '^MISS|' /tmp/b262_verify.txt) total=$(wc -l < /tmp/site_files.txt)"
echo "---- 异常明细 ----"; grep -v '^OK|' /tmp/b262_verify_sorted.txt || echo "(全部一致)"
