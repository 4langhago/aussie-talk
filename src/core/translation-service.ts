import type { TranslateRequest, TranslationProvider, TranslationResult, TranslationService } from './types';
import { getCached, putCached } from './cache';
import { runChain, withTimeout } from './fallback';
import { network } from './network';
import { numbersKept } from './numbers';
import { matchPieces, suggest } from './phrasebook';

const CLOUD_TIMEOUT = 2500;
const NEURAL_TIMEOUT = 15000; // 콜드 스타트(모델 올리기) 포함. 그동안 추천 문장이 이미 떠 있다.

/**
 * 순서
 *  1) 문장집 완전 일치 (0ms, 사람이 검수한 호주식 문장)
 *  2) 로컬 캐시 (0ms)
 *  3) 비슷한 문장 추천을 즉시 표시하면서
 *     - 온라인 + 클라우드 설정됨: 기기 모델과 동시에 출발 -> 먼저 온 것을 보여 주고 클라우드로 교체
 *     - 그 외: 기기 모델
 *  4) 모두 실패: 추천 문장만 남긴다
 */
export class DefaultTranslationService implements TranslationService {
  constructor(private neural: TranslationProvider, private cloud: TranslationProvider) {}

  async translate(req: TranslateRequest, onUpdate: (r: TranslationResult) => void): Promise<TranslationResult> {
    const { from, to, signal } = req;
    const text = req.text.trim();
    const t0 = performance.now();
    let settled: TranslationResult | null = null;
    const emit = (r: Partial<TranslationResult>) => {
      const full: TranslationResult = { checkNumbers: r.status !== 'pending' && !!r.text && r.provider !== 'phrasebook' && !numbersKept(text, r.text),
        status: 'done', text: '', suggestions: [], ms: performance.now() - t0, ...r };
      settled = full;
      if (!signal?.aborted) onUpdate(full);
      return full;
    };

    const pieces = matchPieces(text, from, to);
    if (pieces.every((p) => p.hit)) return emit({ text: pieces.map((p) => p.hit).join(' '), provider: 'phrasebook' });

    const cloudReady = !req.live && this.cloud.isReady(from, to);
    const cached = getCached(from, to, text);
    if (cached && (cached.provider === 'cloud' || !cloudReady)) return emit({ text: cached.text, provider: 'cache' });

    const suggestions = suggest(text, from, to);
    emit(cached ? { text: cached.text, provider: 'cache' } : { status: 'pending', suggestions });

    const neural = { id: 'neural', ready: () => this.neural.isReady(from, to), timeoutMs: NEURAL_TIMEOUT,
      // 아는 문장은 문장집 번역을 쓰고, 모르는 문장만 모델에 맡긴다
      run: async (s: AbortSignal) => {
        const out: string[] = [];
        for (const p of pieces) out.push(p.hit ?? await this.neural.translate({ text: p.source, from, to, signal: s }));
        return out.join(' ');
      } };
    const save = (value: string, provider: 'neural' | 'cloud') => {
      if (!req.live) void putCached(from, to, text, value, provider);
      return emit({ text: value, provider });
    };

    try {
      if (cloudReady) {
        let cloudDone = false;
        const local = cached ? Promise.reject(new Error('캐시로 표시 중')) : runChain([neural], signal);
        const localShown = local.then((r) => { if (!cloudDone) save(r.value, 'neural'); });
        localShown.catch(() => {});
        try {
          const v = await withTimeout((s) => this.cloud.translate({ text, from, to, signal: s }), CLOUD_TIMEOUT, signal);
          cloudDone = true;
          return save(v, 'cloud');
        } catch (e) {
          if (signal?.aborted) throw e;
          network.reportFailure();
          if (cached) return settled!;
          await localShown;
          return settled!;
        }
      }
      return save((await runChain([neural], signal)).value, 'neural');
    } catch (e) {
      if (signal?.aborted) throw e;
      return emit({ status: 'suggest', suggestions });
    }
  }
}
