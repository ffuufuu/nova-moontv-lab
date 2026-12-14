/* eslint-disable no-console, @typescript-eslint/no-explicit-any, @typescript-eslint/no-var-requires */

/**
 * 站内共享弹幕池
 *
 * 第三方弹幕源（爱优腾芒等）只能读，不能写。用户自己发的弹幕存这里，
 * 按「站点剧集」维度聚合：同一个 source + id + 集数，所有人共享一份。
 */

import type { DatabaseAdapter } from '../d1-adapter';
import { buildEpisodeKey } from './episode-key';

export { buildEpisodeKey };

export interface DanmakuPoolPost {
  id: string;
  content: string;
  time: number;
  color: number;
  mode: number;
  username: string;
  likes: number;
  liked: boolean;
  createdAt: number;
}

export interface DanmakuPoolInsert {
  episodeKey: string;
  content: string;
  time: number;
  color: number;
  mode: number;
  username: string;
}

let cachedAdapter: DatabaseAdapter | null = null;

export function getPoolDb(): DatabaseAdapter {
  if (cachedAdapter) {
    return cachedAdapter;
  }

  const isCloudflare =
    process.env.CF_PAGES === '1' || process.env.BUILD_TARGET === 'cloudflare';

  if (isCloudflare) {
    const { CloudflareD1Adapter } = require('../d1-adapter');
    const { getCloudflareContext } = require('@opennextjs/cloudflare');
    const { env } = getCloudflareContext();
    if (!env.DB) {
      throw new Error('D1 database binding (DB) not found');
    }
    cachedAdapter = new CloudflareD1Adapter(env.DB);
  } else {
    const path = require('path');
    const { SQLiteAdapter } = require('../d1-adapter');
    const Database = require('better-sqlite3');
    const dbPath =
      process.env.SQLITE_DB_PATH || path.join(process.cwd(), '.data', 'moontv.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    cachedAdapter = new SQLiteAdapter(db);
  }

  return cachedAdapter as DatabaseAdapter;
}

export async function listDanmakuPosts(
  episodeKey: string,
  username: string,
  limit = 500
): Promise<DanmakuPoolPost[]> {
  const db = getPoolDb();
  const result = await db
    .prepare(
      `SELECT p.id, p.content, p.time_sec, p.color, p.mode, p.username, p.like_count, p.created_at,
              (SELECT COUNT(1) FROM danmaku_likes l WHERE l.post_id = p.id AND l.username = ?) AS liked
         FROM danmaku_posts p
        WHERE p.episode_key = ?
        ORDER BY p.created_at ASC
        LIMIT ?`
    )
    .bind(username, episodeKey, limit)
    .all();

  const rows = (result?.results || []) as any[];
  return rows.map((r) => ({
    id: String(r.id),
    content: String(r.content),
    time: Number(r.time_sec) || 0,
    color: Number(r.color) || 16777215,
    mode: Number(r.mode) || 0,
    username: String(r.username || ''),
    likes: Number(r.like_count) || 0,
    liked: Number(r.liked) > 0,
    createdAt: Number(r.created_at) || 0,
  }));
}

export async function countRecentPosts(
  episodeKey: string,
  username: string,
  withinMs: number
): Promise<number> {
  const db = getPoolDb();
  const since = Date.now() - withinMs;
  const row = await db
    .prepare(
      `SELECT COUNT(1) AS c FROM danmaku_posts WHERE episode_key = ? AND username = ? AND created_at > ?`
    )
    .bind(episodeKey, username, since)
    .first();
  return Number((row as any)?.c) || 0;
}

export async function insertDanmakuPost(
  input: DanmakuPoolInsert
): Promise<DanmakuPoolPost> {
  const db = getPoolDb();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const createdAt = Date.now();

  await db
    .prepare(
      `INSERT INTO danmaku_posts (id, episode_key, content, time_sec, color, mode, username, like_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .bind(
      id,
      input.episodeKey,
      input.content,
      input.time,
      input.color,
      input.mode,
      input.username,
      createdAt
    )
    .run();

  return {
    id,
    content: input.content,
    time: input.time,
    color: input.color,
    mode: input.mode,
    username: input.username,
    likes: 0,
    liked: false,
    createdAt,
  };
}

export async function toggleDanmakuLike(
  postId: string,
  username: string
): Promise<{ likes: number; liked: boolean } | null> {
  const db = getPoolDb();

  const exists = await db
    .prepare(`SELECT id FROM danmaku_posts WHERE id = ?`)
    .bind(postId)
    .first();
  if (!exists) {
    return null;
  }

  const liked = await db
    .prepare(`SELECT post_id FROM danmaku_likes WHERE post_id = ? AND username = ?`)
    .bind(postId, username)
    .first();

  let nowLiked: boolean;
  if (liked) {
    await db
      .prepare(`DELETE FROM danmaku_likes WHERE post_id = ? AND username = ?`)
      .bind(postId, username)
      .run();
    await db
      .prepare(
        `UPDATE danmaku_posts SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?`
      )
      .bind(postId)
      .run();
    nowLiked = false;
  } else {
    await db
      .prepare(
        `INSERT OR IGNORE INTO danmaku_likes (post_id, username, created_at) VALUES (?, ?, ?)`
      )
      .bind(postId, username, Date.now())
      .run();
    await db
      .prepare(`UPDATE danmaku_posts SET like_count = like_count + 1 WHERE id = ?`)
      .bind(postId)
      .run();
    nowLiked = true;
  }

  const row = await db
    .prepare(`SELECT like_count FROM danmaku_posts WHERE id = ?`)
    .bind(postId)
    .first();

  return { likes: Number((row as any)?.like_count) || 0, liked: nowLiked };
}
