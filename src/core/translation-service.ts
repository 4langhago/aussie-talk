import type { TranslateRequest, TranslationProvider, TranslationResult, TranslationService } from './types';
import { getCached, putCached } from './cache';
import { ServiceError } from '../providers/cloud';
import { runChain, withTimeout } from './fallback';
import { lowMemory } from './memory';
import { network } from './network';
import { numbersKept } from './numbers';
import { matchPieces, suggest } from './phrasebook';

const CLOUD_TIMEOUT = 6500; // 서비스마다 3초씩, 기기 결과는 LOCAL_HOLD 뒤에 이미 보인다
const LOCAL_HOLD = 900;
const NEURAL_TIMEOUT = 30000; // 콜드 스타트(모델 올리기) 포함. 그동안 추천 문장이 이미 떠 있다.

/**
 * 순서
 *  1) 문장집 완전 일치 (0ms, 사람이 검수한 호주식 문장)
 *  2) 로컬 캐시 (0ms)
 *  3) 비슷한 문장 추천을 즉시 표시하면서
 *     - 온라인 + 클라우드 설정됨: 기기 모델과 동시에 출발 -> 온라인 결과를 쓰고, 늦으면 기기 결과를 먼저 보여 준다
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

    // 폰에서는 입력 중 미리보기에 무거운 모델을 쓰지 않는다
    if (req.live && lowMemory) return emit({ status: 'pending', suggestions: [] });

    const neural = { id: 'neural', ready: () => this.neural.isReady(from, to), timeoutMs: NEURAL_TIMEOUT,
      // 아는 문장은 문장집 번역을 쓰고, 모르는 문장만 모델에 맡긴다
      run: async (s: AbortSignal) => {
        const out: string[] = [];
        for (const p of pieces) out.push(p.hit ?? await this.neural.translate({ text: p.source, from, to, signal: s }));
        return out.join(' ');
      } };
    const save = (value: string, provider: 'neural' | 'cloud') => {
      if (!req.live) void putCached(from, to, text, value, provider);
      return emit({ text: value, provider, limited: provider === 'neural' && !req.live && !!(this.cloud as { limited?: boolean }).limited });
    };

    try {
      if (cloudReady) {
        // 기기 모델도 함께 돌리되, 온라인 결과가 LOCAL_HOLD 안에 오면 그것만 보여 준다(엉뚱한 문장이 먼저 번쩍이지 않게).
        // 폰에서는 온라인이 실패했을 때만 모델을 올린다.
        const start = () => { const p = runChain([neural], signal).then((r) => r.value); p.catch(() => {}); return p; };
        const local = cached || lowMemory ? null : start();
        let done = false;
        const hold = setTimeout(() => { local?.then((v) => { if (!done) emit({ text: v, provider: 'neural' }); }, () => {}); }, LOCAL_HOLD);
        try {
          const v = await withTimeout((s) => this.cloud.translate({ ...req, text, signal: s }), CLOUD_TIMEOUT, signal);
          done = true;
          return save(v, 'cloud');
        } catch (e) {
          if (signal?.aborted) throw e;
          if (!(e instanceof ServiceError)) network.reportFailure(); // 한도 초과 등은 오프라인이 아니다
          if (cached) return settled!;
          const v = await (local ?? start());
          done = true;
          return save(v, 'neural');
        } finally { clearTimeout(hold); }
      }
      return save((await runChain([neural], signal)).value, 'neural');
    } catch (e) {
      if (signal?.aborted) throw e;
      return emit({ status: 'suggest', suggestions, online: network.online });
    }
  }
}
