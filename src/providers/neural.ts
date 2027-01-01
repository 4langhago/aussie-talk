import type { TranslateRequest, TranslationProvider } from '../core/types';
import { ENGINE_URL, findPair, hasPackFile, fileReady, readPackFile } from '../core/packs';
import { crashedLastTime, lowMemory, runHeavy } from '../core/memory';
import { network } from '../core/network';
import { RpcWorker } from '../workers/rpc';
import { localise, standardise } from './polish';

/** 빔 폭. 한→영은 넓힐 때 시간·숫자 오역이 줄어 4, 영→한은 차이가 없어 1(최고 속도). */
const BEAM: Record<string, number> = { 'ko-en': 4 };

/** 기기 안에서 도는 신경망 번역(Mozilla Firefox 번역 모델 + Bergamot WASM). */
const HUB = 'en';
/** 폰 메모리를 지키려고 모델을 이만큼만 올려 둔다. 한↔인니는 영어를 거쳐 4개가 필요하다. */
const MAX_LOADED = 4;

export class NeuralProvider implements TranslationProvider {
  readonly id = 'neural' as const;
  readonly requiresNetwork = false;
  private loading = new Map<string, Promise<RpcWorker>>();

  /** 직접 번역 모델이 없으면 영어를 거친다: 한→영→인니 */
  private route(from: string, to: string): [string, string][] | null {
    if (findPair(from, to)) return [[from, to]];
    return findPair(from, HUB) && findPair(HUB, to) ? [[from, HUB], [HUB, to]] : null;
  }
  isReady(from: string, to: string) {
    if (crashedLastTime && network.online) return false; // 지난번에 모델 때문에 꺼졌다면 인터넷이 없을 때만 쓴다
    return !!this.route(from, to)?.every(([a, b]) => fileReady(findPair(a, b)!, `mt-${a}-${b}.model`)) && fileReady(ENGINE_URL, 'bergamot.wasm');
  }
  async warmRoute(from: string, to: string) { if (!lowMemory) for (const [a, b] of this.route(from, to) ?? []) await this.warmUp(a, b); }

  /** 앱이 뜬 직후 유휴 시간에 미리 올려 두면 첫 번역도 기다리지 않는다. */
  warmUp(from: string, to: string): Promise<RpcWorker> {
    const pair = `${from}-${to}`;
    let p = this.loading.get(pair);
    if (p) { this.loading.delete(pair); this.loading.set(pair, p); }
    else {
      while (this.loading.size >= MAX_LOADED) {
        const [old, w] = this.loading.entries().next().value!;
        this.loading.delete(old);
        void w.then((x) => x.terminate(), () => {});
      }
      p = this.load(from, to);
      p.catch(() => this.loading.delete(pair));
      this.loading.set(pair, p);
    }
    return p;
  }

  private async load(from: string, to: string) {
    const url = findPair(from, to);
    if (!url) throw new Error('오프라인 번역 모델이 없습니다');
    const n = `mt-${from}-${to}`;
    const vocabNames = hasPackFile(url, `${n}.vocab`) ? [`${n}.vocab`] : [`${n}.srcvocab`, `${n}.trgvocab`];
    const [wasm, model, lex, ...vocabs] = await Promise.all([
      readPackFile(ENGINE_URL, 'bergamot.wasm'),
      ...[`${n}.model`, `${n}.lex`, ...vocabNames].map((f) => readPackFile(url, f)),
    ]);
    const w = new RpcWorker(new Worker(new URL('../workers/mt.worker.ts', import.meta.url), { type: 'module' }));
    await w.call('load', { wasm, model, lex, vocabs, beam: BEAM[`${from}-${to}`] ?? 1 }, [wasm, model, lex, ...vocabs]);
    if (!lowMemory) await w.call('translate', { text: from === 'ko' ? '안녕하세요' : 'Hello' }); // 첫 추론 지연 제거
    return w;
  }

  async translate({ text, from, to }: TranslateRequest) {
    let t = standardise(text, from);
    for (const [a, b] of this.route(from, to) ?? []) t = await this.step(t, a, b);
    return localise(t, text, to);
  }

  private unload(pair: string) {
    const p = this.loading.get(pair);
    this.loading.delete(pair);
    void p?.then((w) => w.terminate(), () => {});
  }

  private step(text: string, from: string, to: string) {
    const pair = `${from}-${to}`;
    return runHeavy(`mt-${pair}`, () => this.unload(pair), () => this.infer(text, from, to));
  }

  private async infer(text: string, from: string, to: string) {
    const w = await this.warmUp(from, to);
    try {
      return await w.call<string>('translate', { text });
    } catch (e) {
      // 워커가 죽었으면 다음 요청 때 새로 띄운다.
      w.terminate();
      this.loading.delete(`${from}-${to}`);
      throw e;
    }
  }
}
