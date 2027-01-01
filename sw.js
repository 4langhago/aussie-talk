const CACHE = 'app-0f4c756c2813';
const FILES = ["./","assets/asr.worker-BezSB63j.js","assets/index-DQzExdRc.js","assets/index-zW8yVjSD.css","assets/mt.worker-D5J2ntM3.js","config.json","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","index.html","manifest.webmanifest","recorder.js"];
self.addEventListener('install', (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('app-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('/ping.txt')) return;
  // 앱 파일은 항상 저장본을 먼저 쓴다. 네트워크 상태와 무관하게 실행 속도가 같다.
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true, ignoreVary: true })
    .then((r) => r ?? (e.request.mode === 'navigate' ? c.match('./', { ignoreVary: true }) : undefined))
    .then((r) => r ?? fetch(e.request))));
});
