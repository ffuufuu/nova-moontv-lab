#!/usr/bin/env python3
# Nova 影库 · VPS kvrocks -> Cloudflare D1 自动同步
#
# 用法:
#   python3 scripts/d1-sync.py                  # 导出并发送
#   python3 scripts/d1-sync.py --dry-run        # 只导出不发送
#
# 配置写在 /opt/.d1-sync.env（用 scripts/d1-sync.sh --setup 生成）:
#   CF_API_TOKEN=...
#   CF_ACCOUNT_ID=...
#   D1_DATABASE_ID=...
import glob, json, os, subprocess, sys, time, urllib.error, urllib.request

DIR = os.path.dirname(os.path.abspath(__file__))
ENV = os.environ.get("D1_SYNC_ENV", "/opt/.d1-sync.env")
LOG = os.environ.get("D1_SYNC_LOG", "/var/log/moontv-d1-sync.log")
API = "https://api.cloudflare.com/client/v4/accounts/{acc}/d1/database/{db}/query"
BACKUP_DIR = os.environ.get("D1_SYNC_BACKUP_DIR", "/opt/backup/moontv")


def log(msg):
    line = time.strftime("%F %T") + " " + msg
    print(line, flush=True)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_env():
    d = {}
    if os.path.exists(ENV):
        for line in open(ENV, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            d[k.strip()] = v.strip().strip('"').strip("'")
    return d


def pre_statements():
    """表结构兜底。重复执行会报 duplicate column / already exists，忽略即可。"""
    return [
        "ALTER TABLE play_records ADD COLUMN new_episodes INTEGER",
        "ALTER TABLE play_records ADD COLUMN is_anime INTEGER DEFAULT 0",
        "ALTER TABLE play_records ADD COLUMN is_duanju INTEGER DEFAULT 0",
        "ALTER TABLE play_records ADD COLUMN line TEXT",
        "ALTER TABLE favorites ADD COLUMN is_invalid INTEGER DEFAULT 0",
        "CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, role TEXT NOT NULL, banned INTEGER DEFAULT 0, tags TEXT, oidc_sub TEXT, enabled_apis TEXT, created_at INTEGER NOT NULL, playrecord_migrated INTEGER DEFAULT 0, favorite_migrated INTEGER DEFAULT 0, skip_migrated INTEGER DEFAULT 0, last_movie_request_time INTEGER, email TEXT, email_notifications INTEGER DEFAULT 1)",
        "CREATE TABLE IF NOT EXISTS play_records (username TEXT NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL, source_name TEXT NOT NULL, cover TEXT, year TEXT, episode_index INTEGER NOT NULL, total_episodes INTEGER NOT NULL, play_time INTEGER NOT NULL, total_time INTEGER NOT NULL, save_time INTEGER NOT NULL, search_title TEXT, PRIMARY KEY (username, key))",
        "CREATE TABLE IF NOT EXISTS search_history (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, keyword TEXT NOT NULL, timestamp INTEGER NOT NULL, UNIQUE(username, keyword))",
        "CREATE TABLE IF NOT EXISTS skip_configs (username TEXT NOT NULL, key TEXT NOT NULL, enable INTEGER NOT NULL DEFAULT 1, intro_time INTEGER NOT NULL DEFAULT 0, outro_time INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (username, key))",
    ]


def call(r, sql):
    body = json.dumps({"sql": sql}).encode()
    req = urllib.request.Request(
        r["url"], data=body, method="POST",
        headers={"Authorization": "Bearer " + r["tok"], "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode())


def main():
    dry = "--dry-run" in sys.argv

    out = subprocess.run(
        ["bash", os.path.join(DIR, "d1-export.sh"), os.path.join(BACKUP_DIR, "d1-seed-manual.sql")],
        capture_output=True, text=True,
    )
    if out.returncode != 0:
        log("导出失败: " + (out.stderr or out.stdout)[-500:])
        return 2
    files = sorted(glob.glob(os.path.join(BACKUP_DIR, "d1-seed-*.sql")))
    if not files:
        log("没找到导出的 SQL")
        return 2
    path = files[-1]
    sql_text = open(path, encoding="utf-8").read()

    stmts = []
    for line in sql_text.splitlines():
        line = line.strip()
        if line and not line.startswith("--") and line.endswith(";"):
            stmts.append(line[:-1])

    log("导出 %s: %d 条语句" % (os.path.basename(path), len(stmts)))
    if dry:
        log("dry-run：不发送")
        return 0

    env = load_env()
    tok = env.get("CF_API_TOKEN")
    acc = env.get("CF_ACCOUNT_ID")
    db = env.get("D1_DATABASE_ID")
    if not (tok and acc and db):
        log("缺少配置，先跑 bash scripts/d1-sync.sh --setup")
        return 3

    r = {"tok": tok, "url": API.format(acc=acc, db=db)}
    ok = skip = fail = 0
    errs = []

    for sql in pre_statements():
        try:
            res = call(r, sql)
            if res.get("success"):
                ok += 1
            else:
                skip += 1  # 列/表已存在
        except Exception:
            skip += 1

    for i, sql in enumerate(stmts, 1):
        try:
            res = call(r, sql)
            if res.get("success"):
                ok += 1
            else:
                fail += 1
                if len(errs) < 10:
                    errs.append(str(res.get("errors"))[:180] + " | " + sql[:80])
        except urllib.error.HTTPError as e:
            fail += 1
            body = e.read().decode("utf-8", "replace")[:180]
            if len(errs) < 10:
                errs.append("HTTP %d %s | %s" % (e.code, body, sql[:80]))
        except Exception as e:
            fail += 1
            if len(errs) < 10:
                errs.append(repr(e)[:180] + " | " + sql[:80])
        if i % 100 == 0:
            log("进度 %d/%d 成功 %d 失败 %d" % (i, len(stmts), ok, fail))

    log("完成：成功 %d，失败 %d，结构兜底跳过 %d" % (ok, fail, skip))
    for e in errs:
        log("  x " + e)
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
