/** data/*.txt -> src/phrasebooks/*.json. 뜻이 갈리는 중복 문장이 있으면 알려 준다. */
import { readFileSync, writeFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
const forms = (s) => s.split(';').map((x) => x.trim()).filter(Boolean);
const json = (o) => '{\n' + Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n';

const ko = {}, en = {}, id = {}, categories = [], spokenByLocal = [], only = {};
let cat;
for (const l of lines('data/phrases.txt')) {
  if (l.startsWith('# ')) {
    const [, id, icon, label, title] = l.match(/^# (\S+) (\S+) (.+?) \| (.+)$/);
    categories.push((cat = { id, icon, label, title, chip: icon !== '-', phrases: [] }));
    continue;
  }
  const body = l.replace(/^> /, ''), tag = body.match(/^\[(\w+)\] /)?.[1];
  const [k, e, i, extra] = body.replace(/^\[\w+\] /, '').split('|').map(forms);
  if (!k?.length || !e?.length || extra) throw new Error(`형식 오류: ${l}`);
  const key = `${cat.id}${cat.phrases.length + 1}`;
  cat.phrases.push(key);
  if (l.startsWith('> ')) spokenByLocal.push(key);
  if (tag) only[key] = tag;
  for (const [book, f] of [[ko, k], [en, e], [id, i]]) if (f?.length) book[key] = { text: f[0], ...(f[1] && { alt: f.slice(1) }) };
}
writeFileSync('src/phrasebooks/ko.json', json(ko));
writeFileSync('src/phrasebooks/en.json', json(en));
writeFileSync('src/phrasebooks/id.json', json(id));
writeFileSync('src/phrasebooks/index.json', JSON.stringify({ categories, spokenByLocal, only }, null, 1));

/** 단어: ko;다른말 | a coffee | coffee;alt | coffees   (some ~ 은 셀 수 없는 명사) */
const words = {};
let type;
for (const l of lines('data/words.txt')) {
  if (l.startsWith('# ')) { words[(type = l.slice(2).split(' ')[0])] = []; continue; }
  const [k, a, plain, pl, ind] = l.split('|').map((x) => x?.trim());
  const bare = a.replace(/^(an?|some|the) /, '');
  const p = plain ? forms(plain) : [];
  words[type].push({ ko: forms(k), id: ind ? forms(ind) : [], a, en: [bare, ...p], pl: pl || (/^some |^the /.test(a) || !/^an? /.test(a) ? bare : bare.replace(/(ch|sh|s|x)$/, '$1e') + 's') });
}
/** 문형: 입력 정규식 => 출력 */
const patterns = { ko: [], en: [], id: [] };
let dir;
for (const l of lines('data/patterns.txt')) {
  if (l.startsWith('# ')) { dir = l.slice(2, 4); continue; }
  const [from, to] = l.split(' => ').map((x) => x.trim());
  if (!to) throw new Error(`형식 오류: ${l}`);
  const [first, second] = to.split(' || ');
  patterns[dir].push([from, dir === 'ko' ? { en: first, ...(second && { id: second }) } : { ko: first }]);
}
writeFileSync('src/phrasebooks/grammar.json', JSON.stringify({ words, patterns }));
const n = (o) => Object.values(o).reduce((s, v) => s + 1 + (v.alt?.length ?? 0), 0);
console.log(`문장 ${Object.keys(ko).length}개·인니 ${Object.keys(id).length}개 (표현: 한 ${n(ko)}, 영 ${n(en)}, 인니 ${n(id)}), 단어 ${Object.values(words).flat().length}개, 문형 ${patterns.ko.length}+${patterns.en.length}+${patterns.id.length}개`);
