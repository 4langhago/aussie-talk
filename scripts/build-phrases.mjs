/** data/*.txt -> src/phrasebooks/*.json. 뜻이 갈리는 중복 문장이 있으면 알려 준다. */
import { readFileSync, writeFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
const forms = (s) => s.split(';').map((x) => x.trim()).filter(Boolean);
const json = (o) => '{\n' + Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n';

const ko = {}, en = {}, categories = [], spokenByLocal = [];
let cat;
for (const l of lines('data/phrases.txt')) {
  if (l.startsWith('# ')) {
    const [, id, icon, label, title] = l.match(/^# (\S+) (\S+) (.+?) \| (.+)$/);
    categories.push((cat = { id, icon, label, title, chip: icon !== '-', phrases: [] }));
    continue;
  }
  const [k, e, extra] = l.replace(/^> /, '').split('|').map(forms);
  if (!k?.length || !e?.length || extra) throw new Error(`형식 오류: ${l}`);
  const id = `${cat.id}${cat.phrases.length + 1}`;
  cat.phrases.push(id);
  if (l.startsWith('> ')) spokenByLocal.push(id);
  ko[id] = { text: k[0], ...(k[1] && { alt: k.slice(1) }) };
  en[id] = { text: e[0], ...(e[1] && { alt: e.slice(1) }) };
}
writeFileSync('src/phrasebooks/ko.json', json(ko));
writeFileSync('src/phrasebooks/en.json', json(en));
writeFileSync('src/phrasebooks/index.json', JSON.stringify({ categories, spokenByLocal }, null, 1));

/** 단어: ko;다른말 | a coffee | coffee;alt | coffees   (some ~ 은 셀 수 없는 명사) */
const words = {};
let type;
for (const l of lines('data/words.txt')) {
  if (l.startsWith('# ')) { words[(type = l.slice(2).split(' ')[0])] = []; continue; }
  const [k, a, plain, pl] = l.split('|').map((x) => x?.trim());
  const bare = a.replace(/^(an?|some|the) /, '');
  const p = plain ? forms(plain) : [];
  words[type].push({ ko: forms(k), a, en: [bare, ...p], pl: pl || (/^some |^the /.test(a) || !/^an? /.test(a) ? bare : bare.replace(/(ch|sh|s|x)$/, '$1e') + 's') });
}
/** 문형: 입력 정규식 => 출력 */
const patterns = { ko: [], en: [] };
let dir;
for (const l of lines('data/patterns.txt')) {
  if (l.startsWith('# ')) { dir = l.slice(2, 4); continue; }
  const [from, to] = l.split(' => ').map((x) => x.trim());
  if (!to) throw new Error(`형식 오류: ${l}`);
  patterns[dir].push([from, to]);
}
writeFileSync('src/phrasebooks/grammar.ko-en.json', JSON.stringify({ words, patterns }));
const n = (o) => Object.values(o).reduce((s, v) => s + 1 + (v.alt?.length ?? 0), 0);
console.log(`문장 ${Object.keys(ko).length}개 (표현: 한 ${n(ko)}, 영 ${n(en)}), 단어 ${Object.values(words).flat().length}개, 문형 ${patterns.ko.length}+${patterns.en.length}개`);
