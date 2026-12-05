-- ============================================
-- 补两列：001 建表时漏了，D1 上写入会直接报 "no such column"
--   play_records.line       —— 换源时记住的线路名
--   favorites.is_invalid    —— 收藏失效标记（3e723b5 只加了 TS 类型，没加列）
-- SQLite 不支持 ADD COLUMN IF NOT EXISTS，重复执行会报 duplicate column，
-- workflow 里对单条失败是容错的，可放心重复跑。
-- ============================================

ALTER TABLE play_records ADD COLUMN line TEXT;
ALTER TABLE favorites ADD COLUMN is_invalid INTEGER DEFAULT 0;
