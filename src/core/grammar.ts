import data from '../phrasebooks/grammar.json';

/**
 * 문형 엔진: "{음식} {수}잔 주세요" 같은 틀에 단어·숫자·시각을 끼워 번역한다.
 * 틀 전체가 정확히 맞을 때만 답하므로, 모델과 달리 뜻을 지어내지 않는다.
 */
type Lang = 'ko' | 'en' | 'id';
interface Word { ko: string[]; id: string[]; a: string; en: string[]; pl: string }
const words = data.words as Record<string, Word[]>;
const patterns = data.patterns as unknown as Record<Lang, [string, Partial<Record<Lang, string>>][]>;

// ── 정규화 ───────────────────────────────────────────
/** 뜻이 같은 어미·군말을 하나로 모은다. 부정·시제는 건드리지 않는다. */
export function canonKo(s: string): string {
  let t = s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}:.%]/gu, ' ').replace(/[.:](?!\d)/g, ' ');
  t = ` ${t.replace(/\s+/g, ' ')} `;
  t = t.replace(/ (?:저기요|혹시|음|어|그|좀|그럼|그러면|그런데|근데|실례지만|실례합니다만|죄송한데|죄송하지만|죄송한데요|저는|제가|저희는|저희|우리는|지금|여기요) (?=\S)/g, ' ')
    .replace(/ (?:좀|혹시) /g, ' ').replace(/\s+/g, '');
  return t
    .replace(/에요/g, '예요').replace(/되요/g, '돼요')
    .replace(/(?:주시겠어요|주시겠습니까|주실래요|주실수있나요|주실수있어요|주실수있을까요|주십시오|줄래요|주시면감사하겠습니다|주면안돼요|부탁드려요|부탁드립니다|부탁합니다)$/, (m) => (m.startsWith('부탁') ? '부탁해요' : '주세요'))
    .replace(/(?:있나요|있습니까|있을까요|있으세요|있으신가요|있으십니까|있는지요|계세요)$/, '있어요')
    .replace(/(?:인가요|입니까|일까요|이죠|인가요)$/, '예요').replace(/입니다$/, '예요')
    .replace(/가능한가요$|가능할까요$|가능합니까$/, '가능해요').replace(/(?:되나요|될까요|됩니까|되겠습니까|됩니다|되죠)$/, '돼요')
    .replace(/(?:하나요|합니까)$/, '해요').replace(/가나요$|갑니까$|가죠$/, '가요').replace(/걸리나요$|걸립니까$|걸릴까요$/, '걸려요')
    .replace(/여나요$|엽니까$/, '열어요').replace(/닫나요$|닫습니까$/, '닫아요').replace(/나오나요$/, '나와요').replace(/오나요$/, '와요').replace(/타나요$/, '타요').replace(/사나요$/, '사요')
    .replace(/들어가나요$/, '들어가요').replace(/먹나요$/, '먹어요')
    .replace(/싶습니다$|싶은데요$|싶어서요$/, '싶어요').replace(/했습니다$|했는데요$/, '했어요').replace(/([었았렸났왔켰])(?:습니다|는데요)$/, '$1어요')
    .replace(/있습니다$|있는데요$/, '있어요').replace(/없습니다$|없나요$|없는데요$/, '없어요').replace(/안됩니다$/, '안돼요')
    .replace(/거예요$|겁니다$|려고요$/, (m) => (m === '려고요' ? '려고해요' : '거예요')).replace(/아픕니다$|아픈데요$/, '아파요')
    .replace(/해야되/g, '해야하').replace(/가면돼요$/, '가요').replace(/이예요$/, '예요').replace(/이요$/, '이요');
}

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TENS_RE = new RegExp(`\\b(${TENS.join('|')})(?:[ -](${UNITS.slice(1, 10).join('|')}))?\\b`, 'g');
const UNITS_RE = new RegExp(`\\b(${UNITS.join('|')})\\b`, 'g');

export function canonEn(s: string): string {
  let t = s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}'$:.%]/gu, ' ').replace(/[.:](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  for (let p = ''; p !== t;) {
    p = t;
    t = t.replace(/^(?:hi|hey|hello|so|ok|okay|well|um|uh|oh|ah|alright|right|and|yeah|excuse me|sorry|please|look|now) (?=\S+ \S)/, '')
      .replace(/ (?:please|mate|love|sir|madam|ma'am|darl|guys|sorry|thanks|though|then)$/, '');
  }
  return t.replace(/\bi would\b/g, "i'd").replace(/\b(it|that|there|what|where|how|he|she) is\b/g, "$1's").replace(/\b(you|we|they) are\b/g, "$1're")
    .replace(/\bi am\b/g, "i'm").replace(/\b(it|that|you|i|we) will\b/g, "$1'll").replace(/\bdo not\b/g, "don't").replace(/\b(is|was|has|have|can|ca|did|does|are) ?not\b/g, "$1n't").replace(/\bcannot\b/g, "can't")
    .replace(/\b(we|i|you) have (run|sold|got|lost|been)\b/g, "$1've $2").replace(/\bdo you guys\b/g, 'do you').replace(/\bwi fi\b|\bwifi\b/g, 'wi fi');
}

const digits = (t: string) => t
  .replace(/\bonce\b/g, '1 times').replace(/\btwice\b/g, '2 times').replace(/\bhalf an hour\b/g, '30 minutes').replace(/\ba couple of\b/g, '2')
  .replace(/\bnoon\b/g, '12 pm').replace(/\bmidnight\b/g, '12 am').replace(/\bhalf past (\w+)\b/g, '$1 30').replace(/\bquarter past (\w+)\b/g, '$1 15')
  .replace(TENS_RE, (_, a, b) => String((TENS.indexOf(a) + 2) * 10 + (b ? UNITS.indexOf(b) : 0))).replace(UNITS_RE, (w) => String(UNITS.indexOf(w)))
  .replace(/\b(\d) hundred(?: and)?(?: (\d{1,2}))?\b/g, (_, a, b) => String(+a * 100 + (+b || 0)))
  .replace(/\b(\d+) times\b/g, '$1 times');

// ── 인도네시아어 ─────────────────────────────────────
const ID_N: Record<string, number> = { nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000, sejuta: 1000000 };
const ID_WORDS = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh'];
const ID_SLANG: Record<string, string> = { nggak: 'tidak', enggak: 'tidak', gak: 'tidak', ga: 'tidak', ngga: 'tidak', ndak: 'tidak', tak: 'tidak', udah: 'sudah', aja: 'saja', gimana: 'bagaimana', kalo: 'kalau', dimana: 'di mana', kemana: 'ke mana', pake: 'pakai', silahkan: 'silakan', makasih: 'terima kasih', gapapa: 'tidak apa apa', setelah: 'sesudah' };

/** "lima puluh ribu", "50.000", "50 ribu", "50k" -> 50000 */
function idDigits(t: string): string {
  t = t.replace(/\brp\.? ?(?=\d)/g, '').replace(/\brupiah\b/g, '').replace(/\b(\d{1,3}(?:[.,]\d{3})+)\b/g, (m) => m.replace(/[.,]/g, ''))
    .replace(/\b(\d+)[.,](\d) ?juta\b/g, (_, a, b) => String(+a * 1e6 + +b * 1e5)).replace(/\b(\d+) ?(?:k|rb)\b/g, (_, a) => String(+a * 1000)).replace(/\b(\d{1,2})[.:](\d\d)\b/g, '$1 $2');
  const out: string[] = [];
  let total = 0, cur = 0, on = false;
  const flush = () => { if (on) out.push(String(total + cur)); total = cur = 0; on = false; };
  // "dua juta lima ratus"는 말할 때 250만을 뜻한다
  t = t.replace(/\bjuta ((?:\w+) ratus)(?! (?:ribu|\w+ puluh|\w+ ribu))\b/g, 'juta $1 ribu');
  const ws = t.split(/\s+/).filter(Boolean);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    // "75 ribu satu"(하나에 7만 5천)처럼 값 뒤에 오는 작은 수는 수량이다. "dua seratus ribu"도 두 개에 10만.
    if (w in ID_N && ID_N[w] < 1000) {
      const joins = /^(?:puluh|belas|ratus|ribu)$/.test(ws[i + 1] ?? '');
      if (on && ((total && !cur && !joins && !ws.slice(i + 1).includes('ribu')) || (w === 'seratus' && cur > 0 && cur < 10))) flush();
      cur += ID_N[w]; on = true;
    }
    else if (on && w === 'belas') cur += 10;
    else if (on && w === 'puluh') cur = cur - (cur % 10) + (cur % 10) * 10;
    else if (on && w === 'ratus') cur *= 100;
    else if (w === 'seribu') { total += 1000; on = true; }
    else if (w === 'sejuta') { total += 1e6; on = true; }
    else if (on && w === 'ribu') { total += cur * 1000; cur = 0; }
    else if (on && w === 'juta') { total += cur * 1e6; cur = 0; }
    else if (/^\d+$/.test(w) && /^(?:ribu|juta|ratus|puluh)$/.test(ws[i + 1] ?? '')) { cur += +w; on = true; }
    else { flush(); out.push(w); }
  }
  flush();
  return out.join(' ').replace(/\bjam setengah (\d+)\b/g, (_, h) => `jam ${+h === 1 ? 12 : h - 1} 30`) // setengah delapan = 7시 반
    .replace(/\bjam (\d+) lewat (\d+)\b/g, 'jam $1 $2').replace(/\bjam (\d+) kurang (\d+)\b/g, (_, h, m) => `jam ${h - 1} ${60 - m}`);
}

export function canonId(s: string): string {
  let t = ` ${s.toLowerCase().replace(/-/g, ' ').replace(/[^\p{L}\p{N}.,:%]/gu, ' ').replace(/[.,:](?!\d)/g, ' ').replace(/\s+/g, ' ').trim()} `;
  t = t.replace(/[a-z]+/g, (w) => (w in ID_SLANG ? ID_SLANG[w] : w));
  // 부르는 말·추임새
  t = t.replace(/ (?:ya|dong|sih|nih|kok|deh|kan|pak|bapak|bu|mas|mbak|kak|kakak|bang|bli|mbok|mister|om|anda|lho|loh|oh|eh|halo) (?=\S)/g, ' ').replace(/ (?:ya|dong|sih|nih|kok|deh|kan|pak|bu|mas|mbak|kak|kakak|bang|bli|mbok|mister|om|lho|loh|terima kasih) $/, ' ').replace(/^ (?:permisi|maaf|baik|ok|oke) (?=\S+ \S)/, ' ');
  return t.replace(/\b([a-z]{4,})nya\b/g, (m, w) => (/^(?:biasa|hanya|tanya|punya)/.test(m) ? m : w)).replace(/\s+/g, ' ').trim();
}

// ── 한국어 수·시각 ───────────────────────────────────
const NATIVE = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한', '열두'];
const KN: Record<string, number> = {};
NATIVE.forEach((w, i) => { if (i) KN[w] = i; });
Object.assign(KN, { 하나: 1, 둘: 2, 셋: 3, 넷: 4, 스무: 20 });
for (let i = 3; i < 10; i++) KN[`열${NATIVE[i]}`] = 10 + i;
const SINO = '일이삼사오육칠팔구';
for (let i = 1; i < 100; i++) {
  const w = (i >= 20 ? SINO[(i / 10 | 0) - 1] : '') + (i >= 10 ? '십' : '') + (i % 10 ? SINO[i % 10 - 1] : '');
  if (!(w in KN)) KN[w] = i;
}
const KN_RE = `\\d{1,4}|${Object.keys(KN).sort((a, b) => b.length - a.length).join('|')}`;
const num = (s: string) => (/^\d/.test(s) ? +s : KN[s]);
const EN_N = (n: number) => (n > 0 && n < 11 ? UNITS[n] : String(n));

const KO_TIME = `(?:오전|오후|아침|점심|저녁|밤|새벽)?(?:${KN_RE})시(?:반|(?:${KN_RE})분)?`;
function timeKoEn(s: string): string {
  const [, part, h, m] = s.match(new RegExp(`^(오전|오후|아침|점심|저녁|밤|새벽)?(${KN_RE})시(반|(?:${KN_RE})분)?$`))!;
  const hour = num(h), min = !m ? 0 : m === '반' ? 30 : num(m.slice(0, -1));
  if (hour > 12) return `${hour}:${String(min).padStart(2, '0')}`;
  const c = min ? `${hour}:${String(min).padStart(2, '0')}` : `${hour}`;
  if (!part) return min ? c : `${c} o'clock`;
  if (part === '점심') return `${c} pm`;
  if (part === '밤') return `${c} ${hour === 12 || hour < 5 ? 'am' : 'pm'}`;
  return `${c} ${/오전|아침|새벽/.test(part) ? 'am' : 'pm'}`;
}
function timeEnKo(s: string): string {
  const [, h, m, ap] = s.match(/^(\d{1,2})(?:[: ](\d\d))?(?: ?(am|pm|o'clock))?$/)!;
  const part = ap === 'am' ? '오전 ' : ap === 'pm' ? '오후 ' : '';
  return `${part}${+h}시${m && +m ? ` ${+m}분` : ''}`;
}
function timeKo(s: string): { part?: string; hour: number; min: number } {
  const [, part, h, m] = s.match(new RegExp(`^(오전|오후|아침|점심|저녁|밤|새벽)?(${KN_RE})시(반|(?:${KN_RE})분)?$`))!;
  return { part, hour: num(h), min: !m ? 0 : m === '반' ? 30 : num(m.slice(0, -1)) };
}
function timeKoId(s: string): string {
  const { part, hour, min } = timeKo(s), c = `jam ${hour}${min ? `.${String(min).padStart(2, '0')}` : ''}`;
  if (!part) return c;
  if (/오전|아침|새벽/.test(part)) return `${c} pagi`;
  if (/저녁|밤/.test(part)) return `${c} malam`;
  return `${c} ${hour === 12 || hour < 3 ? 'siang' : hour < 7 ? 'sore' : 'malam'}`;
}
function timeIdKo(s: string): string {
  const [, h, m, p] = s.match(/^(?:jam |pukul )(\d{1,2})(?: (\d\d))?(?: (pagi|siang|sore|malam))?$/)!;
  const part = !p ? '' : p === 'pagi' || (p === 'siang' && +h < 12 && +h > 9) ? '오전 ' : '오후 ';
  return `${part}${+h}시${m && +m ? ` ${+m}분` : ''}`;
}
/** 50000 -> 5만 루피아 */
function rupiahKo(n: number): string {
  const man = Math.floor(n / 10000), cheon = Math.floor((n % 10000) / 1000), rest = n % 1000;
  return `${[man && `${man}만`, cheon && `${cheon}천`, rest].filter(Boolean).join(' ')} 루피아`;
}
/** 오만·5만·이십오만오천·50000 -> 숫자 */
function koRupiah(s: string): number {
  let t = s.replace(/루피아?$/, ''), total = 0;
  const small = (x: string): number => {
    if (!x) return 0;
    if (/^\d+$/.test(x)) return +x;
    let v = 0, d = 0;
    for (const c of x.match(/\d+|./g)!) {
      if (/\d/.test(c)) d = +c;
      else if (SINO.includes(c)) d = SINO.indexOf(c) + 1;
      else { v += (d || 1) * ({ 십: 10, 백: 100, 천: 1000 } as Record<string, number>)[c]; d = 0; }
    }
    return v + d;
  };
  const i = t.indexOf('만');
  if (i >= 0) { total = (small(t.slice(0, i)) || 1) * 10000; t = t.slice(i + 1); }
  return total + small(t);
}
const DAYS_ID: Record<string, string> = { 오늘저녁: 'nanti malam', 오늘밤: 'nanti malam', 오늘: 'hari ini', 내일저녁: 'besok malam', 내일: 'besok', 모레: 'lusa', 이번주말: 'akhir pekan ini',
  월요일: 'hari Senin', 화요일: 'hari Selasa', 수요일: 'hari Rabu', 목요일: 'hari Kamis', 금요일: 'hari Jumat', 토요일: 'hari Sabtu', 일요일: 'hari Minggu' };
const DIRS_ID: Record<string, string> = { 'di sebelah kiri': '왼쪽에 있어요', 'sebelah kiri': '왼쪽에 있어요', 'di kiri': '왼쪽에 있어요', 'di sebelah kanan': '오른쪽에 있어요', 'sebelah kanan': '오른쪽에 있어요', 'di kanan': '오른쪽에 있어요',
  'di sana': '저쪽에 있어요', 'sebelah sana': '저쪽에 있어요', 'di sebelah sana': '저쪽에 있어요', 'di situ': '저기 있어요', 'di sini': '여기 있어요', 'di depan': '앞쪽에 있어요', 'di belakang': '뒤쪽에 있어요', 'di samping': '바로 옆에 있어요', 'di sebelah': '바로 옆에 있어요',
  'di seberang jalan': '길 건너편에 있어요', 'di seberang': '맞은편에 있어요', 'di atas': '위층에 있어요', 'di lantai atas': '위층에 있어요', 'di bawah': '아래층에 있어요', 'di luar': '밖에 있어요', 'di dalam': '안에 있어요', 'di ujung': '끝에 있어요', 'di pojok': '구석에 있어요', 'dekat sini': '이 근처에 있어요', 'lurus saja': '쭉 가시면 돼요' };
const MEALS_ID: Record<string, string> = { 'sesudah makan': '식후에', 'habis makan': '식후에', 'sebelum makan': '식전에', 'sebelum tidur': '자기 전에', 'saat makan': '식사와 함께' };
const DAYS: Record<string, string> = { 오늘저녁: 'tonight', 오늘밤: 'tonight', 오늘: 'today', 내일저녁: 'tomorrow night', 내일: 'tomorrow', 모레: 'the day after tomorrow', 이번주말: 'this weekend',
  월요일: 'on Monday', 화요일: 'on Tuesday', 수요일: 'on Wednesday', 목요일: 'on Thursday', 금요일: 'on Friday', 토요일: 'on Saturday', 일요일: 'on Sunday' };
const DIRS: Record<string, string> = {
  'on the left': '왼쪽에 있어요', 'on your left': '왼쪽에 있어요', 'on the right': '오른쪽에 있어요', 'on your right': '오른쪽에 있어요', 'over there': '저쪽에 있어요',
  'upstairs': '위층에 있어요', 'downstairs': '아래층에 있어요', 'around the corner': '모퉁이를 돌면 있어요', 'across the road': '길 건너편에 있어요', 'over the road': '길 건너편에 있어요',
  'straight ahead': '쭉 가면 있어요', 'at the end of the corridor': '복도 끝에 있어요', 'at the end of the hall': '복도 끝에 있어요', 'at the back': '안쪽에 있어요', 'out the back': '뒤쪽에 있어요',
  'outside': '밖에 있어요', 'inside': '안에 있어요', 'at the front': '앞쪽에 있어요', 'on the ground floor': '1층에 있어요', 'next door': '바로 옆에 있어요', 'down the road': '길 따라 조금만 가면 있어요',
  'down the street': '길 따라 조금만 가면 있어요', 'behind you': '바로 뒤에 있어요', 'near the entrance': '입구 근처에 있어요', 'near the exit': '출구 근처에 있어요', 'past the lifts': '엘리베이터를 지나면 있어요' };
const MEALS: Record<string, string> = { 'after food': '식후에', 'after meals': '식후에', 'after eating': '식후에', 'with food': '식사와 함께', 'with meals': '식사와 함께', 'before food': '식전에', 'before meals': '식전에', 'on an empty stomach': '공복에', 'before bed': '자기 전에', 'at night': '밤에', 'in the morning': '아침에' };

// ── 틀 → 정규식 ──────────────────────────────────────
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (a: string[]) => [...new Set(a)].sort((x, y) => y.length - x.length).map(esc).join('|');
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const enForm = (s: string) => canonEn(s);
const DET = "(?:any|some|a|an|the|your|my|another|extra) ";

const index: Record<Lang, Record<string, Map<string, Word>>> = { ko: {}, en: {}, id: {} };
for (const [type, list] of Object.entries(words)) {
  const k = (index.ko[type] = new Map<string, Word>()), e = (index.en[type] = new Map<string, Word>()), d = (index.id[type] = new Map<string, Word>());
  for (const w of list) {
    for (const f of w.ko) if (!k.has(squash(f))) k.set(squash(f), w);
    for (const f of w.id) if (!d.has(canonId(f))) d.set(canonId(f), w);
    for (const f of [...w.en, w.pl, ...(type === 'spot' ? [w.a] : [])]) if (!e.has(enForm(f))) e.set(enForm(f), w);
  }
}

const MONEY = '\\$\\d+(?:\\.\\d\\d)?|\\d+ dollars?(?:(?: and)? \\d\\d?(?: cents)?)?';
function slotRe(lang: Lang, type: string): string {
  if (index[lang][type]) return alt([...index[lang][type].keys()]);
  if (lang === 'ko') return ({ n: KN_RE, time: KO_TIME, day: Object.keys(DAYS).join('|'), rp: `(?:\\d{1,4}|[${SINO}십백천]+)?만(?:\\d?천|[${SINO}]천|\\d{4})?(?:루피아?)?|(?:\\d{4,8}|\\d천|[${SINO}]천)루피아?|\\d{5,8}` } as Record<string, string>)[type];
  if (lang === 'id') return ({ n: '\\d{1,3}', rp: '\\d{4,9}', time: '(?:jam |pukul )\\d{1,2}(?: \\d\\d)?(?: (?:pagi|siang|sore|malam))?', dir: alt(Object.keys(DIRS_ID)), meal: alt(Object.keys(MEALS_ID)) } as Record<string, string>)[type];
  return ({ n: '\\d{1,4}', time: "\\d{1,2}(?:[: ]\\d\\d)?(?: ?(?:am|pm|o'clock))?", money: MONEY, cash: `${MONEY}|\\d+ \\d\\d`, dir: alt([...Object.keys(DIRS)]), meal: alt(Object.keys(MEALS)) } as Record<string, string>)[type];
}

interface Rule { re: RegExp; slots: { name: string; type: string }[]; out: Partial<Record<Lang, string>> }
const compiled = new Map<string, Rule[]>();
function rules(lang: Lang): Rule[] {
  let r = compiled.get(lang);
  if (!r) {
    r = patterns[lang].map(([src, out]) => {
      const slots: Rule['slots'] = [];
      // 인니어 입력은 -nya 를 떼고 비교하므로 틀에서도 있어도 되고 없어도 되게 한다
      const body = (lang === 'id' ? src.replace(/([a-z]{4,})nya/g, '$1(?:nya)?') : src).replace(/\{(\w+)\}/g, (_, name: string) => {
        if (name === 'o') return '(?:은|는|이|가|을|를)?';
        if (name === 'cnt') return '(?:개|잔|병|인분|접시|그릇|조각|명|장|캔|컵|켤레|벌|줄|세트|판)?';
        if (name === 'det') return DET;
        const type = name.replace(/\d$/, '');
        slots.push({ name, type });
        return `(${slotRe(lang, type)})`;
      });
      return { re: new RegExp(`^${body}$`, 'u'), slots, out };
    });
    compiled.set(lang, r);
  }
  return r;
}

const cap = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());
function wordEn(w: Word, type: string, form: string | undefined, n?: number): string {
  const the = type === 'spot' ? w.a : `the ${w.en[0]}`;
  switch (form) {
    case 'a': return w.a;
    case 'A': return cap(w.a);
    case 'the': return the;
    case 'The': return cap(the);
    case 'pl': return w.pl;
    case 'any': return /^some /.test(w.a) ? `any ${w.en[0]}` : `any ${w.pl}`;
    case 'more': return n === 1 ? `one more ${w.en[0]}` : `${EN_N(n!)} more ${w.pl}`;
    case 'n': return n === 1 ? w.a : /^(some|the) /.test(w.a) ? `${EN_N(n!)} serves of ${w.en[0]}` : `${EN_N(n!)} ${w.pl}`;
    default: return w.en[0];
  }
}

function money(s: string): string {
  const [d, c] = s.replace(/[$a-z]/g, ' ').trim().split(/[.\s]+/);
  return `${d}달러${c && +c ? ` ${+c}센트` : ''}`;
}

const lastHasBatchim = (s: string) => {
  const c = s.replace(/[^가-힣0-9]+$/, '').slice(-1);
  if (/\d/.test(c)) return '013678'.includes(c);
  return c ? (c.charCodeAt(0) - 0xac00) % 28 > 0 : false;
};

const MISSING = Symbol();
type Slot = { type: string; raw?: string };

function toEn(x: Slot, form: string | undefined, n: number, w?: Word): string {
  const raw = x.raw!;
  if (w) return /^n\d?$/.test(form ?? '') ? wordEn(w, x.type, 'n', n) : wordEn(w, x.type, form, n);
  if (x.type === 'time') return timeKoEn(raw);
  if (x.type === 'day') return `${form ?? ''}${DAYS[raw]}`;
  if (x.type === 'rp') return `${koRupiah(raw).toLocaleString('en')} rupiah`;
  const v = num(raw);
  return form === 's' ? (v === 1 ? '' : 's') : form === 'child' ? (v === 1 ? 'child' : 'children') : EN_N(v);
}
function toId(x: Slot, form: string | undefined, n: number, w?: Word): string | typeof MISSING {
  const raw = x.raw!, idn = (v: number) => ID_WORDS[v] || String(v);
  if (w) return !w.id[0] ? MISSING : /^n\d?$/.test(form ?? '') ? `${idn(n)} ${w.id[0]}` : form === 'A' ? cap(w.id[0]) : w.id[0];
  if (x.type === 'time') return timeKoId(raw);
  if (x.type === 'day') return `${form ?? ''}${DAYS_ID[raw]}`;
  if (x.type === 'rp') return `Rp${koRupiah(raw).toLocaleString('de')}`;
  return idn(num(raw));
}
function toKo(x: Slot, from: Lang, w?: Word): string {
  const raw = x.raw!, id = from === 'id';
  if (w) return w.ko[0];
  if (x.type === 'time') return id ? timeIdKo(raw) : timeEnKo(raw);
  if (x.type === 'money' || x.type === 'cash') return money(raw);
  if (x.type === 'rp') return rupiahKo(+raw);
  if (x.type === 'dir') return (id ? DIRS_ID : DIRS)[raw];
  return x.type === 'meal' ? (id ? MEALS_ID : MEALS)[raw] : raw;
}

const PLURAL_NOUN = /How much is (the|this) (.*(?:glasses|shoes|sneakers|trousers|shorts|socks|gloves|slippers|earphones|clubs|balls|chips|noodles|nuggets|vitamins|snacks|nappies|pads|painkillers))\?/;

function apply(from: Lang, to: Lang, text: string): string | null {
  for (const { re, slots, out } of rules(from)) {
    const template = out[to], m = template && text.match(re);
    if (!m) continue;
    const v = new Map<string, Slot>(slots.map((s, i) => [s.name, { type: s.type, raw: m[i + 1] }]));
    let missing = false;
    const res = template.replace(/\{(\w+)(?::([^}]*))?\}/g, (_, name: string, form?: string) => {
      const x = v.get(name);
      if (!x?.raw) return '';
      const w = index[from][x.type]?.get(x.raw);
      const count = v.get(form && /^n\d$/.test(form) ? form : 'n')?.raw;
      const n = count ? num(count) : 0;
      const t = to === 'en' ? toEn(x, form, n, w) : to === 'id' ? toId(x, form, n, w) : toKo(x, from, w);
      if (t === MISSING) { missing = true; return ''; }
      return t as string;
    });
    if (missing) continue;
    if (to === 'en') return cap(res.replace(/ (a|p)m\./, ' $1m.').replace(PLURAL_NOUN, (_, d, x) => `How much are ${d === 'this' ? 'these' : 'the'} ${x}?`).replace(/^My (.*(?:glasses|sunglasses|shoes|earphones)) has been/, 'My $1 have been'));
    if (to === 'id') return cap(res);
    return res.replace(/(.?)\{(.)\/(.)\}/g, (_, p, a, b) => p + (lastHasBatchim(p) ? a : b)).replace(/(\d) (?=정거장)/g, '$1');
  }
  return null;
}

/** 문형으로 번역한다. 맞는 틀이 없으면 null. */
export function translateByGrammar(text: string, from: string, to: string): string | null {
  if (from === 'ko' && (to === 'en' || to === 'id')) {
    const out = apply('ko', to, canonKo(text));
    // 물음표가 있는데 "나는 ~해요" 꼴로 옮기면 뜻이 뒤집힌다
    const asks = /(?:\?|[있없되하가오]나요|까요)[.!?\s]*$/.test(text), said = asks && out ? apply('ko', 'en', canonKo(text)) : null;
    if (said && /^(?:I'm|I|I've|I can't|My|We're|It's|\w+ years|.*(?:isn't working|hasn't come yet))\b/.test(said) && !/^I'd like/.test(said)) return null;
    // "영수증 있어요."(가지고 있다)와 "영수증 있어요?"(있나요)를 문장부호로 구분한다.
    return out?.endsWith('?') && /[.!]\s*$/.test(text) && !/(주세요|주시겠어요|까요|나요|싶어요)[.!]\s*$/.test(text) ? null : out;
  }
  if (from === 'en' && to === 'ko') return apply('en', 'ko', digits(canonEn(text)));
  if (from === 'id' && to === 'ko') return apply('id', 'ko', idDigits(canonId(text)));
  return null;
}
