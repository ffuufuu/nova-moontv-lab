#!/bin/bash
# Nova 影库 · Cloudflare D1 自动同步入口
#
# 首次配置（交互式填 Token / Account ID / Database ID，并写入每日定时任务）:
#   bash scripts/d1-sync.sh --setup
#
# 之后手动同步:
#   bash scripts/d1-sync.sh
#
# 只导出不发送:
#   python3 scripts/d1-sync.py --dry-run
set -uo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${D1_SYNC_ENV:-/opt/.d1-sync.env}"

if [ "${1:-}" = "--setup" ]; then
  echo "=== 初始化 Cloudflare D1 自动同步 ==="
  echo "三个值都在 Cloudflare 后台取，粘贴后回车。"
  read -r -p "1) CLOUDFLARE_API_TOKEN: " TOK
  read -r -p "2) CLOUDFLARE_ACCOUNT_ID: " ACC
  read -r -p "3) D1_DATABASE_ID（D1 概览页的 Database ID）: " DID

  umask 077
  printf 'CF_API_TOKEN=%s\nCF_ACCOUNT_ID=%s\nD1_DATABASE_ID=%s\n' "$TOK" "$ACC" "$DID" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "已写入 $ENV_FILE"

  CRON="45 4 * * * /bin/bash $DIR/d1-sync.sh >/dev/null 2>&1"
  ( crontab -l 2>/dev/null | grep -v 'd1-sync' ; echo "$CRON" ) | crontab -
  echo "已加入定时任务：每天 04:45 自动同步"

  echo ""
  echo "=== 开始首次同步（约 1 分钟）==="
  exec python3 "$DIR/d1-sync.py"
fi

exec python3 "$DIR/d1-sync.py" "$@"
