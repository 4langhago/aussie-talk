/** dist 의 앱 파일 목록으로 서비스워커를 만든다. 모델 팩은 앱이 직접 관리하므로 제외. */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
// onnxruntime 이 끼워 넣는 15MB wasm 은 음성팩에 따로 있으므로 뺀다.
for (const f of readdirSync('dist/assets')) if (f.endsWith('.wasm')) rmSync(`dist/assets/${f}`);

const skip = /^(packs\/|sw\.js$|ping\.txt$)|\.wasm$/;
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile()).map((d) => `${d.parentPath}/${d.name}`.replace(/^dist\//, '')).filter((f) => !skip.test(f)).sort();
const hash = createHash('sha256');
files.forEach((f) => hash.update(f).update(readFileSync(`dist/${f}`)));
const v = hash.digest('hex').slice(0, 12);
writeFileSync('dist/sw.js', `const CACHE = 'app-${v}';
const FILES = ${JSON.stringify(['./', ...files])};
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
`);
console.log(`sw.js: ${files.length}개 파일, 버전 ${v}`);
