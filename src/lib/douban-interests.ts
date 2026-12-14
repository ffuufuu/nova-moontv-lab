/**
 * 豆瓣短评数据获取（走 cmliussss 镜像的 rexxar JSON 接口）
 *
 * 背景：豆瓣的 `movie.douban.com/subject/{id}/comments` 网页端对未登录请求
 * 一律 302 到 login/验证页（error code 01004），抓 HTML 的老方案已失效。
 * 站内豆瓣数据本来就走 cmliussss 镜像，这里复用同一套镜像域名拉取短评 JSON。
 *
 * 镜像偶发 522（源站限流/超时），所以每个域名都做多次重试。
 */

export interface DoubanInterest {
  id: string;
  userName: string;
  userAvatar: string;
  userUrl: string;
  rating: number | null;
  content: string;
  time: string;
  votes: number;
}

export interface DoubanInterestsResult {
  comments: DoubanInterest[];
  total: number;
}

// 镜像域名，按顺序尝试
const MIRROR_HOSTS = [
  'https://m.douban.cmliussss.net',
  'https://m.douban.cmliussss.com',
];

const REQUEST_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS_PER_HOST = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 从 rexxar 的 interests 条目里归一化出前端要的字段 */
function normalizeInterest(raw: any): DoubanInterest | null {
  if (!raw || typeof raw !== 'object') return null;

  const content = typeof raw.comment === 'string' ? raw.comment.trim() : '';
  if (!content) return null;

  const ratingValue =
    raw.rating && typeof raw.rating.value === 'number' ? raw.rating.value : null;

  const user = raw.user || {};
  const avatar =
    user.avatar || user.avatar_large || user.avatar_normal || '';

  // 短评正文里的 <br> 之类换成换行
  const cleanContent = content
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();

  return {
    id: String(raw.id || raw.uri || `${user.name || 'u'}-${cleanContent.slice(0, 8)}`),
    userName: user.name || '豆瓣用户',
    userAvatar: avatar,
    userUrl: user.url || '',
    rating: ratingValue,
    content: cleanContent,
    time: typeof raw.create_time === 'string' ? raw.create_time : '',
    votes: typeof raw.vote_count === 'number' ? raw.vote_count : 0,
  };
}

async function fetchJson(url: string): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        Accept: 'application/json',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        Referer: 'https://m.douban.com/',
      },
      signal: controller.signal,
    });

    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 拉一页短评
 * @param doubanId 豆瓣 subject id
 * @param start 起始偏移
 * @param count 每页数量
 */
export async function fetchDoubanInterests(
  doubanId: string | number,
  start = 0,
  count = 20
): Promise<DoubanInterestsResult> {
  const pathTemplates = [
    `/rexxar/api/v2/movie/${doubanId}/interests`,
    `/rexxar/api/v2/tv/${doubanId}/interests`,
  ];

  for (const path of pathTemplates) {
    for (const host of MIRROR_HOSTS) {
      const url = `${host}${path}?count=${count}&start=${start}&order_by=hot`;

      for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_HOST; attempt++) {
        const data = await fetchJson(url);

        if (data && Array.isArray(data.interests)) {
          const comments = data.interests
            .map(normalizeInterest)
            .filter((item: DoubanInterest | null): item is DoubanInterest => item !== null);

          // 有数据就直接返回
          if (comments.length > 0) {
            return {
              comments,
              total: typeof data.total === 'number' ? data.total : start + comments.length,
            };
          }

          // 接口通了但这一页确实没有更多短评
          if (typeof data.total === 'number' && start >= data.total) {
            return { comments: [], total: data.total };
          }
        }

        // 522 / 空返回：等一会儿再试，避开源站限流
        if (attempt < MAX_ATTEMPTS_PER_HOST - 1) await sleep(200 + attempt * 300);
      }
    }
  }

  return { comments: [], total: 0 };
}
