import type { LanguagePack, STTEngine, STTSession } from '../core/types';
import { ENGINE_URL, hasPackFile, packStatus, readPackFile } from '../core/packs';
import { RpcWorker } from '../workers/rpc';

const MAX_SECONDS = 20;
/** iOS 는 탭 메모리 한도가 낮아 음성 모델을 한 언어만 올려 둔다. */
const KEEP = /iPhone|iPad|Macintosh.*Mobile/.test(navigator.userAgent) ? 1 : 2;

export class OnDeviceSTT implements STTEngine {
  readonly id = 'on-device';
  readonly requiresNetwork = false;
  private engines = new Map<string, Promise<RpcWorker>>();

  isReady(lang: LanguagePack) {
    return packStatus('voice').ready && hasPackFile(lang.offlinePackUrl, `${lang.speechModelId}.encoder`);
  }

  warmUp(lang: LanguagePack): Promise<RpcWorker> {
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

  async start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    cb.onState('preparing');
    const engine = this.warmUp(lang); // 말하는 동안 모델을 올린다
    engine.catch(() => {});
    const rec = await record();
    cb.onState('listening');
    return {
      cancel: () => void rec.stop(),
      stop: async () => {
        cb.onState('recognizing');
        const pcm = await rec.stop();
        if (!pcm) return '';
        return (await engine).call<string>('transcribe', { pcm }, [pcm.buffer]);
      },
    };
  }
}

async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const chunks: Float32Array[] = [];
  let total = 0;
  try {
    await ctx.audioWorklet.addModule('recorder.js');
    if (ctx.state === 'suspended') await ctx.resume();
    const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (total < MAX_SECONDS * ctx.sampleRate) { chunks.push(data); total += data.length; }
    };
    ctx.createMediaStreamSource(stream).connect(node);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw e;
  }
  let stopped: Promise<Float32Array<ArrayBuffer> | null> | null = null;
  return {
    stop: () => (stopped ??= (async () => {
      await new Promise((r) => setTimeout(r, 180)); // 말끝이 잘리지 않게 조금 더 듣는다
      stream.getTracks().forEach((t) => t.stop());
      const rate = ctx.sampleRate;
      void ctx.close();
      const raw = new Float32Array(total);
      let o = 0;
      for (const c of chunks) { raw.set(c, o); o += c.length; }
      if (total < rate * 0.3 || rms(raw) < 0.002) return null; // 너무 짧거나 무음
      return resample(raw, rate);
    })()),
  };
}

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

async function resample(raw: Float32Array<ArrayBuffer>, rate: number): Promise<Float32Array<ArrayBuffer>> {
  if (rate === 16000) return raw;
  const off = new OfflineAudioContext(1, Math.ceil((raw.length * 16000) / rate), 16000);
  const buf = off.createBuffer(1, raw.length, rate);
  buf.copyToChannel(raw, 0);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0).slice();
}
