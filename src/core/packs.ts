import { languages } from '../languages/registry';

/** 오프라인 모델 저장소. 8MB 조각으로 받아 Cache Storage 에 두고, 끊기면 이어받는다. */
const CACHE = 'offline-packs-v1';
export const ENGINE_URL = 'packs/engine/manifest.json';

export type Group = 'text' | 'voice';
interface PackFile { name: string; group: Group; size: number; parts: { url: string; bytes: number; sha256: string }[] }
interface Manifest { version: string; files: PackFile[] }

export interface PackStatus { ready: boolean; have: number; total: number; error?: string; busy: boolean }

const manifests = new Map<string, Manifest>();
const status: Record<Group, PackStatus> = {
  text: { ready: false, have: 0, total: 0, busy: false },
  voice: { ready: false, have: 0, total: 0, busy: false },
};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const packStatus = (g: Group) => status[g];
export const onPackChange = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };

let active = languages().map((l) => l.code).slice(0, 2);
/** 지금 고른 두 언어에 필요한 파일만 센다. 인니어를 안 쓰면 인니어 팩을 받지 않는다. */
export function setActiveLanguages(codes: string[]) { active = codes; return refreshPacks(); }
const packUrls = () => [ENGINE_URL, ...languages().filter((l) => active.includes(l.code)).map((l) => l.offlinePackUrl)];
const abs = (manifest: string, part: string) => new URL(part, new URL(manifest, document.baseURI)).href;

/** 처음엔 캐시된 목록으로 즉시 판단하고, 없을 때만 네트워크에서 가져온다. */
async function loadManifests(cache: Cache) {
  await Promise.all(packUrls().map(async (u) => {
    if (manifests.has(u)) return;
    let r = await cache.match(new URL(u, document.baseURI).href);
    if (!r) {
      r = await fetch(u);
      if (!r.ok) throw new Error(`목록을 받지 못했습니다 (${r.status})`);
      await cache.put(new URL(u, document.baseURI).href, r.clone());
    }
    manifests.set(u, await r.json());
  }));
}

function* partsOf(group: Group) {
  for (const [m, man] of manifests) if (packUrls().includes(m))
    for (const f of man.files) if (f.group === group)
      for (const p of f.parts) yield { ...p, url: abs(m, p.url) };
}

export async function refreshPacks() {
  try {
    const cache = await caches.open(CACHE);
    await loadManifests(cache);
    const have = new Set((await cache.keys()).map((r) => r.url));
    for (const g of ['text', 'voice'] as Group[]) {
      let got = 0, total = 0;
      for (const p of partsOf(g)) { total += p.bytes; if (have.has(p.url)) got += p.bytes; }
      Object.assign(status[g], { have: got, total, ready: total > 0 && got === total, error: undefined });
    }
  } catch (e) {
    for (const s of Object.values(status)) Object.assign(s, { ready: false, error: message(e) });
  }
  emit();
}

export async function downloadPack(group: Group) {
  const s = status[group];
  if (s.busy || s.ready) return;
  Object.assign(s, { busy: true, error: undefined });
  emit();
  try {
    void navigator.storage?.persist?.();
    const cache = await caches.open(CACHE);
    await loadManifests(cache);
    const have = new Set((await cache.keys()).map((r) => r.url));
    const todo = [...partsOf(group)].filter((p) => !have.has(p.url));
    const next = async (): Promise<void> => {
      const p = todo.shift();
      if (!p) return;
      const r = await fetch(p.url);
      if (!r.ok) throw new Error(`내려받기 실패 (${r.status})`);
      const buf = await r.arrayBuffer();
      if (await sha256(buf) !== p.sha256) throw new Error('파일이 손상되어 다시 받아야 합니다');
      await cache.put(p.url, new Response(buf));
      s.have += p.bytes;
      emit();
      return next();
    };
    await Promise.all([next(), next(), next()]);
  } catch (e) {
    s.error = message(e);
  }
  const failed = s.error;
  s.busy = false;
  await refreshPacks();
  if (failed && !s.ready) { s.error = failed; emit(); }
}

export async function deletePacks() {
  await caches.delete(CACHE);
  manifests.clear();
  location.reload();
}

/** 조각을 합치고 압축을 풀어 하나의 버퍼로 돌려준다. */
export async function readPackFile(manifestUrl: string, name: string): Promise<ArrayBuffer> {
  const f = manifests.get(manifestUrl)?.files.find((x) => x.name === name);
  if (!f) throw new Error(`팩에 없는 파일: ${name}`);
  const cache = await caches.open(CACHE);
  const parts = await Promise.all(f.parts.map(async (p) => {
    const r = await cache.match(abs(manifestUrl, p.url));
    if (!r) throw new Error(`저장되지 않은 파일: ${name}`);
    return r.blob();
  }));
  const out = new Uint8Array(f.size);
  let off = 0;
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.set(value, off);
    off += value.length;
  }
  if (off !== f.size) throw new Error(`크기 불일치: ${name}`);
  return out.buffer;
}

export const hasPackFile = (manifestUrl: string, name: string) =>
  !!manifests.get(manifestUrl)?.files.some((f) => f.name === name);

/** 어느 언어팩에 이 번역 방향 모델이 들어 있는지 찾는다. */
export const findPair = (from: string, to: string) =>
  languages().map((l) => l.offlinePackUrl).find((u) => hasPackFile(u, `mt-${from}-${to}.model`)) ?? null;

async function sha256(b: ArrayBuffer) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  return Array.from(h, (x) => x.toString(16).padStart(2, '0')).join('');
}
function message(e: unknown) {
  if (e instanceof DOMException && e.name === 'QuotaExceededError') return '저장 공간이 부족합니다';
  if (e instanceof TypeError) return '연결이 끊겼습니다. 다시 누르면 이어받습니다';
  return e instanceof Error ? e.message : String(e);
}
