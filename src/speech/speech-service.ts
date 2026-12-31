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
        const s = await this.web.start(lang, cb);
        return {
          cancel: s.cancel,
          stop: async () => {
            try { return await s.stop(); } catch (e) { this.onWebFail(e); throw e; }
          },
        };
      } catch (e) {
        this.onWebFail(e);
        // 권한 거부는 다른 엔진으로 넘어가도 같은 결과라 바로 알린다.
        if (/not-allowed/.test(String(e)) && !this.device.isReady(lang)) throw e;
      }
    }
    if (this.gemini.isReady()) return this.gemini.start(lang, cb);
    if (this.device.isReady(lang)) return this.device.start(lang, cb);
    throw new NoSpeechEngine('음성 인식을 쓸 수 없습니다');
  }

  private onWebFail(e: unknown) {
    if (/network/.test(String(e))) network.reportFailure();
    else this.web.markBroken();
  }
}
