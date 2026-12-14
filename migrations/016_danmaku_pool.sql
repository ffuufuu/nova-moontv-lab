-- ============================================
-- 站内共享弹幕池（用户发送的弹幕 + 点赞）
-- ============================================

CREATE TABLE IF NOT EXISTS danmaku_posts (
  id TEXT PRIMARY KEY,
  episode_key TEXT NOT NULL,
  content TEXT NOT NULL,
  time_sec REAL NOT NULL DEFAULT 0,
  color INTEGER NOT NULL DEFAULT 16777215,
  mode INTEGER NOT NULL DEFAULT 0,
  username TEXT NOT NULL DEFAULT '',
  like_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_danmaku_posts_episode ON danmaku_posts (episode_key, created_at);

CREATE TABLE IF NOT EXISTS danmaku_likes (
  post_id TEXT NOT NULL,
  username TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, username)
);
