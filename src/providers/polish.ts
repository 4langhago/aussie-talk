import { language } from '../languages/registry';

const compiled = new Map<Record<string, string>, RegExp>();
/** 사전 치환. 로마자는 단어 단위로만, 한글은 조사 때문에 부분 일치로 바꾼다. */
function swap(text: string, dict?: Record<string, string>) {
  if (!dict) return text;
  let re = compiled.get(dict);
  if (!re) {
    const alt = Object.keys(dict).sort((a, b) => b.length - a.length).map((w) => {
      const x = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return /^[\p{Script=Latin}\s'-]+$/u.test(w) ? `(?<![\\p{L}\\p{N}])${x}(?![\\p{L}\\p{N}])` : x;
    });
    compiled.set(dict, (re = new RegExp(alt.join('|'), 'giu')));
  }
  return text.replace(re, (m) => {
    const r = dict[m.toLowerCase()] ?? m;
    return /^\p{Lu}/u.test(m) ? r[0].toUpperCase() + r.slice(1) : r;
  });
}

const UNIT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TENS_RE = new RegExp(`\\b(${TENS.join('|')})(?:[ -](${UNIT.slice(1).join('|')}))?\\b`, 'gi');

/** 번역 전: 지역 표현과 말로 읽은 금액을 모델이 잘 아는 꼴로 바꾼다. */
export function standardise(text: string, lang: string) {
  let t = swap(text.replace(/[’‘]/g, "'"), language(lang).colloquial);
  if (lang === 'ko' && !/\?|나요|까요/.test(t)) t = t.replace(/(?<!제 |우리 |저희 |다른 )아이(가|는) /g, '제 아이$1 '); // 주어가 엉뚱하게 바뀌는 것을 줄인다
  if (lang === 'en') {
    t = t.replace(/,?\s+mate\b/gi, '')
      // forty two -> 42 (단, "seven thirty" 같은 시각은 그대로 둔다)
      .replace(TENS_RE, (m, a: string, b: string | undefined, at: number, all: string) =>
        !b && new RegExp(`\\b(${UNIT.slice(1).join('|')}|ten|eleven|twelve) $`, 'i').test(all.slice(0, at)) ? m
          : String((TENS.indexOf(a.toLowerCase()) + 2) * 10 + (b ? UNIT.indexOf(b.toLowerCase()) : 0)))
      .replace(/\b(\d+) dollars(?: and)? (\d{2})(?: cents)?\b/gi, '$$$1.$2'); // 42 dollars 50 -> $42.50
  }
  return t;
}

/** 번역 후: 호주에서 쓰는 단어로 바꾸고, 원문에 없던 오전/오후를 지운다. */
export function localise(out: string, source: string, lang: string) {
  let t = swap(out, language(lang).preferred);
  if (lang === 'en' && !/오전|오후|아침|점심|저녁|밤|새벽|낮|[ap]\.?m\b/i.test(source))
    t = t.replace(/\b(\d{1,2})(:\d{2})?\s?[ap]\.?m\b\.?/gi, (_, h, m) => (m ? h + m : `${h} o'clock`));
  if (lang === 'id') t = t.replace(/\b([Rr])upee\b/g, '$1upiah').replace(/\baku\b/g, 'saya').replace(/\bAku\b/g, 'Saya').replace(/\bkau\b/g, 'Anda').replace(/\bKau\b/g, 'Anda').replace(/\b([a-z]{3,}[^\W\d_])ku\b/g, (m, w) => (/^(?:buku|suku|kuku|paku|laku|saku|beku|siku|berlaku|perilaku)$/.test(m) ? m : `${w} saya`));
  if (lang === 'ko') t = t.replace(/(^|[.?!] |, )(?:당신은|나는|저는|우리는|당신이) /g, '$1').replace(/당신의 /g, '').replace(/(\d) (?=[가-힣%])/g, '$1'); // "10 분" -> "10분"
  return t;
}
