/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { toggleDanmakuLike } from '@/lib/danmaku/pool';

export const runtime = 'nodejs';

/**
 * POST /api/danmaku/pool/like
 * body: { id }
 * 切换点赞（点一次赞，再点一次取消）
 */
export async function POST(request: NextRequest) {
  try {
    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const id = String(body?.id || '');
    if (!id) {
      return NextResponse.json({ error: '缺少弹幕 id' }, { status: 400 });
    }

    const result = await toggleDanmakuLike(id, authInfo.username);
    if (!result) {
      return NextResponse.json({ error: '弹幕不存在' }, { status: 404 });
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('[danmaku/pool/like] failed:', error);
    return NextResponse.json(
      { success: false, error: '点赞失败，稍后再试' },
      { status: 500 }
    );
  }
}
