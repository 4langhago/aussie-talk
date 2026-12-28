import type { LanguagePack, STTEngine, STTSession } from '../core/types';
import { network } from '../core/network';

const Ctor: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

/** 브라우저/OS 음성 인식. 온라인에서 실시간 자막이 나온다(Chrome=Google, Safari=Apple). */
export class WebSTT implements STTEngine {
  readonly id = 'web-speech';
  readonly requiresNetwork = true;
  private broken = false;

  isReady() { return !!Ctor && !this.broken && network.online; }
  /** 응답이 없거나 막힌 기기에서는 이번 실행 동안 기기 내 엔진으로 넘긴다. */
  markBroken() { this.broken = true; }

  start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    cb.onState('preparing');
    const r = new Ctor();
    Object.assign(r, { lang: lang.locale, interimResults: true, continuous: true, maxAlternatives: 1 });
    let text = '', error = '';
    let end!: () => void;
    const ended = new Promise<void>((res) => (end = res));
    r.onresult = (e: any) => {
      text = Array.from(e.results as ArrayLike<any>, (x) => x[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
      cb.onPartial(text);
    };
    r.onerror = (e: any) => { error = e.error; };
    r.onend = () => end();

    return new Promise((resolve, reject) => {
      const guard = setTimeout(() => { r.abort(); reject(new Error('start-timeout')); }, 4000);
      r.onaudiostart = () => {
        clearTimeout(guard);
        cb.onState('listening');
        resolve({
          cancel: () => r.abort(),
          stop: async () => {
            cb.onState('recognizing');
            r.stop();
            // iOS 는 종료 이벤트가 오지 않는 경우가 있어 제한 시간을 둔다.
            await Promise.race([ended, new Promise((x) => setTimeout(x, 2500))]);
            if (!text && error && error !== 'no-speech' && error !== 'aborted') throw new Error(error);
            return text;
          },
        });
      };
      void ended.then(() => { clearTimeout(guard); reject(new Error(error || 'ended')); });
      try { r.start(); } catch (e) { clearTimeout(guard); reject(e); }
    });
  }
}
