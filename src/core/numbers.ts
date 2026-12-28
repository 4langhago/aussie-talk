const EN = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 } as Record<string, number>;
const KO = ['', '한|하나|일', '두|둘|이', '세|셋|삼|석', '네|넷|사|넉', '다섯|오', '여섯|육', '일곱|칠', '여덟|팔', '아홉|구', '열|십', '열한|십일', '열두|십이'];

/** 원문의 아라비아 숫자가 번역문에 (숫자든 말이든) 모두 남아 있는지 본다. */
export function numbersKept(source: string, out: string): boolean {
  const nums = (s: string) => s.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+/g)?.map(Number) ?? [];
  const have = new Set(nums(out));
  const words = out.toLowerCase().match(/[a-z]+/g) ?? [];
  words.forEach((w, i) => {
    if (EN.includes(w)) have.add(EN.indexOf(w));
    if (TENS[w]) { have.add(TENS[w]); const u = EN.indexOf(words[i + 1] ?? ''); if (u > 0 && u < 10) have.add(TENS[w] + u); }
  });
  return nums(source).every((n) => have.has(n) || (KO[n] ? new RegExp(KO[n]).test(out) : false));
}
