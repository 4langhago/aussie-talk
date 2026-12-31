import type { LanguagePack, STTEngine, STTSession } from '../core/types';
import { network } from '../core/network';
import { GeminiSTT } from './gemini-stt';
import { OnDeviceSTT } from './ondevice-stt';
import { WebSTT } from './web-stt';

export class NoSpeechEngine extends Error {}

/** 온라인: 브라우저 실시간 인식 -> Gemini(키가 있을 때) -> 기기 내. 오프라인: 곧바로 기기 내. */
export class SpeechService {
  readonly web = new WebSTT();
  readonly gemini = new GeminiSTT();
  readonly device = new OnDeviceSTT();

  available(lang: LanguagePack) { return this.web.isReady() || this.gemini.isReady() || this.device.isReady(lang); }

  async start(lang: LanguagePack, cb: Parameters<STTEngine['start']>[1]): Promise<STTSession> {
    if (this.web.isReady()) {
      try {
        const s = await this.web.start(lang, { ...cb, onEnd: (m) => { if (/network/.test(m)) network.reportFailure(); cb.onEnd?.(m); } });
        return {
          cancel: s.cancel,
          stop: async () => {
            try { return await s.stop(); } catch (e) { if (/network/.test(String(e))) network.reportFailure(); throw e; }
          },
        };
      } catch (e) {
        if (cb.signal?.aborted) throw e;
        this.onWebFail(e);
        // 마이크 권한 거부는 다른 엔진으로 넘어가도 같은 결과라 바로 알린다. (service-not-allowed 는 기기가 지원하지 않는 것)
        if (/not-allowed/.test(String(e)) && !/service-not-allowed/.test(String(e))) throw e;
      }
    }
    if (this.gemini.isReady()) return this.gemini.start(lang, cb);
    if (this.device.isReady(lang)) return this.device.start(lang, cb);
    throw new NoSpeechEngine('음성 인식을 쓸 수 없습니다');
  }

  private onWebFail(e: unknown) {
    const m = String(e);
    if (/network/.test(m)) network.reportFailure();
    // 아이폰 홈 화면 앱처럼 음성 인식이 막힌 환경. 권한 거부나 일시 오류로는 끄지 않는다.
    else if (/service-not-allowed|language-not-supported|aborted|start-timeout/.test(m)) this.web.markBroken();
  }
}
