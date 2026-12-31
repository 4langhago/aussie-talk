const words = (s: string) => s.split(/\s+/).filter(Boolean);
export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** 이미 번역해 넘긴 말(sent)을 뺀 나머지. 인식기가 "fifty five" -> "55", "오만원" -> "5만 원"처럼 고쳐 써도 두 번 넘기지 않는다. */
export function remainder(all: string, sent: string): string {
  if (!sent) return all;
  const b = words(all), target = norm(sent);
  // 띄어쓰기·부호만 다른 경우
  let acc = '';
  for (let i = 0; i < b.length; i++) { acc += norm(b[i]); if (acc === target) return b.slice(i + 1).join(' '); }
  // 앞부분을 고쳐 쓴 경우: 넘긴 말의 끝 단어를, 원래 있던 자리에서 가장 가까운 곳에서 찾아 그 뒤만 쓴다
  const a = words(sent).map(norm).filter(Boolean), nb = b.map(norm);
  for (let k = a.length - 1; k >= Math.max(0, a.length - 3); k--) {
    const at = nb.map((w, i) => (w === a[k] ? i : -1)).filter((i) => i >= 0).sort((x, y) => Math.abs(x - k) - Math.abs(y - k))[0];
    if (at !== undefined) return b.slice(at + a.length - k).join(' ');
  }
  if (/\d/.test(all) && norm(all).length <= target.length * 1.5) return ''; // 숫자 표기만 바뀜
  return nb.some((w) => a.includes(w)) ? '' : all; // 겹치는 말이 없으면 새 문장
}
