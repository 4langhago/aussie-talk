/**
 * 오프라인 모델을 공식 배포처에서 받아 해시를 확인하고 public/packs/ 로 조각낸다.
 *   npm run packs
 * 출처
 *   번역: Mozilla Firefox Translations (MPL-2.0) - npm @langle/mt-*, 원본 해시로 검증
 *   음성: Moonshine v2 tiny (en=MIT, ko=Moonshine Community License) - k2-fsa/sherpa-onnx 릴리스
 * 필요 도구: npm, curl, tar (macOS/리눅스 기본)
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const PART = 8 * 1024 * 1024;
const TMP = '.packs-tmp';
const OUT = 'public/packs';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const run = (cmd, args, cwd = TMP) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
mkdirSync(TMP, { recursive: true });

/** Mozilla 가 공개한 모델 해시(firefox-translations-models 의 metadata.json) */
const MT = {
  'ko-en': ['@langle/mt-ko-en@2026.1210.0', '7cb30cbc0a86e242084756445268a2346136771c92b884d9b4ebb077f67d5507'],
  'en-ko': ['@langle/mt-en-ko@2026.1125.0', 'ffe5ef2ce3f2e944055e35310bab186f6a70d533a0ee4394adf716a0e383afbb'],
};
const MT_ID = {
  'en-id': ['@langle/mt-en-id@2026.1125.0', 'f81f13eef703a4e0650ffc3138a0f4bab7b6c8bfd173ef1b7bda68d16b8bc7e8'],
};
Object.assign(MT, MT_ID);
/** npm 에 없는 방향은 Mozilla(Firefox) 공식 배포처에서 직접 받는다. */
const CDN = 'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/';
const IDEN = {
  model: ['411195b7-3320-4390-87b8-47efed847e45.bin', 'eeed3d8c2c78ec7011b31b2419e1d2dfdf2a7cc0ee0dbb1fcd164c934cb5d328'],
  lex: ['b1ef3f20-d635-454f-8936-9d9d9dc52a95.bin', '7a543087d4e9c1fe2f6b6f735b5e31aeadab80235e734c0388278722042ee3a2'],
  vocab: ['a166d34f-91f1-46aa-bd74-3f0698cade5d.spm', 'a2dd1462abd17cccbbf3fefc562131f06b293f8ff6a5efad73ebb0176810d835'],
};
const ASR = { ko: 'moonshine-tiny-ko', en: 'moonshine-tiny-en' };
const ASR_DATE = '2026-02-27';
const ASR_SHA = {
  ko: 'd3b6c5390a7859c9ef20ff4f20b0766fcbad1dc06c0f509fe4840a3a302112dc',
  en: '9ec31b342d8fa3240c3b81b8f82e1cf7e3ac467c93ca5a999b741d5887164f8d',
};

function mt(pair) {
  const [spec, expected] = MT[pair], dir = join(TMP, `mt-${pair}`);
  if (!existsSync(dir)) {
    const tgz = run('npm', ['pack', spec, '--silent']).split('\n').pop();
    mkdirSync(dir);
    run('tar', ['xzf', tgz, '-C', `mt-${pair}`, '--strip-components=1']);
  }
  const names = readdirSync(dir);
  const join_ = (prefix) => {
    const parts = names.filter((n) => n.startsWith(prefix)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return Buffer.concat(parts.map((n) => readFileSync(join(dir, n))));
  };
  const model = join_('model.');
  if (sha(model) !== expected) throw new Error(`${pair} 모델 해시 불일치`);
  const f = { [`mt-${pair}.model`]: model, [`mt-${pair}.lex`]: join_('lex.') };
  for (const v of ['vocab', 'srcvocab', 'trgvocab']) if (names.some((n) => n.startsWith(`${v}.`))) f[`mt-${pair}.${v}`] = join_(`${v}.`);
  return f;
}

/** 인니어→영어. 못 받으면 경고만 하고 뺀다(그 방향은 온라인에서만 번역). */
async function idEn() {
  const out = {};
  try {
    for (const [k, [f, hash]] of Object.entries(IDEN)) {
      const p = join(TMP, `iden.${k}`);
      if (!existsSync(p)) {
        const r = await fetch(CDN + f);
        if (!r.ok) throw new Error(`${k}: HTTP ${r.status}`);
        writeFileSync(p, Buffer.from(await r.arrayBuffer()));
      }
      out[`mt-id-en.${k}`] = readFileSync(p);
      if (sha(out[`mt-id-en.${k}`]) !== hash) throw new Error(`${k}: 해시 불일치`);
    }
    return out;
  } catch (e) {
    console.log(`::warning::인니어→영어 모델을 빼고 진행합니다: ${e.message}`);
    return {};
  }
}

function asr(lang) {
  const id = ASR[lang], name = `sherpa-onnx-${id}-quantized-${ASR_DATE}`, dir = join(TMP, name);
  if (!existsSync(dir)) {
    run('curl', ['-fsSLO', '--retry', '3', `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${name}.tar.bz2`]);
    if (sha(readFileSync(join(TMP, `${name}.tar.bz2`))) !== ASR_SHA[lang]) throw new Error(`${id} 해시 불일치`);
    run('tar', ['xjf', `${name}.tar.bz2`]);
  }
  const r = (f) => readFileSync(join(dir, f));
  return { [`${id}.encoder`]: r('encoder_model.ort'), [`${id}.decoder`]: r('decoder_model_merged.ort'), [`${id}.tokens`]: r('tokens.txt') };
}

function write(pack, groups) {
  const dir = join(OUT, pack);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const files = [];
  for (const [group, entries] of Object.entries(groups))
    for (const [name, data] of Object.entries(entries)) {
      const gz = gzipSync(data, { level: 9 }), parts = [];
      for (let i = 0; i < gz.length; i += PART) {
        const b = gz.subarray(i, i + PART), h = sha(b);
        const url = `${name}.${h.slice(0, 8)}.bin`; // 내용이 바뀌면 주소도 바뀐다
        writeFileSync(join(dir, url), b);
        parts.push({ url, bytes: b.length, sha256: h });
      }
      files.push({ name, group, size: data.length, parts });
    }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ version: '1', files }, null, 1));
  const mb = files.reduce((s, f) => s + f.parts.reduce((x, p) => x + p.bytes, 0), 0) / 1e6;
  console.log(`${pack}: ${mb.toFixed(1)} MB`);
}

const nm = (p) => readFileSync(join('node_modules', p));
write('engine', {
  text: { 'bergamot.wasm': nm('@anylang/bergamot-wasm/build/bergamot-translator-worker.wasm') },
  voice: { 'ort.wasm': nm('onnxruntime-web/dist/ort-wasm-simd-threaded.wasm') },
});
write('ko', { text: { ...mt('ko-en'), ...mt('en-ko') }, voice: asr('ko') });
write('en', { voice: asr('en') });
write('id', { text: { ...mt('en-id'), ...await idEn() } });
console.log('완료');
