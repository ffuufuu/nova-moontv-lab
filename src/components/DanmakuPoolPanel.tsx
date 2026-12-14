'use client';

/* eslint-disable no-console */

import { useCallback, useEffect, useState } from 'react';

interface PoolPost {
  id: string;
  content: string;
  time: number;
  color: number;
  mode: number;
  username: string;
  likes: number;
  liked: boolean;
}

interface DanmakuPoolPanelProps {
  episodeKey: string | null;
  title?: string;
  onSeek?: (time: number) => void;
  onClose: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
}

function modeLabel(mode: number): string {
  if (mode === 1) return '顶';
  if (mode === 2) return '底';
  return '';
}

export default function DanmakuPoolPanel({
  episodeKey,
  title,
  onSeek,
  onClose,
}: DanmakuPoolPanelProps) {
  const [posts, setPosts] = useState<PoolPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!episodeKey) {
      setPosts([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/danmaku/pool?key=${encodeURIComponent(episodeKey)}`,
        { credentials: 'include' }
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setPosts(Array.isArray(data?.posts) ? data.posts : []);
    } catch (e) {
      console.error('加载本站弹幕失败:', e);
      setError('读取失败，稍后再试');
    } finally {
      setLoading(false);
    }
  }, [episodeKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleLike = useCallback(
    async (post: PoolPost) => {
      if (pendingId) return;
      setPendingId(post.id);
      // 乐观更新
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
                ...p,
                liked: !p.liked,
                likes: Math.max(0, p.likes + (p.liked ? -1 : 1)),
              }
            : p
        )
      );
      try {
        const res = await fetch('/api/danmaku/pool/like', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ id: post.id }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, liked: !!data.liked, likes: Number(data.likes) || 0 }
              : p
          )
        );
      } catch (e) {
        console.error('点赞失败:', e);
        // 回滚
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? {
                  ...p,
                  liked: post.liked,
                  likes: post.likes,
                }
              : p
          )
        );
      } finally {
        setPendingId(null);
      }
    },
    [pendingId]
  );

  return (
    <div className='absolute right-2 top-1/2 -translate-y-1/2 z-[900] w-[270px] max-h-[calc(100%-16px)] flex flex-col rounded-xl bg-black/78 backdrop-blur-md ring-1 ring-white/15 text-white shadow-2xl'>
      <div className='flex items-center justify-between px-2.5 pt-2.5 pb-1.5'>
        <div className='min-w-0'>
          <p className='text-[12px] font-semibold leading-none'>弹幕列表</p>
          <p className='mt-1 text-[10px] leading-none text-white/45 truncate'>
            {title || '当前集'} · {posts.length} 条
          </p>
        </div>
        <div className='flex items-center gap-1'>
          <button
            type='button'
            onClick={() => void load()}
            className='px-1.5 py-0.5 rounded text-[10px] text-white/55 hover:text-white hover:bg-white/10'
          >
            刷新
          </button>
          <button
            type='button'
            onClick={onClose}
            className='w-5 h-5 flex items-center justify-center rounded-full text-white/60 hover:text-white text-[11px]'
            aria-label='关闭弹幕列表'
          >
            ×
          </button>
        </div>
      </div>

      <div className='px-2.5 pb-2.5 overflow-y-auto flex-1 min-h-0'>
        {loading && posts.length === 0 && (
          <p className='py-6 text-center text-[11px] text-white/45'>加载中…</p>
        )}

        {!loading && error && (
          <p className='py-6 text-center text-[11px] text-red-300'>{error}</p>
        )}

        {!loading && !error && posts.length === 0 && (
          <div className='py-6 text-center'>
            <p className='text-[11px] text-white/45'>这集还没有人发弹幕</p>
            <p className='mt-1.5 text-[10px] text-white/30'>
              在播放器底部输入框发第一条
            </p>
          </div>
        )}

        {posts.map((post) => (
          <div
            key={post.id}
            className='group flex items-start gap-1.5 py-1.5 border-b border-white/5 last:border-b-0'
          >
            <button
              type='button'
              onClick={() => onSeek?.(post.time)}
              className='shrink-0 mt-0.5 px-1 rounded text-[10px] tabular-nums text-emerald-300/80 hover:text-emerald-200 hover:bg-white/10'
              title='跳到这个时间点'
            >
              {formatTime(post.time)}
            </button>
            <div className='min-w-0 flex-1'>
              <p className='text-[11px] leading-snug break-words whitespace-pre-wrap'>
                {modeLabel(post.mode) && (
                  <span className='mr-1 inline-block px-1 rounded bg-white/15 text-[9px] align-middle'>
                    {modeLabel(post.mode)}
                  </span>
                )}
                {post.content}
              </p>
              <p className='mt-0.5 text-[9px] leading-none text-white/30'>
                {post.username || '匿名'}
              </p>
            </div>
            <button
              type='button'
              onClick={() => void handleLike(post)}
              disabled={pendingId === post.id}
              className={`shrink-0 mt-0.5 flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition-colors ${post.liked
                ? 'text-rose-300'
                : 'text-white/35 hover:text-white/70'
                }`}
              title={post.liked ? '取消赞' : '点赞'}
            >
              <span>{post.liked ? '♥' : '♡'}</span>
              {post.likes > 0 && <span className='tabular-nums'>{post.likes}</span>}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
