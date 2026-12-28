/// <reference lib="webworker" />
// 기기 내 음성 인식(Moonshine v2 tiny). 16kHz 원음 -> 인코더 -> 디코더(KV 캐시) 탐욕 디코딩.
import * as ort from 'onnxruntime-web/wasm';
import { serve } from './rpc';

interface Net { enc: ort.InferenceSession; dec: ort.InferenceSession; tokens: Uint8Array[] }
let net: Net | null = null;
const BOS = 1, EOS = 2;

const ones = (n: number) => new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]);

function parseTokens(buf: ArrayBuffer): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const line of new TextDecoder().decode(buf).split('\n')) {
    const [b64, id] = line.trim().split(/\s+/);
    if (id !== undefined) out[+id] = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }
  return out;
}

function detokenize(ids: number[], tokens: Uint8Array[]): string {
  const td = new TextDecoder();
  const bytes: number[] = [];
  for (const id of ids) {
    const piece = td.decode(tokens[id]);
    const byte = piece.match(/^<0x([0-9A-F]{2})>$/);
    if (byte) bytes.push(parseInt(byte[1], 16));
    else if (!/^<.*>$/.test(piece)) bytes.push(...tokens[id]);
  }
  return td.decode(Uint8Array.from(bytes)).replace(/▁/g, ' ').replace(/\s+/g, ' ').trim();
}

serve({
  async load({ wasm, encoder, decoder, tokens }: Record<string, ArrayBuffer>) {
    ort.env.wasm.numThreads = 1; // 멀티스레드는 COOP/COEP 헤더가 필요해 정적 호스팅에서 못 쓴다
    ort.env.wasm.wasmBinary = wasm;
    const opt: ort.InferenceSession.SessionOptions = { executionProviders: ['wasm'] };
    net = {
      enc: await ort.InferenceSession.create(new Uint8Array(encoder), opt),
      dec: await ort.InferenceSession.create(new Uint8Array(decoder), opt),
      tokens: parseTokens(tokens),
    };
  },

  async transcribe({ pcm }: { pcm: Float32Array }) {
    if (!net) throw new Error('음성 모델이 준비되지 않았습니다');
    const out: string[] = [];
    for (const chunk of split(pcm)) out.push(await decode(net, chunk));
    return out.join(' ').trim();
  },
});

const RATE = 16000, FRAME = 320;       // 20ms
const MAX = 8 * RATE, MIN = 4 * RATE;  // 모델은 약 9초를 넘기면 오류가 난다

/** 앞뒤 무음을 잘라 내고, 8초가 넘으면 4~8초 사이 가장 조용한 곳에서 나눈다. */
function split(pcm: Float32Array): Float32Array[] {
  const n = Math.floor(pcm.length / FRAME), level = new Float32Array(n);
  let peak = 0;
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) e += pcm[i] * pcm[i];
    level[f] = Math.sqrt(e / FRAME);
    peak = Math.max(peak, level[f]);
  }
  const floor = Math.max(0.002, peak * 0.04);
  let a = level.findIndex((x) => x > floor), b = level.findLastIndex((x) => x > floor);
  if (a < 0) return [];
  a = Math.max(0, a - 10) * FRAME;              // 여유 0.2초
  b = Math.min(pcm.length, (b + 15) * FRAME);
  const out: Float32Array[] = [];
  while (b - a > MAX) {
    let cut = (a + MIN) / FRAME | 0;
    for (let f = cut; f < (a + MAX) / FRAME - 1; f++) if (level[f] < level[cut]) cut = f;
    out.push(pcm.slice(a, cut * FRAME));
    a = cut * FRAME;
  }
  if (b - a > RATE * 0.25) out.push(pcm.slice(a, b));
  return out;
}

async function decode({ enc, dec, tokens }: Net, pcm: Float32Array): Promise<string> {
  const n = pcm.length;
  const { last_hidden_state: hidden } = await enc.run({
    input_values: new ort.Tensor('float32', pcm, [1, n]), attention_mask: ones(n),
  });
  const [, frames, dim] = hidden.dims;
  const heads = 8, headDim = dim / heads;
  const kvNames = dec.inputNames.filter((k) => k.startsWith('past_key_values'));
  const past: Record<string, ort.Tensor> = {};
  for (const k of kvNames) past[k] = new ort.Tensor('float32', new Float32Array(0), [1, heads, 0, headDim]);

  const ids = [BOS];
  const limit = Math.ceil((n / RATE) * 13) + 8; // 초당 토큰 상한: 잡음에서 같은 말을 반복하는 현상 방지
  for (let step = 0; step < limit; step++) {
    const out = await dec.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.of(BigInt(ids[ids.length - 1])), [1, 1]),
      encoder_hidden_states: hidden,
      encoder_attention_mask: ones(frames),
      use_cache_branch: new ort.Tensor('bool', Uint8Array.of(step ? 1 : 0), [1]),
      ...past,
    });
    const logits = out.logits.data as Float32Array;
    let best = 0;
    for (let i = 1; i < logits.length; i++) if (logits[i] > logits[best]) best = i;
    if (best === EOS) break;
    ids.push(best);
    for (const k of kvNames) {
      if (step && k.includes('encoder')) continue; // 교차 어텐션 캐시는 첫 단계 값을 재사용
      past[k] = out[k.replace('past_key_values', 'present')];
    }
  }
  return detokenize(ids.slice(1), tokens);
}
