/// <reference lib="webworker" />
// 번역 방향 하나당 워커 하나. 한 런타임에 모델을 바꿔 끼우면 불안정하므로 분리한다.
import createBergamot from '@anylang/bergamot-wasm';
import { serve } from './rpc';

const config = (beam: number) => `beam-size: ${beam}
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;

let engine: any, model: any, service: any;

serve({
  async load({ wasm, model: m, lex, vocabs, beam }: { beam: number; wasm: ArrayBuffer; model: ArrayBuffer; lex: ArrayBuffer; vocabs: ArrayBuffer[] }) {
    engine = await createBergamot({ wasmBinary: new Uint8Array(wasm) } as any);
    const mem = (b: ArrayBuffer, align: number) => {
      const a = new engine.AlignedMemory(b.byteLength, align);
      a.getByteArrayView().set(new Int8Array(b));
      return a;
    };
    const list = new engine.AlignedMemoryList();
    vocabs.forEach((v) => list.push_back(mem(v, 64)));
    model = new engine.TranslationModel(config(beam), mem(m, 256), mem(lex, 64), list, null);
    service = new engine.BlockingService({ cacheSize: 0 });
  },
  translate({ text }: { text: string }) {
    const input = new engine.VectorString(), options = new engine.VectorResponseOptions();
    input.push_back(text);
    options.push_back({ alignment: false, html: false, qualityScores: false });
    const res = service.translate(model, input, options);
    const out = res.get(0).getTranslatedText();
    res.delete(); input.delete(); options.delete();
    return out;
  },
});
