import type { LanguagePack, STTEngine, STTSession } from '../core/types';

const MAX_SECONDS = 20;
const PAUSE_MS = 750;      // 이만큼 조용하면 한 문장이 끝난 것으로 본다
type Pcm = Float32Array<ArrayBuffer>;

/** 마이크를 녹음해 통째로 인식하는 엔진의 공통 부분(기기 모델, Gemini). */
export abstract class RecorderSTT implements STTEngine {
  abstract readonly id: string;
  abstract readonly requiresNetwork: boolean;
  abstract isReady(lang: LanguagePack): boolean;
  protected prepare(_lang: LanguagePack): void {}
  protected abstract transcribe(pcm: Pcm, lang: LanguagePack): Promise<string>;

  async start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    cb.onState('preparing');
    this.prepare(lang);
    const rec = await record();
    cb.onState('listening');
    let queue = Promise.resolve();
    // 실시간 통역: 말이 끊길 때마다 그 부분만 인식해 넘긴다
    const timer = setInterval(() => {
      if (!cb.continuous?.() || !cb.onSegment) return;
      if (!rec.pausedAfterSpeech(PAUSE_MS) && !(rec.seconds() > 10 && rec.pausedAfterSpeech(180)) && rec.seconds() < MAX_SECONDS - 2) return; // 쉬지 않고 말하면 10초 뒤부터는 짧은 틈에서 나눈다
      const chunk = rec.take();
      queue = queue.then(async () => {
        const pcm = await chunk;
        const text = pcm && await this.transcribe(pcm, lang);
        if (text) cb.onSegment!(text);
      }).catch((e) => { console.warn('실시간 인식 실패', e); cb.onMiss?.(); });
    }, 150);
    return {
      cancel: () => { clearInterval(timer); void rec.stop(); },
      stop: async () => {
        clearInterval(timer);
        cb.onState('recognizing');
        const pcm = await rec.stop();
        await queue;
        return pcm ? this.transcribe(pcm, lang) : '';
      },
    };
  }
}

async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const rate = ctx.sampleRate;
  let chunks: Float32Array[] = [], total = 0;
  let peak = 0.01, spoke = false, lastLoud = 0;
  try {
    await ctx.audioWorklet.addModule('recorder.js');
    if (ctx.state === 'suspended') await ctx.resume();
    const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (total >= MAX_SECONDS * rate) return;
      chunks.push(data);
      total += data.length;
      const level = rms(data);
      peak = Math.max(peak * 0.9995, level);
      if (level > Math.max(0.006, peak * 0.12)) { spoke = true; lastLoud = performance.now(); }
    };
    ctx.createMediaStreamSource(stream).connect(node);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw e;
  }
  const take = async (): Promise<Pcm | null> => {
    const raw = new Float32Array(total);
    let o = 0;
    for (const c of chunks) { raw.set(c, o); o += c.length; }
    chunks = []; total = 0; spoke = false;
    return raw.length < rate * 0.3 || rms(raw) < 0.002 ? null : resample(raw, rate); // 너무 짧거나 무음
  };
  let stopped: Promise<Pcm | null> | null = null;
  return {
    take,
    seconds: () => total / rate,
    pausedAfterSpeech: (ms: number) => spoke && performance.now() - lastLoud > ms,
    stop: () => (stopped ??= (async () => {
      await new Promise((r) => setTimeout(r, 180)); // 말끝이 잘리지 않게 조금 더 듣는다
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      return take();
    })()),
  };
}

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / (a.length || 1));

async function resample(raw: Pcm, rate: number): Promise<Pcm> {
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
