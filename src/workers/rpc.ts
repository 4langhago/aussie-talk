/** 워커와 주고받는 최소한의 RPC. */
export class RpcWorker {
  private seq = 0;
  private waiting = new Map<number, { resolve(v: any): void; reject(e: Error): void }>();
  constructor(private worker: Worker) {
    worker.onmessage = ({ data }) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      this.waiting.delete(data.id);
      data.error ? w.reject(new Error(data.error)) : w.resolve(data.result);
    };
    worker.onerror = (e) => this.fail(new Error(e.message || '엔진이 멈췄습니다'));
  }
  call<T>(name: string, args: unknown, transfer: Transferable[] = []): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker.postMessage({ id, name, args }, transfer);
    });
  }
  terminate() { this.worker.terminate(); this.fail(new Error('엔진 종료')); }
  private fail(e: Error) { this.waiting.forEach((w) => w.reject(e)); this.waiting.clear(); }
}

export function serve(handlers: Record<string, (a: any) => unknown>) {
  self.onmessage = async ({ data }: MessageEvent) => {
    try {
      self.postMessage({ id: data.id, result: await handlers[data.name](data.args) });
    } catch (e) {
      self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
    }
  };
}
