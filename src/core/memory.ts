/**
 * 폰 메모리 보호. 번역 모델 하나가 500~700MB 를 쓰므로 아이폰에서 둘 이상 올리면 앱이 강제 종료된다.
 * 메모리가 적은 기기에서는 무거운 엔진(번역 방향별 모델, 음성 모델)을 한 번에 하나만 둔다.
 */
const ua = navigator.userAgent;
const force = new URLSearchParams(location.search).get('lowmem'); // 시험용: ?lowmem=1
export const lowMemory = force ? force === '1'
  : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || ((navigator as any).deviceMemory ?? 8) <= 4;

const KEY = 'heavyLoading';
const store = (v: string | null) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* 비공개 모드 */ } };
/** 지난번에 모델을 쓰다가 앱이 강제 종료됐는가 */
export const crashedLastTime = (() => { try { return !!localStorage.getItem(KEY); } catch { return false; } })();
store(null);
// 사용자가 직접 닫은 것은 강제 종료가 아니다
addEventListener('pagehide', () => store(null));

let owner = '', release: (() => void) | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** job 을 실행한다. 메모리가 적으면 앞 작업이 끝나길 기다리고, 다른 엔진을 내린 뒤에 실행한다. */
export function runHeavy<T>(id: string, unload: () => void, job: () => Promise<T>): Promise<T> {
  if (!lowMemory) return job();
  const run = async () => {
    if (owner !== id) {
      release?.();
      if (release) await new Promise((r) => setTimeout(r, 200)); // 내린 메모리가 반환될 틈
      owner = id; release = unload;
    }
    store(id);
    try { return await job(); } finally { store(null); }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}
