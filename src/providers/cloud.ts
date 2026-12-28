import type { TranslateRequest, TranslationProvider } from '../core/types';
import { network } from '../core/network';

/**
 * 클라우드 번역. API 키를 앱에 넣지 않도록 server/worker.js 프록시를 거친다.
 * public/config.json 의 cloudEndpoint 가 비어 있으면 꺼진 상태로, 기기 내 모델만 쓴다.
 */
export class CloudProvider implements TranslationProvider {
  readonly id = 'cloud' as const;
  readonly requiresNetwork = true;
  private endpoint = '';

  async init() {
    try { this.endpoint = (await (await fetch('config.json')).json()).cloudEndpoint ?? ''; } catch { /* 없으면 비활성 */ }
  }
  isReady() { return !!this.endpoint && network.online; }

  async translate({ text, from, to, signal }: TranslateRequest) {
    const r = await fetch(this.endpoint, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, from, to }),
    });
    if (!r.ok) throw new Error(`클라우드 번역 실패 ${r.status}`);
    const out = (await r.json()).text;
    if (typeof out !== 'string' || !out) throw new Error('빈 응답');
    return out;
  }
}
