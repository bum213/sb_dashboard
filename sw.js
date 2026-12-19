/* 저축은행 업권현황 — Service Worker
 * 홈 화면 설치(PWA) 지원 + 평일 17시 자동 갱신 후에도 최신 HTML이 바로 보이도록
 * 화면(HTML) 요청은 Network-First, 아이콘·매니페스트는 Stale-While-Revalidate.
 * v2: 웹 푸시 알림 수신(push) · 알림 클릭 시 해당 화면 열기(notificationclick)
 * v3: 알림 클릭 추적(notificationclick → POST /api/push-click, keepalive)
 * v4: 시장현황 `새로고침` 글자 버튼 배포 — 이전에 캐시된 화면을 한 번 정리합니다.
 * v5: 관리자 페이지(/admin, /admin.html)와 /api/* 는 서비스워커가 가로채거나 캐시하지 않습니다.
 * v6: 알림 구독자 그룹('core')·관리자 그룹 관리·대상별 발송 배포 — 이전 캐시 화면을 정리합니다.
 * v7: PWA 앱 아이콘 배지 — 알림마다 고유 tag로 쌓아 안드로이드/One UI 숫자 배지(1,2,3…)를 올리고,
 *     iOS Badging API(setAppBadge/clearAppBadge)로 안 읽은 개수를 표시합니다. 앱을 확인하면 배지·알림을 지웁니다.
 */
const VERSION = 'v7';
const HTML_CACHE = `sb-html-${VERSION}`;
const ASSET_CACHE = `sb-assets-${VERSION}`;
const HTML_KEY = '/index.html';
const NETWORK_TIMEOUT_MS = 4000;
const DEFAULT_ICON = '/icons/icon-192.png';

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

  // API 요청은 서비스워커 캐시를 거치지 않습니다.
  if (url.pathname.startsWith('/api/')) return;

  // 관리자 페이지는 항상 네트워크에서 바로 받고, 캐시(index.html)을 덮어쓰지 않습니다.
  if (url.pathname === '/admin' || url.pathname === '/admin.html' || url.pathname.startsWith('/admin/')) return;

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

/* ---------- 웹 푸시 ---------- */

// payload 어느 위치에 있어도 알림 id 를 찾아냅니다(data.notificationId → notificationId).
function readNotificationId(data) {
  if (!data || typeof data !== 'object') return '';
  const inner = data.data && typeof data.data === 'object' ? data.data : {};
  const id = inner.notificationId || data.notificationId || inner.id || data.id || '';
  return typeof id === 'string' ? id.slice(0, 64) : '';
}

// 서버(api/send.js)는 JSON { title, body, url, tag, notificationId, data } 을 보냅니다.
function readPushPayload(event) {
  if (!event.data) return {};
  try {
    const parsed = event.data.json();
    return parsed && typeof parsed === 'object' ? parsed : { body: String(parsed) };
  } catch (e) {
    try { return { body: event.data.text() }; } catch (e2) { return {}; }
  }
}

/* ---------- 앱 아이콘 배지 (안 읽은 알림 개수) ----------
 * 서비스워커가 재시작돼도 안 읽은 개수가 유지되도록 IndexedDB 에 보관합니다. */
const BADGE_DB = 'sb-badge-db';
const BADGE_STORE = 'kv';
const BADGE_KEY = 'unreadCount';

function badgeDb() {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') { reject(new Error('no_indexeddb')); return; }
      const req = indexedDB.open(BADGE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BADGE_STORE)) db.createObjectStore(BADGE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb_open_failed'));
      req.onblocked = () => reject(new Error('idb_blocked'));
    } catch (e) { reject(e); }
  });
}

function badgeGet() {
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readonly');
      const req = tx.objectStore(BADGE_STORE).get(BADGE_KEY);
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => reject(req.error || new Error('idb_get_failed'));
    } catch (e) { reject(e); }
  })).catch(() => 0);
}

function badgeSet(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  return badgeDb().then((db) => new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(BADGE_STORE, 'readwrite');
      tx.objectStore(BADGE_STORE).put(n, BADGE_KEY);
      tx.oncomplete = () => resolve(n);
      tx.onerror = () => reject(tx.error || new Error('idb_put_failed'));
    } catch (e) { reject(e); }
  })).catch(() => n);
}

// 푸시 1건 수신: 안 읽은 개수 +1 → iOS Badging API 로 앱 아이콘 배지에 숫자를 표시합니다.
async function incrementUnreadBadge() {
  const prev = await badgeGet();
  const next = prev + 1;
  await badgeSet(next);
  try {
    if (self.navigator && 'setAppBadge' in self.navigator) {
      self.navigator.setAppBadge(next).catch(() => {});
    }
  } catch (e) { /* Badging API 미지원(PC 브라우저 등)은 무시 */ }
  return next;
}

// 앱을 확인했을 때: 안 읽은 개수 0 · 앱 아이콘 배지 지우기 · 쌓인 알림 닫기(안드로이드 OS 배지도 함께 사라짐)
async function clearUnreadBadge() {
  await badgeSet(0);
  try {
    if (self.navigator && 'clearAppBadge' in self.navigator) {
      self.navigator.clearAppBadge().catch(() => {});
    }
  } catch (e) { /* 미지원은 무시 */ }
  try {
    const list = await self.registration.getNotifications();
    list.forEach((n) => { try { n.close(); } catch (e) {} });
  } catch (e) { /* 알림 조회 실패는 무시 */ }
}

self.addEventListener('push', (event) => {
  const data = readPushPayload(event);
  const title = (data.title && String(data.title)) || '저축은행 업권현황';
  const notificationId = readNotificationId(data);
  // 알림마다 고유 tag — 같은 tag 로 덮어쓰지 않고 안드로이드/One UI 에서 여러 알림이 쌓여
  // OS 숫자 배지가 1, 2, 3… 으로 올라갑니다(명시적 tag 가 있으면 그대로 사용).
  // 서버(api/send.js)는 tag 미지정 시 'sb-update' 를 보내므로 이를 "명시 안 됨" 으로 간주합니다.
  const explicitTag = (data.tag && String(data.tag)) || '';
  const tag = (explicitTag && explicitTag !== 'sb-update')
    ? explicitTag
    : (notificationId ? 'sb-' + notificationId : 'sb-update');
  const options = {
    body: (data.body && String(data.body)) || '새 소식이 올라왔습니다.',
    icon: data.icon || DEFAULT_ICON,
    badge: DEFAULT_ICON,
    tag,
    renotify: true,
    data: {
      url: (data.url && String(data.url)) || '/',
      // 클릭 집계용 — 없으면 추적 없이 열기만 합니다.
      notificationId,
      tag
    }
  };

  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options).catch(() => {
      // 일부 브라우저는 renotify/badge 를 지원하지 않습니다 — 최소 옵션으로 한 번 더
      return self.registration.showNotification(title, { body: options.body, icon: options.icon, tag: options.tag, data: options.data });
    }),
    incrementUnreadBadge()
  ]));
});

// 클릭 1건을 서버에 남깁니다. 실패해도 페이지 열기는 그대로 진행합니다.
async function reportClick(notification) {
  const data = (notification && notification.data) || {};
  const notificationId = readNotificationId({ data });
  if (!notificationId) return null;

  let endpoint = '';
  try {
    const sub = await self.registration.pushManager.getSubscription();
    if (sub && sub.endpoint) endpoint = sub.endpoint;
  } catch (e) { /* 구독이 없거나 조회 실패 — 총 클릭 수만 셉니다 */ }

  try {
    await fetch('/api/push-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notificationId,
        tag: (data.tag && String(data.tag)) || (notification.tag && String(notification.tag)) || '',
        endpoint
      }),
      keepalive: true,
      cache: 'no-store',
      credentials: 'omit'
    });
  } catch (e) { /* 집계 실패는 무시 — 창 열기는 계속 진행 */ }
  return null;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.url) || '/';
  let target;
  try {
    target = new URL(raw, self.location.origin).href;
  } catch (e) {
    target = self.location.origin + '/';
  }

  // 집계 요청을 먼저 띄우고(await 하지 않음) 창 열기를 병행합니다.
  // 집계가 실패·지연돼도 페이지 열기는 영향을 받지 않습니다.
  const click = reportClick(event.notification).catch(() => null);

  const opened = (async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // 1) 같은 주소가 이미 열려 있으면 그 창으로
    for (const client of windows) {
      if (client.url === target && 'focus' in client) {
        try { await client.focus(); return; } catch (e) {}
      }
    }
    // 2) 같은 사이트 창이 있으면 그 창을 해당 주소로 이동
    for (const client of windows) {
      let sameOrigin = false;
      try { sameOrigin = new URL(client.url).origin === self.location.origin; } catch (e) {}
      if (sameOrigin && 'navigate' in client) {
        try { await client.focus(); await client.navigate(target); return; } catch (e) {}
      }
    }
    // 3) 새 창
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })().catch(() => null);

  event.waitUntil(Promise.all([click, opened, clearUnreadBadge()]));
});

// 앱 화면(페이지)이 열리거나 포커스를 받으면 안 읽은 배지·알림을 지웁니다.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_BADGE') {
    event.waitUntil(clearUnreadBadge());
  }
});
