import type { LanguagePack, STTSession, STTState } from '../core/types';
import { NoSpeechEngine, type SpeechService } from '../speech/speech-service';
import { state } from './state';

const TAP_MS = 300;       // 이보다 짧게 누르면 "켜 두기"로 본다(아이·부모님 배려)
const MAX_MS = 20000;

/** 누른 순간의 방향. 듣는 도중 화면의 방향이 바뀌어도 이 방향으로 번역한다. */
export interface Pair { from: LanguagePack; to: LanguagePack }

export interface MicEvents {
  onPress(): void;
  onPartial(text: string, pair: Pair): void;
  onFinal(text: string, pair: Pair): void;
  /** 실시간 통역 중 한 문장이 끝날 때 */
  onSegment(text: string, pair: Pair): void;
  onProblem(message: string): void;
}

/** 누르는 동안 듣고, 떼면 번역. 짧게 톡 누르면 실시간 통역: 다시 누를 때까지 문장마다 번역한다. */
export function mountMic(btn: HTMLButtonElement, side: () => LanguagePack, speech: SpeechService, ev: MicEvents) {
  const label = btn.querySelector('span')!, name = btn.querySelector('b')!;
  let session: STTSession | null = null;
  let phase: 'idle' | 'starting' | 'on' | 'closing' = 'idle';
  let abort = new AbortController();
  let held: Pair | null = null;
  let downAt = 0, latched = false, releaseWanted = false, timer = 0;

  const others = () => [...document.querySelectorAll<HTMLElement>('.mic')].some((m) => m !== btn && !!m.dataset.s);
  const draw = (s?: STTState) => {
    btn.dataset.s = s ?? '';
    name.textContent = side().label;
    btn.lang = side().locale;
    document.body.classList.toggle('listening', !!s || others());
    label.textContent = !s ? side().ui.holdToTalk
      : s === 'preparing' ? (latched ? '준비 중… 누르면 취소' : '준비 중…')
      : s === 'recognizing' ? '알아듣는 중…'
      : latched ? '실시간 통역 중 · 누르면 끝' : '듣는 중 · 떼면 번역';
  };
  const reset = () => { clearTimeout(timer); session = null; phase = 'idle'; latched = releaseWanted = false; draw(); };

  const begin = async () => {
    phase = 'starting';
    const ctl = (abort = new AbortController());
    const other = state.from.code === side().code ? null : state.from.code;
    if (other) state.set(side().code, other);
    const pair: Pair = { from: state.from, to: state.to };
    held = pair;
    ev.onPress();
    try {
      const s = await speech.start(side(), {
        signal: ctl.signal,
        continuous: () => latched,
        onSegment: (t) => { if (phase !== 'idle') ev.onSegment(t, pair); },
        onEnd: () => { if (phase === 'on') void finish('음성 인식이 끊겼습니다. 다시 눌러 주세요.'); },
        onMiss: () => ev.onProblem('방금 말은 알아듣지 못했습니다. 다시 말해 주세요.'),
        onState: (x) => { if (phase !== 'idle' && !ctl.signal.aborted) draw(x); },
        onPartial: (t) => { if (phase === 'on' || phase === 'closing') ev.onPartial(t, pair); },
      });
      if (ctl.signal.aborted) return s.cancel();
      session = s;
      phase = 'on';
      if (releaseWanted) { // 마이크 허용 창이 뜬 사이 손을 뗀 경우
        session.cancel();
        reset();
        return ev.onProblem('마이크가 준비됐습니다. 다시 누르고 말해 주세요.');
      }
      if (latched) draw('listening');
      else timer = window.setTimeout(() => void finish(), MAX_MS);
    } catch (e) {
      if (ctl.signal.aborted) return;
      reset();
      const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
      ev.onProblem(e instanceof NoSpeechEngine ? !side().speechModelId ? `이 상태에서는 ${side().label} 말소리를 알아듣지 못합니다. 인터넷을 확인하거나, 키보드의 마이크로 입력해 주세요. Safari에서 열거나 설정에 Gemini 키를 넣으면 됩니다.`
        : '지금은 음성 인식을 쓸 수 없습니다. 왼쪽 위 상태를 눌러 음성팩을 받거나, 키보드의 마이크로 입력해 주세요.'
        : /(?<!service-)not-?allowed|Permission/i.test(m) ? '마이크가 꺼져 있습니다. 휴대폰 설정에서 마이크를 허용해 주세요.'
        : '마이크를 켜지 못했습니다. 다시 눌러 주세요.');
    }
  };
  const finish = async (broken = '') => {
    if (phase !== 'on' || !session) return;
    phase = 'closing';
    clearTimeout(timer);
    const s = session, live = latched;
    try {
      const text = await s.stop();
      reset();
      if (text) ev.onFinal(text, held!);
      if (broken) ev.onProblem(broken);
      else if (text) return;
      else if (!live) ev.onProblem('잘 못 들었습니다. 버튼이 빨간색일 때 말해 주세요.');
    } catch (e) {
      console.warn('음성 인식 실패', e);
      reset();
      ev.onProblem('알아듣지 못했습니다. 한 번 더 말해 주세요.');
    }
  };

  const down = () => {
    if (phase === 'on' && latched) return void finish();
    if (phase === 'starting' && latched) { abort.abort(); return reset(); } // 준비가 길어지면 다시 눌러 취소
    if (phase !== 'idle' || others()) return;
    downAt = performance.now();
    void begin();
  };
  const up = () => {
    if (phase !== 'starting' && phase !== 'on') return;
    if (latched) return;
    if (performance.now() - downAt < TAP_MS) { latched = true; clearTimeout(timer); draw(phase === 'on' ? 'listening' : 'preparing'); return; }
    if (phase === 'starting') { releaseWanted = true; return; }
    void finish();
  };

  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); btn.setPointerCapture(e.pointerId); down(); });
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', () => { // 전화·알림 등이 끼어든 경우: 실시간 모드로 넘어가지 않는다
    if (latched) return;
    if (phase === 'starting') releaseWanted = true; else if (phase === 'on') void finish();
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(); } });
  btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') up(); });
  state.subscribe(() => { if (phase === 'idle') draw(); });
  draw();
}
