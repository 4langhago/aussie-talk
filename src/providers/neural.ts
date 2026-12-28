import type { TranslateRequest, TranslationProvider } from '../core/types';
import { ENGINE_URL, findPair, hasPackFile, packStatus, readPackFile } from '../core/packs';
import { RpcWorker } from '../workers/rpc';
import { language } from '../languages/registry';
import { localise, standardise } from './polish';

/** 빔 폭. 한→영은 넓힐 때 시간·숫자 오역이 줄어 4, 영→한은 차이가 없어 1(최고 속도). */
const BEAM: Record<string, number> = { 'ko-en': 4 };

/** 기기 안에서 도는 신경망 번역(Mozilla Firefox 번역 모델 + Bergamot WASM). */
export class NeuralProvider implements TranslationProvider {
  readonly id = 'neural' as const;
  readonly requiresNetwork = false;
  private loading = new Map<string, Promise<RpcWorker>>();
  private loaded = new Set<string>();

  isReady(from: string, to: string) { return packStatus('text').ready && !!findPair(from, to); }
  isLoaded(from: string, to: string) { return this.loaded.has(`${from}-${to}`); }

  /** 앱이 뜬 직후 유휴 시간에 미리 올려 두면 첫 번역도 기다리지 않는다. */
  warmUp(from: string, to: string): Promise<RpcWorker> {
    const pair = `${from}-${to}`;
    let p = this.loading.get(pair);
    if (!p) {
      p = this.load(from, to);
      p.then(() => this.loaded.add(pair), () => this.loading.delete(pair));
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
    await w.call('translate', { text: language(from).code === 'ko' ? '안녕하세요' : 'Hello' }); // 첫 추론 지연 제거
    return w;
  }

  async translate({ text, from, to }: TranslateRequest) {
    const w = await this.warmUp(from, to);
    try {
      return localise(await w.call<string>('translate', { text: standardise(text, from) }), text, to);
    } catch (e) {
      // 워커가 죽었으면 다음 요청 때 새로 띄운다.
      w.terminate();
      this.loading.delete(`${from}-${to}`);
      this.loaded.delete(`${from}-${to}`);
      throw e;
    }
  }
}
