import { NextRequest, NextResponse } from 'next/server';

import { fetchDoubanInterests } from '@/lib/douban-interests';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const doubanId = searchParams.get('id');
  const startRaw = parseInt(searchParams.get('start') || '0', 10);
  const limitRaw = parseInt(searchParams.get('limit') || '20', 10);

  if (!doubanId) {
    return NextResponse.json({ error: 'Missing douban ID' }, { status: 400 });
  }

  // 限制单页数量，避免被镜像源拒绝
  const count = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 40) : 20;
  const safeStart = Number.isFinite(startRaw) && startRaw >= 0 ? startRaw : 0;

  try {
    const { comments, total } = await fetchDoubanInterests(doubanId, safeStart, count);

    if (comments.length === 0 && total === 0) {
      return NextResponse.json(
        { error: '豆瓣短评暂时取不到，稍后再试' },
        { status: 502 }
      );
    }

    return NextResponse.json(
      {
        comments,
        total,
        start: safeStart,
        limit: count,
        hasMore:
          comments.length > 0 && total > 0
            ? safeStart + comments.length < total
            : false,
      },
      {
        headers: {
          'Cache-Control':
            'public, max-age=600, s-maxage=1800, stale-while-revalidate=3600',
        },
      }
    );
  } catch (error) {
    console.error('Douban comments fetch error:', error);
    return NextResponse.json(
      { error: '豆瓣短评暂时取不到，稍后再试' },
      { status: 502 }
    );
  }
}
