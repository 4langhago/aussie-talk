import type { LanguagePack, STTEngine, STTSession } from '../core/types';
import { network } from '../core/network';
import { remainder } from './remainder';

const Ctor: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
const PAUSE_MS = 1300;        // 말이 이만큼 멈추면 한 문장으로 보고 번역한다
const START_MS = 20000;       // 마이크 허용 창을 읽는 시간까지 포함
const speech = (s: string) => /[\p{L}\p{N}]/u.test(s);

/** 브라우저/OS 음성 인식. 온라인에서 실시간 자막이 나온다(Chrome=Google, Safari=Apple). */
export class WebSTT implements STTEngine {
  readonly id = 'web-speech';
  readonly requiresNetwork = true;
  private broken = false;

  isReady() { return !!Ctor && !this.broken && network.online; }
  /** 이 기기에서 지원하지 않을 때만 이번 실행 동안 다른 엔진으로 넘긴다. */
  markBroken() { this.broken = true; }

  start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    cb.onState('preparing');
    let r: any, list: any[] = [], from = 0, sent = '', error = '', stopping = false, pause = 0, empty = 0, guard = 0;
    let end!: () => void;
    const ended = new Promise<void>((res) => (end = res));
    const live = () => !!cb.onSegment && !!cb.continuous?.();

    /** 아직 확정해 넘기지 않은 결과들을 이은 말 */
    const pending = () => {
      const parts: string[] = [];
      for (const x of list.slice(from)) {
        const t = x[0].transcript.trim(), last = parts[parts.length - 1];
        // 일부 안드로이드는 "안녕" "안녕하세요"처럼 누적된 결과(confidence 0)를 따로 준다
        if (last && t.startsWith(last) && (!x.isFinal || x[0].confidence === 0)) parts[parts.length - 1] = t;
        else if (t) parts.push(t);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    };
    const emit = (t: string) => { if (speech(t)) cb.onSegment!(t.trim()); };
    /** 말이 멈췄을 때: 확정되기 전이라도 지금까지의 말을 넘긴다 */
    const flush = () => {
      clearTimeout(pause);
      if (!live()) return;
      const all = pending(), t = remainder(all, sent);
      if (!speech(t)) return;
      sent = all;
      emit(t);
    };

    return new Promise((resolve, reject) => {
      let started = false;
      cb.signal?.addEventListener('abort', () => { stopping = true; clearTimeout(guard); clearTimeout(pause); r?.abort(); if (!started) reject(new Error('cancelled')); }, { once: true });
      const fail = (m: string) => { clearTimeout(guard); if (!started) reject(new Error(m)); else if (!stopping) cb.onEnd?.(m); end(); };
      const open = () => {
        r = new Ctor();
        list = []; from = 0; sent = ''; error = '';
        guard = window.setTimeout(() => { const s = started; if (!s) stopping = true; r.abort(); if (!s) reject(new Error('start-timeout')); else { stopping = true; cb.onEnd?.('start-timeout'); } }, started ? 5000 : START_MS);
        Object.assign(r, { lang: lang.locale, interimResults: true, continuous: true, maxAlternatives: 1 });
        r.onresult = (e: any) => {
          list = Array.from(e.results as ArrayLike<any>);
          empty = 0;
          clearTimeout(pause);
          if (!live()) { const t = pending(); if (t) cb.onPartial(t); return; }
          // 확정된 문장은 하나씩 넘긴다. 미리 넘긴 말이 있으면 그 부분이 모두 확정될 때까지 기다린다.
          if (sent) {
            if (list.slice(from).every((x) => x.isFinal)) { const t = remainder(pending(), sent); from = list.length; sent = ''; emit(t); }
          } else {
            while (from < list.length && list[from].isFinal) {
              const t = list[from][0].transcript;
              from++;
              // 누적 결과를 주는 안드로이드에서는 다음 결과가 같은 말을 다시 담고 온다
              const next = list[from]?.[0];
              if (!(next?.confidence === 0 && next.transcript.trim().startsWith(t.trim()))) emit(t);
            }
          }
          const t = remainder(pending(), sent);
          if (speech(t)) { cb.onPartial(t); pause = window.setTimeout(flush, PAUSE_MS); }
        };
        r.onerror = (e: any) => { error = e.error; };
        r.onend = () => {
          // 실시간 통역 중 브라우저가 스스로 끊으면 다시 연다. 계속 헛돌면 멈추고 알린다.
          if (started && !stopping && live()) flush();
          if (started && !stopping && live() && (!error || error === 'no-speech') && empty++ < 20) {
            clearTimeout(guard);
            try { open(); return; } catch (e) { error = String(e); }
          }
          fail(error || 'ended');
        };
        r.onaudiostart = () => {
          clearTimeout(guard);
          if (started) return;
          started = true;
          cb.onState('listening');
          resolve({
            cancel: () => { stopping = true; clearTimeout(pause); r.abort(); },
            stop: async () => {
              stopping = true;
              clearTimeout(pause);
              cb.onState('recognizing');
              try { r.stop(); } catch { /* 이미 끝남 */ }
              // iOS 는 종료 이벤트가 오지 않는 경우가 있어 제한 시간을 둔다.
              await Promise.race([ended, new Promise((x) => setTimeout(x, 2000))]);
              const t = remainder(pending(), sent);
              if (!t && !list.length && error && error !== 'no-speech' && error !== 'aborted') throw new Error(error);
              return speech(t) ? t : '';
            },
          });
        };
        r.start();
      };
      try { open(); } catch (e) { clearTimeout(guard); reject(e); }
    });
  }
}
