// 上次成功播放的「源 + 详情 id」记忆（按片名存）。
// 目的：从豆瓣/TMDB/聚合卡这类没有源信息的入口点进来时，能直接带着
// source+id 进播放页，跳过「多源搜索 → 优选」那一段等待。
// 记忆里记的是具体某源的 id，源下线/改版会失效——播放页那边本来就有
// 「原源详情失败 → 自动切源」的兜底，所以这里只负责快，不负责稳。

const PLAY_REF_KEY = 'moontv:lastGoodRef';
const PLAY_REF_MAX = 300;

export interface PlayRef {
  source: string;
  id: string;
}

function readAll(): Record<string, PlayRef> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PLAY_REF_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed ? parsed : {};
  } catch {
    return {};
  }
}

export function readPlayRef(title?: string | null): PlayRef | null {
  const key = (title || '').trim();
  if (!key) return null;
  const ref = readAll()[key];
  if (!ref || typeof ref !== 'object') return null;
  if (!ref.source || !ref.id) return null;
  return ref;
}

export function savePlayRef(
  title: string | null | undefined,
  source: string | null | undefined,
  id: string | null | undefined
) {
  const key = (title || '').trim();
  if (!key || !source || !id) return;
  try {
    const all = readAll();
    all[key] = { source, id };
    const keys = Object.keys(all);
    if (keys.length > PLAY_REF_MAX) {
      keys.slice(0, keys.length - PLAY_REF_MAX).forEach((k) => delete all[k]);
    }
    window.localStorage.setItem(PLAY_REF_KEY, JSON.stringify(all));
  } catch {
    // 本地存储写不进去就当作没记忆，不能影响播放
  }
}
