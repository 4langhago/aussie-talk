import { languages, language } from '../languages/registry';

/** 화면 전체가 공유하는 상태는 번역 방향과 설정 하나뿐이다. */
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 비공개 모드 */ } };

const codes = languages().map((l) => l.code);
export const HOME = codes.includes('ko') ? 'ko' : codes[0]; // 여행자 언어
const subs = new Set<() => void>();

let from = HOME;
let to = codes.find((c) => c !== HOME)!;

export const state = {
  get from() { return language(from); },
  get to() { return language(to); },
  set(f: string, t: string) {
    if (f === t) t = codes.find((c) => c !== f)!;
    if (f === from && t === to) return;
    from = f; to = t;
    subs.forEach((s) => s());
  },
  swap() { this.set(to, from); },
  subscribe(fn: () => void) { subs.add(fn); },
  get autoSpeak() { return read('autoSpeak') !== '0'; },
  set autoSpeak(v: boolean) { write('autoSpeak', v ? '1' : '0'); },
};
