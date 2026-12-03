/* Triplan service worker — 오프라인 열람 지원
 * - /_next/static, 아이콘 등 정적 자원: cache-first (파일명에 해시가 있어 안전)
 * - 페이지 이동(HTML): network-first, 실패 시 캐시 → 그래도 없으면 /offline
 * - GET /api/trips/:token : network-first, 실패 시 마지막 응답
 *   (실제 데이터의 주 저장소는 localStorage 스냅샷이며, 이것은 보조 수단)
 * - 그 외 API(POST/PUT/PATCH/DELETE, AI 호출)는 가로채지 않는다
 */
const VERSION = "v2";
const STATIC = `triplan-static-${VERSION}`;
const PAGES = `triplan-pages-${VERSION}`;
const DATA = `triplan-data-${VERSION}`;
const PRECACHE = ["/", "/offline", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(PAGES).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.endsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) {
      // 캐시에서 꺼낸 응답임을 표시 → 앱이 오프라인 상태로 인식
      const headers = new Headers(hit.headers);
      headers.set("x-triplan-offline", "1");
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
    if (fallbackUrl) {
      const fb = await caches.match(fallbackUrl);
      if (fb) return fb;
    }
    throw e;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(svg|png|webmanifest|woff2?)$/.test(url.pathname)) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (/^\/api\/trips\/[^/]+$/.test(url.pathname)) {
    if (url.searchParams.has("rev")) return; // 변경 감지 폴링은 캐시하지 않음
    event.respondWith(networkFirst(req, DATA));
    return;
  }
  if (url.pathname.startsWith("/api/")) return;

  // Next.js 클라이언트 내비게이션(RSC)과 일반 페이지 요청
  if (req.mode === "navigate" || req.headers.get("RSC") === "1") {
    event.respondWith(networkFirst(req, PAGES, req.mode === "navigate" ? "/offline" : null));
  }
});
