import type { LanguagePack, STTEngine, STTSession } from '../core/types';
import { network } from '../core/network';

const Ctor: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
const PAUSE_MS = 1300; // 말이 이만큼 멈추면 한 문장으로 보고 번역한다

/** 브라우저/OS 음성 인식. 온라인에서 실시간 자막이 나온다(Chrome=Google, Safari=Apple). */
export class WebSTT implements STTEngine {
  readonly id = 'web-speech';
  readonly requiresNetwork = true;
  private broken = false;

  isReady() { return !!Ctor && !this.broken && network.online; }
  /** 응답이 없거나 막힌 기기에서는 이번 실행 동안 다른 엔진으로 넘긴다. */
  markBroken() { this.broken = true; }

  start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    cb.onState('preparing');
    let r: any, full = '', done = '', error = '', stopping = false, pause = 0, empty = 0;
    let end!: () => void;
    const ended = new Promise<void>((res) => (end = res));
    const live = () => !!cb.onSegment && !!cb.continuous?.();

    /** 이미 넘긴 문장을 뺀 나머지 */
    const rest = () => {
      if (!done || full.startsWith(done)) return full.slice(done.length).trim();
      // 인식기가 앞부분을 고쳐 쓴 경우엔 단어 수만큼 빼고, 아예 새 말이면 그대로 둔다
      const a = done.split(' '), b = full.split(' ');
      const same = a.filter((w, i) => b[i] === w).length;
      return same * 2 >= a.length ? b.slice(a.length).join(' ') : full;
    };
    const flush = () => {
      clearTimeout(pause);
      const t = rest();
      if (!t || !live()) return;
      done = full;
      cb.onSegment!(t);
    };

    return new Promise((resolve, reject) => {
      let started = false;
      const guard = setTimeout(() => { stopping = true; r.abort(); reject(new Error('start-timeout')); }, 4000);
      const open = () => {
        r = new Ctor();
        Object.assign(r, { lang: lang.locale, interimResults: true, continuous: true, maxAlternatives: 1 });
        r.onresult = (e: any) => {
          // 일부 안드로이드는 "안녕" "안녕하세요"처럼 누적된 결과를 따로 준다. 앞부분이 겹치면 긴 쪽만 쓴다.
          const parts: string[] = [];
          for (const x of Array.from(e.results as ArrayLike<any>)) {
            const t = x[0].transcript.trim(), last = parts[parts.length - 1];
            if (last && t.startsWith(last)) parts[parts.length - 1] = t; else if (t) parts.push(t);
          }
          full = parts.join(' ').replace(/\s+/g, ' ').trim();
          empty = 0;
          const t = live() ? rest() : full;
          if (t) cb.onPartial(t);
          clearTimeout(pause);
          if (live()) e.results[e.results.length - 1].isFinal ? flush() : (pause = window.setTimeout(flush, PAUSE_MS));
        };
        r.onerror = (e: any) => { error = e.error; };
        r.onend = () => {
          // 실시간 통역 중 브라우저가 스스로 끊으면 다시 연다. 계속 헛돌면 멈춘다.
          if (started && !stopping && live() && (!error || error === 'no-speech') && empty++ < 20) {
            flush();
            full = done = error = '';
            try { open(); return; } catch { /* 아래로 */ }
          }
          clearTimeout(guard);
          if (!started) reject(new Error(error || 'ended'));
          end();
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
              r.stop();
              // iOS 는 종료 이벤트가 오지 않는 경우가 있어 제한 시간을 둔다.
              await Promise.race([ended, new Promise((x) => setTimeout(x, 2000))]);
              const t = done ? rest() : full;
              if (!t && !done && error && error !== 'no-speech' && error !== 'aborted') throw new Error(error);
              return t;
            },
          });
        };
        r.start();
      };
      try { open(); } catch (e) { clearTimeout(guard); reject(e); }
    });
  }
}
