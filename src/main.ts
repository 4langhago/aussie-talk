import type { Suggestion } from './core/types';
import { warmCache } from './core/cache';
import { network } from './core/network';
import { onPackChange, packStatus, refreshPacks } from './core/packs';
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

mountTopBar();
const log = new TalkLog(tts, pick);
const input = $<HTMLTextAreaElement>('input'), send = $<HTMLButtonElement>('send');

// ── 확정 번역 ───────────────────────────────
let current: AbortController | null = null;
async function commit(text: string, speakResult: boolean) {
  text = text.trim();
  if (!text) return;
  clearChips();
  current?.abort();
  const ctl = (current = new AbortController());
  const { from, to } = state;
  const card = log.card(text, from, to);
  let spoken = false;
  try {
    await translator.translate({ text, from: from.code, to: to.code, signal: ctl.signal }, (r) => {
      card.update(r);
      if (r.status === 'done' && speakResult && !spoken) { spoken = true; log.speak(r.text, to); }
    });
  } catch { if (!spoken) card.el.remove(); } // 새 문장이 먼저 들어온 경우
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
async function live() {
  const text = input.value.trim();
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
mountMic(speech, {
  onPress: () => { tts.stop(); tts.unlock(); liveCtl?.abort(); log.dropLive(); clearChips(); log.show(); },
  onPartial: (t) => log.card(t, state.from, state.to, true).update({ status: 'pending', text: '', suggestions: [], ms: 0 }),
  onFinal: (t) => { log.dropLive(); void commit(t, state.autoSpeak); },
  onProblem: (m) => { log.dropLive(); log.home(); log.say(m); },
});

// ── 키보드가 올라오면 그만큼 화면을 줄인다(iOS) ──
const vv = window.visualViewport;
vv?.addEventListener('resize', () => {
  document.documentElement.style.setProperty('--h', `${vv.height}px`);
  document.body.classList.toggle('typing', vv.height < screen.height * 0.62 && document.activeElement === input);
  scrollTo(0, 0);
});

// ── 첫 화면이 뜬 뒤 뒤에서 준비 ─────────────
const idle = (fn: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 200));
let warmed = false;
function warmModels() {
  if (warmed || !packStatus('text').ready) return;
  warmed = true;
  const [a, b] = [state.from.code, state.to.code];
  void neural.warmUp(a, b).then(() => neural.warmUp(b, a)).catch(() => { warmed = false; });
}
// 새 버전이 깔리면, 대화 중이 아닐 때 한 번 새로 고쳐 바로 적용한다.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (!input.value && !document.querySelector('.card') && !$('mic').dataset.s) location.reload();
});
network.start();
void cloud.init();
onPackChange(warmModels);
void refreshPacks();
idle(() => {
  void warmCache();
  if (import.meta.env.PROD) void navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' });
});
if (input.value) input.dispatchEvent(new Event('input')); // 스크립트가 뜨기 전에 친 글자 반영
performance.mark('ready');
console.info(`준비 ${performance.now().toFixed(0)}ms · 언어 ${languages().map((l) => l.locale).join(', ')}`);
