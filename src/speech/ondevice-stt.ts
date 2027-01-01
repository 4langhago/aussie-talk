import type { LanguagePack } from '../core/types';
import { ENGINE_URL, fileReady, readPackFile } from '../core/packs';
import { lowMemory, runHeavy } from '../core/memory';
import { RpcWorker } from '../workers/rpc';
import { RecorderSTT } from './recorder-stt';

/** iOS 는 탭 메모리 한도가 낮아 음성 모델을 한 언어만 올려 둔다. */
const KEEP = lowMemory ? 1 : 2;

/** 인터넷 없이 쓰는 음성 인식(Moonshine). 한국어·영어만 있다. */
export class OnDeviceSTT extends RecorderSTT {
  readonly id = 'on-device';
  readonly requiresNetwork = false;
  private engines = new Map<string, Promise<RpcWorker>>();

  isReady(lang: LanguagePack) {
    return !!lang.speechModelId && fileReady(ENGINE_URL, 'ort.wasm')
      && ['encoder', 'decoder', 'tokens'].every((x) => fileReady(lang.offlinePackUrl, `${lang.speechModelId}.${x}`));
  }
  protected prepare(lang: LanguagePack) { if (!lowMemory) this.warmUp(lang).catch(() => {}); } // 말하는 동안 모델을 올린다
  protected async transcribe(pcm: Float32Array<ArrayBuffer>, lang: LanguagePack) {
    return runHeavy(`asr-${lang.code}`, () => {
      const p = this.engines.get(lang.code);
      this.engines.delete(lang.code);
      void p?.then((w) => w.terminate(), () => {});
    }, async () => (await this.warmUp(lang)).call<string>('transcribe', { pcm }, [pcm.buffer]));
  }

  private warmUp(lang: LanguagePack): Promise<RpcWorker> {
    const hit = this.engines.get(lang.code);
    if (hit) { this.engines.delete(lang.code); this.engines.set(lang.code, hit); return hit; }
    while (this.engines.size >= KEEP) {
      const [old, w] = this.engines.entries().next().value!;
      this.engines.delete(old);
      void w.then((x) => x.terminate(), () => {});
    }
    const p = this.load(lang);
    p.catch(() => this.engines.delete(lang.code));
    this.engines.set(lang.code, p);
    return p;
  }

  private async load(lang: LanguagePack) {
    const f = (x: string) => readPackFile(lang.offlinePackUrl, `${lang.speechModelId}.${x}`);
    const [wasm, encoder, decoder, tokens] = await Promise.all([
      readPackFile(ENGINE_URL, 'ort.wasm'), f('encoder'), f('decoder'), f('tokens')]);
    const w = new RpcWorker(new Worker(new URL('../workers/asr.worker.ts', import.meta.url), { type: 'module' }));
    await w.call('load', { wasm, encoder, decoder, tokens }, [wasm, encoder, decoder, tokens]);
    return w;
  }
}
