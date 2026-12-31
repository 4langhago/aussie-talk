import { languages, language } from '../languages/registry';

/** 화면 전체가 공유하는 상태는 번역 방향과 설정 하나뿐이다. */
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 비공개 모드 */ } };

const order = ['ko', 'en', 'id'];
const codes = languages().map((l) => l.code).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
export const HOME = codes.includes('ko') ? 'ko' : codes[0]; // 여행자 언어
const subs = new Set<() => void>();

const saved = (read('pair') ?? '').split('-');
let [from, to] = saved.length === 2 && saved.every((c) => codes.includes(c)) && saved[0] !== saved[1] ? saved : [HOME, codes.find((c) => c !== HOME)!];

export const state = {
  get from() { return language(from); },
  get to() { return language(to); },
  set(f: string, t: string) {
    if (f === t) [f, t] = [to, from]; // 반대쪽 언어를 고르면 방향을 바꾸는 뜻으로 본다
    if (f === from && t === to) { subs.forEach((s) => s()); return; }
    from = f; to = t;
    write('pair', `${from}-${to}`);
    subs.forEach((s) => s());
  },
  /** 마이크 버튼 자리는 방향과 무관하게 고정: 왼쪽은 내 언어 */
  get sides() { return (to === HOME ? [to, from] : from === HOME ? [from, to] : [from, to].sort()).map(language); },
  swap() { this.set(to, from); },
  subscribe(fn: () => void) { subs.add(fn); },
  get autoSpeak() { return read('autoSpeak') !== '0'; },
  set autoSpeak(v: boolean) { write('autoSpeak', v ? '1' : '0'); },
};
