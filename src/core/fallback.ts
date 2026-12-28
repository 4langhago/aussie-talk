/**
 * 폴백 체인: 준비 안 된 단계는 기다리지 않고 건너뛰고,
 * 실패하거나 제한 시간을 넘기면 즉시 다음 단계로 간다.
 */
export interface Step<T> {
  id: string;
  ready: () => boolean;
  timeoutMs: number;
  run: (signal: AbortSignal) => Promise<T>;
  onFail?: (e: unknown) => void;
}

export class ChainExhausted extends Error {
  constructor(readonly causes: { id: string; error: unknown }[]) {
    super(`모든 경로 실패: ${causes.map((c) => c.id).join(', ') || '준비된 엔진 없음'}`);
  }
}

export async function runChain<T>(steps: Step<T>[], outer?: AbortSignal): Promise<{ value: T; id: string }> {
  const causes: { id: string; error: unknown }[] = [];
  for (const step of steps) {
    outer?.throwIfAborted();
    if (!step.ready()) continue;
    try {
      return { value: await withTimeout(step.run, step.timeoutMs, outer), id: step.id };
    } catch (error) {
      if (outer?.aborted) throw error;
      causes.push({ id: step.id, error });
      step.onFail?.(error);
    }
  }
  throw new ChainExhausted(causes);
}

export function withTimeout<T>(run: (s: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => { ctl.abort(); reject(new DOMException('timeout', 'TimeoutError')); }, ms);
    const onAbort = () => { ctl.abort(); clearTimeout(timer); reject(new DOMException('aborted', 'AbortError')); };
    outer?.addEventListener('abort', onAbort, { once: true });
    run(ctl.signal).then(resolve, reject).finally(() => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    });
  });
}
