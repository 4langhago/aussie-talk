import type { LanguagePack } from '../core/types';

// languages/*.json 을 넣기만 하면 자동 등록된다. 코드 수정 불필요.
const modules = import.meta.glob<LanguagePack>('./*.json', { eager: true, import: 'default' });

const packs = new Map<string, LanguagePack>();
for (const p of Object.values(modules)) if (p.enabled) packs.set(p.code, p);

export const languages = (): LanguagePack[] => [...packs.values()];

export function language(code: string): LanguagePack {
  const p = packs.get(code);
  if (!p) throw new Error(`언어팩 없음: ${code}`);
  return p;
}

/** 입력 글자로 언어 추정. 한글이 하나라도 있으면 한국어처럼, 더 특수한 문자를 우선한다. */
export function detectLanguage(text: string, candidates: string[]): string | null {
  const latinLast = [...candidates].sort((a, b) =>
    Number(language(a).scriptPattern.includes('A-Z')) - Number(language(b).scriptPattern.includes('A-Z')));
  return latinLast.find((c) => new RegExp(language(c).scriptPattern).test(text)) ?? null;
}
