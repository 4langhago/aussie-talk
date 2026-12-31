/**
 * 대화 시뮬레이션: 앱과 같은 순서(문장집 → 문형 → 기기 모델)로 번역해 본다. 인터넷 번역은 쓰지 않는다.
 *   printf 'ko>id 얼마예요?\nid>ko Lima puluh ribu\n' | node scripts/simulate.mjs
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createServer } from 'vite';
import createBergamot from '@anylang/bergamot-wasm';
const s = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { matchPieces } = await s.ssrLoadModule('/src/core/phrasebook.ts');
const { standardise, localise } = await s.ssrLoadModule('/src/providers/polish.ts');
const wasm = readFileSync('node_modules/@anylang/bergamot-wasm/build/bergamot-translator-worker.wasm');
const engines = new Map();
const files = Object.fromEntries(['ko', 'en', 'id'].flatMap((l) => existsSync(`public/packs/${l}/manifest.json`)
  ? JSON.parse(readFileSync(`public/packs/${l}/manifest.json`)).files.map((f) => [f.name, f.parts.map((p) => `public/packs/${l}/${p.url}`)]) : []));
const load = (n) => gunzipSync(Buffer.concat(files[n].map((p) => readFileSync(p))));
async function mt(text, a, b) {
  const k = `mt-${a}-${b}`;
  if (!files[`${k}.model`]) return null;
  if (!engines.has(k)) {
    const e = await createBergamot({ wasmBinary: wasm });
    const mem = (buf, al) => { const m = new e.AlignedMemory(buf.length, al); m.getByteArrayView().set(new Int8Array(buf)); return m; };
    const v = new e.AlignedMemoryList();
    for (const x of ['vocab', 'srcvocab', 'trgvocab']) if (files[`${k}.${x}`]) v.push_back(mem(load(`${k}.${x}`), 64));
    const cfg = `beam-size: ${k === 'mt-ko-en' ? 4 : 1}\nnormalize: 1.0\nword-penalty: 0\ncpu-threads: 0\ngemm-precision: int8shiftAlphaAll\nskip-cost: true\nalignment: soft\nquiet: true\nquiet-translation: true\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 64\nmax-length-factor: 2.0\n`;
    engines.set(k, { e, m: new e.TranslationModel(cfg, mem(load(`${k}.model`), 256), mem(load(`${k}.lex`), 64), v, null), s: new e.BlockingService({ cacheSize: 0 }) });
  }
  const { e, m, s: svc } = engines.get(k), i = new e.VectorString(), o = new e.VectorResponseOptions();
  i.push_back(text); o.push_back({ alignment: false, html: false, qualityScores: false });
  return svc.translate(m, i, o).get(0).getTranslatedText();
}
for (const l of readFileSync(0, 'utf8').trim().split('\n')) {
  const [, a, b, text] = l.match(/^(\w\w)>(\w\w) (.+)$/) ?? [];
  if (!a) continue;
  const out = [], how = new Set();
  for (const p of matchPieces(text, a, b)) {
    if (p.hit) { out.push(p.hit); how.add('문장집'); continue; }
    let t = standardise(p.source, a);
    const route = files[`mt-${a}-${b}.model`] ? [[a, b]] : [[a, 'en'], ['en', b]];
    for (const [x, y] of route) t = t && await mt(t, x, y);
    out.push(t ? localise(t, p.source, b) : '(모델 없음: 온라인 전용)'); how.add('모델');
  }
  console.log(`${a}>${b} ${text}\n    => ${out.join(' ')}   [${[...how].join('+')}]`);
}
await s.close();
