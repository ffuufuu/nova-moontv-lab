#!/usr/bin/env python3
# Nova 影库 · 从 VPS 的 kvrocks 导出一份可直接灌进 Cloudflare D1 的 SQL
#
# 用法:
#   python3 scripts/d1-export.py                      # 输出到 stdout
#   python3 scripts/d1-export.py /path/to/seed.sql     # 输出到文件
#
# 环境变量:
#   KV_CONTAINER   kvrocks 容器名，默认 moontv-kvrocks
#   KV_PORT        kvrocks 端口，默认 6666
import json, os, subprocess, sys, time

CONTAINER = os.environ.get("KV_CONTAINER", "moontv-kvrocks")
PORT = os.environ.get("KV_PORT", "6666")
R = ["docker", "exec", CONTAINER, "redis-cli", "-p", PORT, "--raw"]


def rc(*args):
    out = subprocess.run(R + list(args), capture_output=True, text=True)
    if out.returncode != 0:
        sys.stderr.write(out.stderr)
    return out.stdout


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(int(v))
    return "'" + str(v).replace("'", "''") + "'"


def num(v, default=0):
    try:
        return int(float(v))
    except Exception:
        return default


def main():
    users = [u for u in rc("ZRANGE", "user:list", "0", "-1").split("\n") if u.strip()]
    recs, shs, sks, infos = [], [], [], {}
    for u in users:
        h = rc("HGETALL", "user:%s:info" % u).split("\n")
        infos[u] = {h[i]: h[i + 1] for i in range(0, len(h) - 1, 2)}

        h = rc("HGETALL", "u:%s:pr" % u).split("\n")
        for i in range(0, len(h) - 1, 2):
            if not h[i].strip():
                continue
            try:
                rec = json.loads(h[i + 1])
            except Exception:
                continue
            recs.append((u, h[i], rec))

        for kw in [x for x in rc("LRANGE", "u:%s:sh" % u, "0", "-1").split("\n") if x.strip()]:
            shs.append((u, kw))

        if rc("TYPE", "u:%s:skip" % u).strip() == "hash":
            h = rc("HGETALL", "u:%s:skip" % u).split("\n")
            for i in range(0, len(h) - 1, 2):
                if h[i].strip():
                    sks.append((u, h[i], h[i + 1]))

    L = [
        "-- Nova 影库 · D1 数据灌入脚本",
        "-- 生成时间：%s（来源 VPS kvrocks）" % time.strftime("%Y-%m-%d %H:%M:%S"),
        "-- 用户 %d / 播放记录 %d / 搜索历史 %d / 片头片尾 %d"
        % (len(users), len(recs), len(shs), len(sks)),
        "-- 幂等：可重复执行，不会产生重复数据",
        "-- 顺序不能改：四张明细表都有指向 users 的外键，D1 强制外键",
        "",
        "-- ===== 1. 用户 =====",
    ]
    for u in users:
        info = infos[u]
        role = info.get("role", "user")
        if role not in ("owner", "admin", "user"):
            role = "user"
        banned = 1 if str(info.get("banned", "")).lower() == "true" else 0
        L.append(
            "INSERT OR IGNORE INTO users (username,password_hash,role,banned,created_at,"
            "playrecord_migrated,favorite_migrated,skip_migrated) VALUES (%s,%s,%s,%d,%d,1,1,1);"
            % (q(u), q(info.get("password", "")), q(role), banned, num(info.get("created_at")))
        )

    L += ["", "-- ===== 2. 播放记录 ====="]
    for u, key, rec in recs:
        L.append(
            "INSERT OR REPLACE INTO play_records (username,key,title,source_name,cover,year,"
            "episode_index,total_episodes,play_time,total_time,save_time,search_title,"
            "new_episodes,is_anime,is_duanju,line) VALUES (%s);"
            % ",".join([
                q(u), q(key), q(rec.get("title", "")), q(rec.get("source_name", "")),
                q(rec.get("cover", "")), q(rec.get("year", "")),
                str(num(rec.get("index"), 1)), str(num(rec.get("total_episodes"), 1)),
                str(num(rec.get("play_time"))), str(num(rec.get("total_time"))),
                str(num(rec.get("save_time"), int(time.time() * 1000))),
                q(rec.get("search_title", "")),
                q(rec.get("new_episodes")) if rec.get("new_episodes") is not None else "NULL",
                "1" if rec.get("is_anime") else "0",
                ("1" if rec.get("is_duanju") else "0") if rec.get("is_duanju") is not None else "NULL",
                q(rec.get("line")) if rec.get("line") else "NULL",
            ])
        )

    L += ["", "-- ===== 3. 搜索历史 ====="]
    for i, (u, kw) in enumerate(shs):
        L.append(
            "INSERT OR IGNORE INTO search_history (username,keyword,timestamp) VALUES (%s,%s,%d);"
            % (q(u), q(kw), int(time.time() * 1000) - i * 1000)
        )

    L += ["", "-- ===== 4. 片头片尾 ====="]
    for u, key, raw in sks:
        try:
            v = json.loads(raw)
        except Exception:
            continue
        L.append(
            "INSERT OR REPLACE INTO skip_configs (username,key,enable,intro_time,outro_time) "
            "VALUES (%s,%s,%d,%d,%d);"
            % (q(u), q(key), 1 if v.get("enable", True) else 0,
               num(v.get("intro_time")), num(v.get("outro_time")))
        )

    body = "\n".join(L) + "\n"
    if len(sys.argv) > 1:
        open(sys.argv[1], "w", encoding="utf-8").write(body)
        print("OK %s  users=%d records=%d sh=%d skip=%d  %d bytes"
              % (sys.argv[1], len(users), len(recs), len(shs), len(sks), len(body)))
    else:
        sys.stdout.write(body)


if __name__ == "__main__":
    main()
