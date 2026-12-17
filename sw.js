/* 저축은행 업권현황 — Service Worker
 * 홈 화면 설치(PWA) 지원 + 평일 17시 자동 갱신 후에도 최신 HTML이 바로 보이도록
 * 화면(HTML) 요청은 Network-First, 아이콘·매니페스트는 Stale-While-Revalidate.
 */
const VERSION = 'v1';
const HTML_CACHE = `sb-html-${VERSION}`;
const ASSET_CACHE = `sb-assets-${VERSION}`;
const HTML_KEY = '/index.html';
const NETWORK_TIMEOUT_MS = 4000;

const CORE_ASSETS = [
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(ASSET_CACHE);
    await Promise.all(CORE_ASSETS.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res);
      } catch (e) { /* 개별 실패는 무시하고 설치 진행 */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([HTML_CACHE, ASSET_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (keep.has(k) ? null : caches.delete(k))));
    await self.clients.claim();
  })());
});

// 화면 요청: 네트워크 우선(최신 배포 반영). 실패·지연 시 마지막 성공본으로 폴백.
async function networkFirst(request) {
  const cache = await caches.open(HTML_CACHE);
  const network = fetch(request).then(async (res) => {
    if (res && res.ok) {
      try { await cache.put(HTML_KEY, res.clone()); } catch (e) { /* 저장 실패는 무시 */ }
    }
    return res;
  });

  const cached = cache.match(HTML_KEY);
  const timeout = new Promise((resolve) => {
    setTimeout(async () => {
      const hit = await cached;
      resolve(hit || null);
    }, NETWORK_TIMEOUT_MS);
  });

  try {
    const res = await Promise.race([network.catch(() => null), timeout]);
    if (res) return res;
    return (await cached) || (await network);
  } catch (e) {
    return (await cached) || Response.error();
  }
}

// 아이콘·매니페스트: 캐시 즉시 응답 + 백그라운드 갱신
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 폰트 CDN 등 외부 자원은 그대로 통과

  // 화면(문서) 요청
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(networkFirst(request));
    return;
  }

  // 아이콘·매니페스트
  if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request, ASSET_CACHE));
  }
});
