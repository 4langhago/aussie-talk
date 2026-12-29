/** 번역 결과 로컬 캐시. 메모리 -> IndexedDB. 서버로 보내지 않는다. */
const DB = 'aussie-talk-2'; // 문장·보정 규칙이 크게 바뀌면 올려서 옛 번역을 버린다
const STORE = 'translations';
const MAX = 2000;

export interface Entry { text: string; provider: 'neural' | 'cloud'; at: number }

const mem = new Map<string, Entry>();
let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null); // 비공개 모드 등: 메모리 캐시만 사용
    } catch { resolve(null); }
  });
  return db;
}

const key = (from: string, to: string, text: string) => `${from}>${to}|${text}`;

/** 앱 시작 직후 유휴 시간에 최근 번역을 메모리로 올려, 이후 조회를 동기로 만든다. */
export async function warmCache() {
  const d = await open();
  if (!d) return;
  const store = d.transaction(STORE, 'readwrite').objectStore(STORE);
  const keys = store.getAllKeys(), vals = store.getAll();
  vals.onsuccess = () => {
    const rows = (keys.result as string[]).map((k, i) => [k, vals.result[i] as Entry] as const)
      .sort((a, b) => b[1].at - a[1].at);
    rows.slice(MAX).forEach(([k]) => store.delete(k));
    rows.slice(0, MAX).forEach(([k, v]) => { if (!mem.has(k)) mem.set(k, v); });
  };
}

export const getCached = (from: string, to: string, text: string) => mem.get(key(from, to, text));

export async function putCached(from: string, to: string, text: string, value: string, provider: Entry['provider']) {
  const k = key(from, to, text), e: Entry = { text: value, provider, at: Date.now() };
  mem.set(k, e);
  const d = await open();
  try { d?.transaction(STORE, 'readwrite').objectStore(STORE).put(e, k); } catch { /* 저장 공간 부족: 무시 */ }
}

export async function clearCache() {
  mem.clear();
  const d = await open();
  d?.transaction(STORE, 'readwrite').objectStore(STORE).clear();
}
