import index from '../phrasebooks/index.json';
import type { Suggestion } from './types';
import { canonEn, canonId, canonKo, translateByGrammar } from './grammar';

export interface Phrase { text: string; alt?: string[] }
type Book = Record<string, Phrase>;

// 앱 번들에 포함되므로 첫 실행부터, 모델을 받기 전에도 오프라인에서 동작한다.
const files = import.meta.glob<Book>(['../phrasebooks/*.json', '!../phrasebooks/index.json', '!../phrasebooks/grammar.json'], { eager: true, import: 'default' });
const books = new Map(Object.entries(files).map(([p, b]) => [p.match(/([^/]+)\.json$/)![1], b]));
const only: Record<string, string> = index.only;
const usable = (id: string, a: string, b: string) => !only[id] || only[id] === a || only[id] === b;
const byLocal = new Set<string>(index.spokenByLocal);

export const chips = index.categories.filter((c) => c.chip);

export const normalize = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/에요/g, '예요').replace(/되요/g, '돼요').replace(/[^\p{L}\p{N}']/gu, '');

interface Row { id: string; form: string; norm: string; grams: Set<string> }
const rows = new Map<string, Row[]>();

function grams(n: string) {
  const g = new Set<string>();
  for (let i = 0; i < n.length - 1; i++) g.add(n.slice(i, i + 2));
  return g;
}

function table(lang: string) {
  let r = rows.get(lang);
  if (!r) {
    r = [];
    for (const [id, p] of Object.entries(books.get(lang) ?? {}))
      for (const form of [p.text, ...(p.alt ?? [])]) {
        const norm = normalize(form);
        r.push({ id, form, norm, grams: grams(norm) });
      }
    rows.set(lang, r);
  }
  return r;
}

const isQ = (s: string) => /\?\s*$/.test(s);
/** 말투·군말·조동사 차이를 없앤 열쇠. "혹시 화장실 어디 있나요" = "화장실 어디 있어요" */
const loose = (s: string, lang: string) => lang === 'ko' ? canonKo(s)
  : lang === 'en' ? canonEn(s).replace(/^(?:could|would|will|may|can) (i|we|you)\b/, 'can $1').replace(/^can i (?:grab|have|get)\b/, 'can i get').replace(/ today$/, '').replace(/\b(?:just|really|actually) /g, '').replace(/[ '.]/g, '') : lang === 'id' ? canonId(s).replace(/ /g, '') : normalize(s);

/** 열쇠 -> [평서문 id, 의문문 id]. "괜찮아요."와 "괜찮아요?"는 다른 말이다. */
type Index = Map<string, [string?, string?]>;
const indexes = new Map<string, { strict: Index; loose: Index }>();
function indexFor(lang: string) {
  let x = indexes.get(lang);
  if (!x) {
    x = { strict: new Map(), loose: new Map() };
    const put = (m: Index, k: string, q: boolean, id: string) => {
      const e = m.get(k) ?? [];
      e[q ? 1 : 0] ??= id;
      m.set(k, e);
    };
    for (const [id, p] of Object.entries(books.get(lang) ?? {}))
      for (const f of [p.text, ...(p.alt ?? [])]) {
        // 영어 alt 는 물음표 없이 적으므로 대표 문장을 따른다
        const q = lang === 'en' && f !== p.text ? isQ(p.text) || /^(?:what|where|when|how|who|which|why|do|does|did|is|are|can|could|would|have|has|any|need|shall|should)\b/.test(f) : lang === 'id' ? isQ(p.text) : isQ(f);
        put(x.strict, normalize(f), q, id);
        put(x.loose, loose(f, lang), q, id);
      }
    indexes.set(lang, x);
  }
  return x;
}

/** 문장집에 있는 말이거나 문형에 정확히 맞을 때만 번역으로 인정한다. */
export function matchExact(text: string, from: string, to: string): string | null {
  const x = indexFor(from), q = isQ(text), dot = /[.!]\s*$/.test(text);
  for (const [m, k] of [[x.strict, normalize(text)], [x.loose, loose(text, from)]] as const) {
    if (!k) continue;
    const e = m.get(k);
    // 부호를 안 쳤거나 음성 인식이 잘못 붙였을 수 있어, 한 가지 뜻뿐이면 그대로 쓴다
    const id = q ? e?.[1] ?? e?.[0] : dot && /있어요[.!]\s*$/.test(text) ? e?.[0] : e?.[0] ?? e?.[1];
    const hit = id && books.get(to)?.[id]?.text;
    if (hit) return hit;
  }
  return translateByGrammar(text, from, to);
}

/** 여러 문장이면 하나씩 찾는다. 못 찾은 조각은 hit 가 null 이고 기기 모델이 맡는다. */
export function matchPieces(text: string, from: string, to: string): { source: string; hit: string | null }[] {
  const whole = matchExact(text, from, to);
  if (whole) return [{ source: text, hit: whole }];
  const out: { source: string; hit: string | null }[] = [];
  for (const s of text.match(/[^.?!。？！]+(?:[.?!。？！]+(?=\s|$)|[.?!](?=\S)[^.?!。？！]*)*[.?!。？！]*/g) ?? [text]) {
    const t = s.trim();
    if (!t) continue;
    const hit = matchExact(t, from, to);
    if (hit) { out.push({ source: t, hit }); continue; }
    // "네, 창가 자리로 주세요" / "Sorry, we're fully booked": 앞 토막과 뒤 문장이 둘 다 있으면 이어 붙인다
    const c = t.match(/^([^,]{1,14}),\s*(.+)$/) ?? t.match(/^(안녕하세요|감사합니다|죄송합니다|네|아니요)\s+(.+)$/);
    const a = c && matchExact(c[1], from, to), b = c && matchExact(c[2], from, to);
    if (a && b) out.push({ source: t, hit: `${a.replace(/[.]$/, '')}. ${b}` });
    else out.push({ source: t, hit: null });
  }
  return out;
}

/**
 * 비슷한 문장 추천. 부정어·숫자·알레르기 종류가 다를 수 있으므로
 * 절대 "번역 결과"로 자동 표시하지 않고, 사용자가 고르게 한다.
 */
export function suggest(text: string, from: string, to: string, limit = 3): Suggestion[] {
  const q = normalize(text);
  if (q.length < 2) return [];
  const qg = grams(q), best = new Map<string, Suggestion>();
  for (const r of table(from)) {
    if (!usable(r.id, from, to)) continue;
    let hit = 0;
    for (const g of qg) if (r.grams.has(g)) hit++;
    const score = (2 * hit) / (qg.size + r.grams.size) + (r.norm.includes(q) ? 0.3 : 0);
    if (score < 0.4 || score <= (best.get(r.id)?.score ?? 0)) continue;
    const target = books.get(to)?.[r.id]?.text;
    if (target) best.set(r.id, { id: r.id, source: books.get(from)![r.id].text, target, score });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** 퀵칩 목록. 여행자 언어일 땐 내가 할 말, 상대 언어일 땐 상대가 할 말을 먼저 보여 준다. */
export function phrasesFor(category: string, from: string, to: string, travellerSpeaks: boolean): Suggestion[] {
  const c = index.categories.find((x) => x.id === category);
  return (c?.phrases ?? [])
    .filter((id) => byLocal.has(id) !== travellerSpeaks && usable(id, from, to))
    .map((id) => ({ id, source: books.get(from)?.[id]?.text ?? '', target: books.get(to)?.[id]?.text ?? '', score: 1 }))
    .filter((p) => p.source && p.target);
}
