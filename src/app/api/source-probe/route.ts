import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

// 源画质探测：服务端抓取 m3u8 主清单，解析 BANDWIDTH / RESOLUTION / CODECS
// 浏览器端直接 fetch 跨域会被 CORS 挡住，所以放到服务端做
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 8000;
const MAX_URLS = 20;
const CONCURRENCY = 6;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

interface Variant {
  bandwidth: number;
  averageBandwidth: number;
  width: number;
  height: number;
  codecs: string;
  uri: string;
}

interface ProbeResult {
  url: string;
  ok: boolean;
  kind: 'master' | 'media' | 'unknown';
  variants: Variant[];
  best: {
    bandwidth: number;
    width: number;
    height: number;
    codecs: string;
    /** 按分片体积实测出来的码率，采集站的 BANDWIDTH 经常是假值 */
    measured: boolean;
  } | null;
  error?: string;
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h.startsWith('[::1]')) return true;

  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function parseAttributes(input: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  // 形如 BANDWIDTH=1234,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2"
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let match = re.exec(input);
  while (match) {
    const key = match[1];
    let value = match[2];
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    attrs[key] = value;
    match = re.exec(input);
  }
  return attrs;
}

function parsePlaylist(text: string, baseUrl: string): ProbeResult['variants'] {
  const lines = text.split(/\r?\n/);
  const variants: Variant[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;

    const attrs = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
    let j = i + 1;
    while (j < lines.length) {
      const next = lines[j].trim();
      if (next && !next.startsWith('#')) break;
      j += 1;
    }
    const uriRaw = j < lines.length ? lines[j].trim() : '';
    let uri = uriRaw;
    try {
      uri = uriRaw ? new URL(uriRaw, baseUrl).toString() : '';
    } catch {
      uri = uriRaw;
    }

    let width = 0;
    let height = 0;
    const resolution = attrs.RESOLUTION || '';
    const resMatch = resolution.match(/^(\d+)x(\d+)$/);
    if (resMatch) {
      width = Number(resMatch[1]);
      height = Number(resMatch[2]);
    }

    variants.push({
      bandwidth: Number(attrs.BANDWIDTH) || 0,
      averageBandwidth: Number(attrs['AVERAGE-BANDWIDTH']) || 0,
      width,
      height,
      codecs: attrs.CODECS || '',
      uri,
    });
  }

  return variants;
}

function pickTopVariant(variants: Variant[]): Variant | null {
  if (variants.length === 0) return null;
  const sorted = [...variants].sort((a, b) => {
    const av = a.averageBandwidth || a.bandwidth;
    const bv = b.averageBandwidth || b.bandwidth;
    return bv - av;
  });
  return sorted[0];
}

interface SegmentRef {
  uri: string;
  duration: number;
}

/** 解析媒体清单里的分片与时长 */
function parseSegments(text: string, baseUrl: string): SegmentRef[] {
  const lines = text.split(/\r?\n/);
  const segments: SegmentRef[] = [];
  let duration = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF:')) {
      duration = parseFloat(line.slice('#EXTINF:'.length).split(',')[0]) || 0;
      continue;
    }
    if (!line || line.startsWith('#')) continue;
    if (duration > 0) {
      let uri = line;
      try {
        uri = new URL(line, baseUrl).toString();
      } catch {
        uri = line;
      }
      segments.push({ uri, duration });
      duration = 0;
    }
    if (segments.length >= 4) break;
  }
  return segments;
}

/** 取单个分片的字节数：先 HEAD，拿不到 Content-Length 再退 Range 请求 */
async function getSegmentSize(uri: string): Promise<number> {
  const signal = () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    return { controller, timer };
  };

  const head = signal();
  try {
    const res = await fetch(uri, {
      method: 'HEAD',
      signal: head.controller.signal,
      headers: { 'User-Agent': UA, Accept: '*/*' },
    });
    const length = Number(res.headers.get('content-length'));
    if (res.ok && length > 0) return length;
  } catch {
    /* 落到 Range 方案 */
  } finally {
    clearTimeout(head.timer);
  }

  const ranged = signal();
  try {
    const res = await fetch(uri, {
      signal: ranged.controller.signal,
      headers: {
        'User-Agent': UA,
        Accept: '*/*',
        Range: 'bytes=0-0',
      },
    });
    const range = res.headers.get('content-range');
    if (range) {
      const total = Number(range.split('/')[1]);
      if (Number.isFinite(total) && total > 0) return total;
    }
    const length = Number(res.headers.get('content-length'));
    if (Number.isFinite(length) && length > 0) return length;
  } catch {
    /* 放弃 */
  } finally {
    clearTimeout(ranged.timer);
  }

  return 0;
}

/** 抓媒体清单前几个分片，用「字节数 / 时长」算出真实码率 */
async function measureBitrate(mediaUrl: string): Promise<number> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(mediaUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': UA, Accept: '*/*' },
    });
    if (!res.ok) return 0;
    const text = await readLimitedText(res);
    clearTimeout(timer);

    const segments = parseSegments(text, mediaUrl).slice(0, 3);
    if (segments.length === 0) return 0;

    const sizes = await Promise.all(segments.map((seg) => getSegmentSize(seg.uri)));
    let totalBytes = 0;
    let totalDuration = 0;
    segments.forEach((seg, index) => {
      if (sizes[index] > 0) {
        totalBytes += sizes[index];
        totalDuration += seg.duration;
      }
    });
    if (totalBytes <= 0 || totalDuration <= 0) return 0;
    return Math.round((totalBytes * 8) / totalDuration);
  } catch {
    return 0;
  }
}

async function readLimitedText(res: Response): Promise<string> {
  const body = res.body;
  if (!body) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
      if (total >= MAX_BYTES) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        break;
      }
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    merged.set(chunk, offset);
    offset += chunk.length;
  });
  return new TextDecoder('utf-8').decode(merged);
}

async function probeOne(rawUrl: string): Promise<ProbeResult> {
  const base: ProbeResult = {
    url: rawUrl,
    ok: false,
    kind: 'unknown',
    variants: [],
    best: null,
  };

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ...base, error: '地址无效' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ...base, error: '仅支持 http/https' };
  }
  if (isBlockedHost(parsed.hostname)) {
    return { ...base, error: '地址不被允许' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });

    if (!res.ok) {
      return { ...base, error: `HTTP ${res.status}` };
    }

    const text = await readLimitedText(res);
    if (!text.includes('#EXTM3U')) {
      return { ...base, error: '不是 m3u8 清单' };
    }

    const variants = parsePlaylist(text, parsed.toString());
    if (variants.length > 0) {
      const top = pickTopVariant(variants);
      // 采集站的 BANDWIDTH 经常写死成同一个假值（常见 8388608），
      // 所以再抓几个分片按字节数算一遍实测码率，实测优先
      let measured = 0;
      if (top?.uri) {
        measured = await measureBitrate(top.uri);
      }
      return {
        ...base,
        ok: true,
        kind: 'master',
        variants,
        best: top
          ? {
              bandwidth: measured > 0 ? measured : top.averageBandwidth || top.bandwidth,
              width: top.width,
              height: top.height,
              codecs: top.codecs,
              measured: measured > 0,
            }
          : null,
      };
    }

    // 单码率媒体清单：清单本身没有码率，直接数分片
    if (text.includes('#EXTINF')) {
      const measured = await measureBitrate(parsed.toString());
      return {
        ...base,
        ok: true,
        kind: 'media',
        best: measured > 0
          ? { bandwidth: measured, width: 0, height: 0, codecs: '', measured: true }
          : null,
      };
    }

    return { ...base, ok: true, kind: 'unknown' };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.name === 'AbortError'
          ? '超时'
          : error.message
        : '未知错误';
    return { ...base, error: message };
  } finally {
    clearTimeout(timer);
  }
}

async function probeBatch(urls: string[]): Promise<ProbeResult[]> {
  const results: ProbeResult[] = new Array(urls.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= urls.length) return;
      results[index] = await probeOne(urls[index]);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, urls.length) }, () => worker())
  );
  return results;
}

function filterUrls(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .slice(0, MAX_URLS);
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: '请求体不是合法 JSON' }, { status: 400 });
  }

  const urls = filterUrls((body as { urls?: unknown })?.urls);
  if (urls.length === 0) {
    return NextResponse.json({ error: '缺少 urls' }, { status: 400 });
  }

  const results = await probeBatch(urls);
  return NextResponse.json(
    { results },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl.searchParams.get('url');
  if (!url) {
    return NextResponse.json({ error: '缺少 url' }, { status: 400 });
  }
  const result = await probeOne(url);
  return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
}