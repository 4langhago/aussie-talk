import index from '../phrasebooks/index.json';
import type { Suggestion } from './types';

export interface Phrase { text: string; alt?: string[] }
type Book = Record<string, Phrase>;

// 앱 번들에 포함되므로 첫 실행부터, 모델을 받기 전에도 오프라인에서 동작한다.
const files = import.meta.glob<Book>(['../phrasebooks/*.json', '!../phrasebooks/index.json'], { eager: true, import: 'default' });
const books = new Map(Object.entries(files).map(([p, b]) => [p.match(/([^/]+)\.json$/)![1], b]));
const byLocal = new Set<string>(index.spokenByLocal);

export const chips = index.categories.filter((c) => c.chip);

export const normalize = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/에요/g, '예요').replace(/되요/g, '돼요').replace(/[^\p{L}\p{N}']/gu, '');

interface Row { id: string; form: string; norm: string; grams: Set<string> }
const rows = new Map<string, Row[]>();
const exact = new Map<string, Map<string, string>>();

function grams(n: string) {
  const g = new Set<string>();
  for (let i = 0; i < n.length - 1; i++) g.add(n.slice(i, i + 2));
  return g;
}

function table(lang: string) {
  let r = rows.get(lang);
  if (!r) {
    r = [];
    const ex = new Map<string, string>();
    for (const [id, p] of Object.entries(books.get(lang) ?? {}))
      for (const form of [p.text, ...(p.alt ?? [])]) {
        const norm = normalize(form);
        r.push({ id, form, norm, grams: grams(norm) });
        ex.set(norm, id);
      }
    rows.set(lang, r);
    exact.set(lang, ex);
  }
  return r;
}

/** 완전히 같은 문장일 때만 번역으로 인정한다. */
export function matchExact(text: string, from: string, to: string): string | null {
  table(from);
  const id = exact.get(from)!.get(normalize(text));
  return (id && books.get(to)?.[id]?.text) || null;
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
    .filter((id) => byLocal.has(id) !== travellerSpeaks)
    .map((id) => ({ id, source: books.get(from)?.[id]?.text ?? '', target: books.get(to)?.[id]?.text ?? '', score: 1 }))
    .filter((p) => p.source && p.target);
}
