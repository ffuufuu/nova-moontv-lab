/**
 * 剧集维度唯一键，前后端共用（纯函数，可安全在客户端引入）
 */
export function buildEpisodeKey(
  source: string,
  id: string,
  episodeIndex: number
): string {
  return `${source || 'unknown'}::${id || 'unknown'}::${episodeIndex}`;
}
