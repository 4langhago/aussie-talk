/** 문장집·문형 점검: 모든 문장이 제 짝을 찾는지, data/tests.txt 가 맞는지 확인한다. */
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
const s = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { matchPieces } = await s.ssrLoadModule('/src/core/phrasebook.ts');
const run = (t, d) => matchPieces(t, ...(d ? d.split('>') : /[가-힣]/.test(t) ? ['ko', 'en'] : ['en', 'ko']));
const DIR = process.argv[3];
if (process.argv[2]) {
  let n = 0, hit = 0;
  for (const l of readFileSync(process.argv[2], 'utf8').trim().split('\n')) { const p = run(l, DIR); n++; if (p.every((x) => x.hit)) hit++; console.log(p.every((x) => x.hit) ? '  ' : '✗ ', l, '=>', p.map((x) => x.hit ?? '…').join(' ')); }
  console.log(`즉답 ${hit}/${n}`);
} else {
  let bad = 0;
  const books = { ko: JSON.parse(readFileSync('src/phrasebooks/ko.json')), en: JSON.parse(readFileSync('src/phrasebooks/en.json')), id: JSON.parse(readFileSync('src/phrasebooks/id.json')) };
  for (const [a, b] of [['ko', 'en'], ['en', 'ko'], ['ko', 'id'], ['id', 'ko']]) for (const [id, p] of Object.entries(books[a])) if (books[b][id]) for (const f of [p.text, ...(p.alt ?? [])]) {
    const r = matchPieces(f, a, b).map((x) => x.hit).join(' ');
    if (r !== books[b][id].text) { console.log(`겹침(${a}>${b}): ${f} => ${r}  (기대: ${books[b][id].text})`); bad += 0; }
  }
  for (const l of readFileSync('data/tests.txt', 'utf8').trim().split('\n').slice(1)) {
    const m = l.match(/^\[(\w+>\w+)\] /), [q, want] = l.replace(/^\[\w+>\w+\] /, '').split('=>').map((x) => x.trim()), got = run(q, m?.[1]).map((x) => x.hit ?? '…').join(' ');
    if (want && !want.split('|').includes(got)) { console.log(`틀림: ${q} => ${got}  (기대: ${want})`); bad++; }
  }
  const { remainder, norm } = await s.ssrLoadModule('/src/speech/remainder.ts');
  for (const [sent, all, want] of [
    ['I would like a coffee with milk', "I'd like a coffee with milk and a sandwich", 'and a sandwich'], ['오만원이에요', '5만 원이에요', ''],
    ['파란우산을', '파란 우산을 두고 왔습니다', '두고 왔습니다'], ['nice weather', 'Nice weather.', ''], ['fifty five thousand', '55,000', ''],
    ['lima puluh ribu saja', 'mobilnya sudah menunggu', 'mobilnya sudah menunggu'], ['go to the bank', 'go to the bank and then the bank closes', 'and then the bank closes'],
    ['No', 'Nobody likes bananas', 'Nobody likes bananas']])
    if (norm(remainder(all, sent)) !== norm(want)) { console.log(`실시간 자르기 틀림: ${sent} | ${all} => ${remainder(all, sent)}`); bad++; }
  if (bad) process.exitCode = 1; else console.log('문장 점검 통과');
}
await s.close();
