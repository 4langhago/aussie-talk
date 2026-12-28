/**
 * 오프라인 감지.
 * navigator.onLine 은 "공유기에 붙어 있음"만 뜻해서(호텔·공항 와이파이 로그인 전 등)
 * 실제 도달 확인(ping)과 요청 실패 신고(reportFailure)를 함께 쓴다.
 * 어떤 번역 요청도 이 확인을 기다리지 않는다. 항상 마지막으로 아는 값을 즉시 쓴다.
 */
type Listener = (online: boolean) => void;

const PING_URL = 'ping.txt';
const PING_TIMEOUT = 2500;

class Network {
  private value = navigator.onLine;
  private listeners = new Set<Listener>();
  private checking: Promise<boolean> | null = null;

  get online() { return this.value; }

  start() {
    addEventListener('offline', () => this.set(false));
    addEventListener('online', () => void this.check());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void this.check(); });
    // 오프라인으로 판단한 동안만 주기적으로 복구를 확인한다(배터리 절약).
    setInterval(() => { if (!this.value && navigator.onLine && !document.hidden) void this.check(); }, 15000);
    void this.check();
  }

  onChange(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** 온라인 엔진이 실패하면 호출. 즉시 오프라인 경로로 바꾸고 뒤에서 재확인한다. */
  reportFailure() { this.set(false); void this.check(); }

  check(): Promise<boolean> {
    if (!navigator.onLine) { this.set(false); return Promise.resolve(false); }
    this.checking ??= fetch(`${PING_URL}?t=${Date.now()}`, {
      cache: 'no-store', signal: AbortSignal.timeout(PING_TIMEOUT),
    })
      .then(async (r) => r.ok && (await r.text()).trim() === 'aussie-talk') // 와이파이 로그인 페이지를 걸러낸다
      .catch(() => false)
      .then((ok) => { this.set(ok); return ok; })
      .finally(() => { this.checking = null; });
    return this.checking;
  }

  private set(v: boolean) {
    if (v === this.value) return;
    this.value = v;
    this.listeners.forEach((l) => l(v));
  }
}

export const network = new Network();
