// 源画质探测的浏览器侧封装：把一批 m3u8 地址丢给服务端解析，拿回真实码率

export interface SourceQualityVariant {
  bandwidth: number;
  averageBandwidth: number;
  width: number;
  height: number;
  codecs: string;
  uri: string;
}

export interface SourceQualityResult {
  url: string;
  ok: boolean;
  kind: 'master' | 'media' | 'unknown';
  variants: SourceQualityVariant[];
  best: {
    bandwidth: number;
    width: number;
    height: number;
    codecs: string;
    /** 是否按分片体积实测得出（采集站的 BANDWIDTH 常是假值） */
    measured?: boolean;
  } | null;
  error?: string;
}

export async function probeSourceUrls(urls: string[]): Promise<SourceQualityResult[]> {
  if (urls.length === 0) return [];
  const res = await fetch('/api/source-probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls: urls.slice(0, 20) }),
  });
  if (!res.ok) {
    throw new Error(`探测接口返回 ${res.status}`);
  }
  const data = (await res.json()) as { results?: SourceQualityResult[] };
  return data.results || [];
}

/** 判断是否像可以直接探测的 m3u8 直链 */
export function isProbeableUrl(url?: string | null): boolean {
  if (!url) return false;
  if (!/^https?:\/\//i.test(url)) return false;
  return /\.m3u8(\?|$)/i.test(url) || /\/m3u8\//i.test(url);
}

/** 码率转 Mbps 文本，保留一位小数 */
export function formatBandwidth(bitsPerSecond: number): string {
  if (!bitsPerSecond || bitsPerSecond <= 0) return '—';
  const mbps = bitsPerSecond / 1_000_000;
  if (mbps >= 1) return `${mbps.toFixed(1)}Mbps`;
  return `${Math.round(bitsPerSecond / 1000)}kbps`;
}

/** 按分辨率标记「虚标」：1080p 却低于 2.5Mbps 的，基本是二次压缩过的假高清 */
export function isOverstatedResolution(height: number, bandwidth: number): boolean {
  if (!height || !bandwidth) return false;
  if (height >= 1080) return bandwidth < 2_500_000;
  if (height >= 720) return bandwidth < 1_200_000;
  return false;
}