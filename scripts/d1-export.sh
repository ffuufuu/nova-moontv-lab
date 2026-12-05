#!/bin/bash
# Nova 影库 · 从 VPS kvrocks 导出可直接灌进 Cloudflare D1 的 SQL
#
# 用法:
#   bash scripts/d1-export.sh                    # 默认写到 /opt/backup/moontv/d1-seed-<时间>.sql
#   bash scripts/d1-export.sh /tmp/seed.sql      # 指定输出路径
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-/opt/backup/moontv/d1-seed-$(date +%F-%H%M).sql}"
mkdir -p "$(dirname "$OUT")"

python3 "$DIR/d1-export.py" "$OUT"

# 顺手清理 30 天前的导出
find "$(dirname "$OUT")" -name 'd1-seed-*.sql' -mtime +30 -delete 2>/dev/null || true
