/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import {
  buildEpisodeKey,
  countRecentPosts,
  insertDanmakuPost,
  listDanmakuPosts,
} from '@/lib/danmaku/pool';

export const runtime = 'nodejs';

const MAX_CONTENT_LENGTH = 50;
const COOLDOWN_MS = 10_000;

// 最基础的发送端拦截，宁可少拦不要误杀
const BLOCK_PATTERNS: RegExp[] = [
  /https?:\/\//i,
  /www\.[a-z0-9-]+/i,
  /加\s*(微信|qq|vx|v信)/i,
  /代\s*(购|练|考|写)/,
];

/**
 * GET /api/danmaku/pool?key=xxx
 * 取当前集的本站弹幕（含点赞数与本人是否点过）
 */
export async function GET(request: NextRequest) {
  try {
    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const key = request.nextUrl.searchParams.get('key') || '';
    if (!key || key.length > 200) {
      return NextResponse.json({ error: 'Invalid key' }, { status: 400 });
    }

    const posts = await listDanmakuPosts(key, authInfo.username);
    return NextResponse.json({ success: true, posts });
  } catch (error) {
    console.error('[danmaku/pool] GET failed:', error);
    return NextResponse.json(
      { success: false, error: '读取弹幕失败' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/danmaku/pool
 * body: { source, id, episodeIndex, content, time, color, mode }
 */
export async function POST(request: NextRequest) {
  try {
    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    }

    const source = String(body.source || '');
    const videoId = String(body.id || '');
    const episodeIndex = Number(body.episodeIndex);
    if (!source || !videoId || !Number.isInteger(episodeIndex) || episodeIndex < 0) {
      return NextResponse.json({ error: '缺少剧集信息' }, { status: 400 });
    }

    const content = String(body.content || '').trim();
    if (!content || content.length > MAX_CONTENT_LENGTH) {
      return NextResponse.json(
        { error: `弹幕内容需为 1-${MAX_CONTENT_LENGTH} 字` },
        { status: 400 }
      );
    }

    for (const pattern of BLOCK_PATTERNS) {
      if (pattern.test(content)) {
        return NextResponse.json(
          { error: '包含不允许的内容（链接或引流信息）' },
          { status: 400 }
        );
      }
    }

    const episodeKey = buildEpisodeKey(source, videoId, episodeIndex);

    const recent = await countRecentPosts(
      episodeKey,
      authInfo.username,
      COOLDOWN_MS
    );
    if (recent > 0) {
      return NextResponse.json(
        { error: '发送太快了，歇一下' },
        { status: 429 }
      );
    }

    const time = Math.max(0, Math.min(86400, Number(body.time) || 0));
    const color = Math.max(
      0,
      Math.min(16777215, Math.floor(Number(body.color) || 16777215))
    );
    const mode = [0, 1, 2].includes(Number(body.mode)) ? Number(body.mode) : 0;

    const post = await insertDanmakuPost({
      episodeKey,
      content,
      time,
      color,
      mode,
      username: authInfo.username,
    });

    return NextResponse.json({ success: true, post });
  } catch (error) {
    console.error('[danmaku/pool] POST failed:', error);
    return NextResponse.json(
      { success: false, error: '发送失败，稍后再试' },
      { status: 500 }
    );
  }
}
