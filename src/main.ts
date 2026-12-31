import type { Suggestion } from './core/types';
import { clearCache, warmCache } from './core/cache';
import { network } from './core/network';
import { onPackChange, packStatus, setActiveLanguages } from './core/packs';
import { chips } from './core/phrasebook';
import { DefaultTranslationService } from './core/translation-service';
import { detectLanguage, languages } from './languages/registry';
import { CloudProvider } from './providers/cloud';
import { NeuralProvider } from './providers/neural';
import { SpeechService } from './speech/speech-service';
import { WebTTS } from './speech/web-tts';
import { mountMic } from './ui/mic-button';
import { state } from './ui/state';
import { TalkLog } from './ui/talk-log';
import { mountTopBar } from './ui/top-bar';
import { $, h } from './ui/dom';

const neural = new NeuralProvider(), cloud = new CloudProvider();
const translator = new DefaultTranslationService(neural, cloud);
const speech = new SpeechService(), tts = new WebTTS();

mountTopBar(() => { cloud.reset(); void clearCache(); });
const log = new TalkLog(tts, pick);
const input = $<HTMLTextAreaElement>('input'), send = $<HTMLButtonElement>('send');

// ── 확정 번역 ───────────────────────────────
let current: AbortController | null = null;
/** 최근 대화. 온라인 번역이 생략된 주어를 알아듣는 데만 쓰고 저장하지 않는다. */
const recent: { source: string; target: string }[] = [];
async function commit(text: string, speakResult: boolean, keep = false) {
  text = text.trim();
  if (!text) return;
  clearChips();
  if (!keep) current?.abort(); // 실시간 통역에서는 앞 문장 번역을 끊지 않는다
  const ctl = (current = new AbortController());
  const { from, to } = state;
  const card = log.card(text, from, to);
  let shown = false;
  try {
    const r = await translator.translate({ text, from: from.code, to: to.code, signal: ctl.signal, context: recent.slice(-4) }, (x) => {
      shown ||= x.status === 'done';
      card.update(x);
    });
    if (r.status !== 'done') return;
    recent.push({ source: text, target: r.text });
    if (recent.length > 8) recent.shift();
    if (speakResult) log.speak(r.text, to);
  } catch { if (!shown) card.el.remove(); } // 새 문장이 먼저 들어온 경우
}

function pick(s: Suggestion) {
  clearChips();
  log.dropLive();
  setInput('');
  current?.abort();
  const { from, to } = state;
  log.card(s.source, from, to).update({ status: 'done', text: s.target, provider: 'phrasebook', ms: 0, suggestions: [] });
  log.speak(s.target, to);
}

// ── 입력하는 동안 바로 번역 ─────────────────
let liveBusy = false, liveDirty = false, debounce = 0, liveCtl: AbortController | null = null;
let spoken = ''; // 말하는 중인 자막
async function live() {
  const text = input.value.trim() || spoken;
  if (liveBusy) { liveDirty = true; return; } // 밀린 중간 입력은 건너뛰고 마지막 것만 번역한다
  if (!text) return log.dropLive();
  liveBusy = true;
  const { from, to } = state;
  const ctl = (liveCtl = new AbortController());
  const card = log.card(text, from, to, true);
  await translator.translate({ text, from: from.code, to: to.code, live: true, signal: ctl.signal }, card.update).catch(() => {});
  liveBusy = false;
  if (liveDirty) { liveDirty = false; void live(); }
}
function setInput(v: string) {
  input.value = v;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight + 3, 130)}px`;
  send.hidden = !v.trim();
}
input.addEventListener('input', () => {
  setInput(input.value);
  clearChips();
  // 한글이면 한→영, 영문만 있으면 영→한. 방향 버튼을 누를 필요가 없다.
  const d = detectLanguage(input.value, [state.from.code, state.to.code]);
  if (d && d !== state.from.code) state.swap();
  clearTimeout(debounce);
  debounce = window.setTimeout(live, 90);
});
const submit = () => {
  const text = input.value;
  if (!text.trim()) return;
  clearTimeout(debounce);
  liveCtl?.abort();
  liveDirty = false;
  setInput('');
  log.dropLive();
  void commit(text, false);
};
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); }
});
$('form').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
send.addEventListener('pointerdown', (e) => e.preventDefault()); // 키보드를 닫지 않는다

// ── 퀵칩 ────────────────────────────────────
let openChip = '';
const chipEls = chips.map((c) => h('button', {
  type: 'button', ariaPressed: 'false', ariaLabel: c.title,
  onclick: () => {
    if (openChip === c.id) { clearChips(); log.home(); return; }
    openChip = c.id;
    drawChips();
    input.blur();
    log.phrases(c.id, c.title);
  },
}, h('b', { ariaHidden: 'true' }, c.icon), c.label));
const drawChips = () => chipEls.forEach((b, i) => { b.ariaPressed = String(chips[i].id === openChip); });
function clearChips() { openChip = ''; drawChips(); }
$('chips').append(...chipEls);
state.subscribe(() => { const c = chips.find((x) => x.id === openChip); if (c) log.phrases(c.id, c.title); });

// ── 음성 대화 ───────────────────────────────
const micEvents = {
  onPress: () => { tts.stop(); tts.unlock(); liveCtl?.abort(); spoken = ''; log.dropLive(); clearChips(); log.show(); },
  onPartial: (t: string) => { spoken = t; void live(); }, // 말하는 동안에도 번역이 따라 나온다
  onSegment: (t: string) => { endLive(); void commit(t, false, true); }, // 스피커 소리를 다시 알아듣지 않도록 읽지 않는다
  onFinal: (t: string) => { endLive(); void commit(t, state.autoSpeak); },
  onProblem: (m: string) => { endLive(); log.home(); log.say(m); },
};
function endLive() { spoken = ''; liveCtl?.abort(); liveDirty = false; log.dropLive(); }
document.querySelectorAll<HTMLButtonElement>('.mic').forEach((b, i) => mountMic(b, () => state.sides[i], speech, micEvents));

// ── 키보드가 올라오면 그만큼 화면을 줄인다(iOS) ──
const vv = window.visualViewport;
vv?.addEventListener('resize', () => {
  document.documentElement.style.setProperty('--h', `${vv.height}px`);
  document.body.classList.toggle('typing', vv.height < screen.height * 0.62 && document.activeElement === input);
  scrollTo(0, 0);
});

// ── 첫 화면이 뜬 뒤 뒤에서 준비 ─────────────
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 200));
let warmed = '';
async function warmModels() {
  const pair = `${state.from.code}-${state.to.code}`;
  if (warmed === pair || !packStatus('text').ready) return;
  warmed = pair;
  const [a, b] = pair.split('-');
  try { await neural.warmRoute(a, b); await neural.warmRoute(b, a); } catch { warmed = ''; }
}
// 새 버전이 깔리면, 대화 중이 아닐 때 한 번 새로 고쳐 바로 적용한다.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (!input.value && !document.querySelector('.card') && !$('mics').classList.contains('busy')) location.reload();
});
network.start();
void cloud.init();
onPackChange(() => void warmModels());
const usePair = () => setActiveLanguages([state.from.code, state.to.code]);
let pairKey = '';
state.subscribe(() => {
  const k = [state.from.code, state.to.code].sort().join();
  if (k !== pairKey) { pairKey = k; recent.length = 0; void usePair(); } // 방향만 바꾸면 팩을 다시 세지 않는다
});
pairKey = [state.from.code, state.to.code].sort().join();
void usePair();
idle(() => {
  void warmCache();
  if (import.meta.env.PROD) void navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' });
});
if (input.value) input.dispatchEvent(new Event('input')); // 스크립트가 뜨기 전에 친 글자 반영
performance.mark('ready');
console.info(`준비 ${performance.now().toFixed(0)}ms · 언어 ${languages().map((l) => l.locale).join(', ')}`);
