/* 旧 PWA Service Worker 的收尾脚本（2026-12-14）
 *
 * 早期版本由 next-pwa 生成 /sw.js，里面带一份「构建期」的 precache 清单
 * （具体到每个 hash 化 chunk 文件名）。现在站点走 Edge/OpenNext 构建，
 * next.config.js 在 Edge 构建时直接跳过 next-pwa，不再生成 sw.js ——
 * 但仓库里那份旧 sw.js 还被当静态文件发出去，清单里的文件名早已过期：
 * 老访问者一旦被它接管，缓存里全是旧 JS，会出现「明明更新了还是旧界面」。
 *
 * 这里保留同名文件做一次性清理：清掉所有 cache、注销自己。
 * 推送通知由 /push-sw.js 单独负责（UserMenu 里注册的就是它），不受影响。
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      } catch (error) {
        // 清不掉也无所谓
      }
      try {
        await self.registration.unregister();
      } catch (error) {
        // ignore
      }
    })()
  );
});

self.addEventListener('fetch', () => {
  // 故意不接管任何请求，全部走网络
});
