import type { AdminConfig } from '@/lib/admin.types';

// 上游默认的公网弹幕服务（mtvpls-danmu.netlify.app）额度已耗尽、长期 503，
// 这里的内置源改成我们自建的 danmu_api（CF Worker），服务器/Docker 部署也能直接用。
export const BUILTIN_DANMAKU_API_BASE = 'https://danmu.799744.xyz/87654321';
export const BUILTIN_DANMAKU_API_TOKEN = '87654321';

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

export function getDanmakuApiBaseUrl(siteConfig: AdminConfig['SiteConfig']) {
  if (siteConfig.DanmakuSourceType === 'builtin') {
    return BUILTIN_DANMAKU_API_BASE;
  }

  const base = trimTrailingSlash(siteConfig.DanmakuApiBase || 'http://localhost:9321');
  const token = (siteConfig.DanmakuApiToken || BUILTIN_DANMAKU_API_TOKEN).trim();

  return token === BUILTIN_DANMAKU_API_TOKEN ? base : `${base}/${token}`;
}
