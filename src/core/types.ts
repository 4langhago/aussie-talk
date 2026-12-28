/** 언어를 추가할 때 건드리는 유일한 설정. languages/{code}.json 과 1:1 */
export interface LanguagePack {
  code: string;            // 'ko'
  locale: string;          // 'ko-KR', 'en-AU'
  label: string;           // 화면 표시 이름(해당 언어로)
  enabled: boolean;        // true 인 팩만 UI 에 자동 노출
  rtl: boolean;
  speechModelId: string;   // 오프라인 STT 모델 id (offlinePack 안의 asr 모델)
  offlinePackUrl: string;  // 번역/음성 모델 manifest.json 경로
  phrasebookPath: string;  // phrasebooks/{code}.json
  /** 입력 글자로 언어를 자동 판별하는 정규식(문자 집합) */
  scriptPattern: string;
  /** 번역 전에 표준어로 바꿔 줄 지역 표현. 예: arvo -> afternoon */
  colloquial?: Record<string, string>;
  /** 번역 결과를 그 지역에서 쓰는 말로 바꾼다. 예: gasoline -> petrol */
  preferred?: Record<string, string>;
  /** 상대가 보게 될 짧은 UI 문구 */
  ui: { holdToTalk: string; speak: string };
}

export type Source = 'phrasebook' | 'cache' | 'neural' | 'cloud';

export interface TranslateRequest {
  text: string;
  from: string;
  to: string;
  signal?: AbortSignal;
  /** 입력 중 미리보기: 클라우드 호출과 캐시 저장을 하지 않는다. */
  live?: boolean;
}

export interface TranslationProvider {
  readonly id: Source;
  readonly requiresNetwork: boolean;
  /** 즉시 답할 수 있는가. 네트워크 대기 없이 판단해야 한다. */
  isReady(from: string, to: string): boolean;
  translate(req: TranslateRequest): Promise<string>;
}

export interface Suggestion { id: string; source: string; target: string; score: number }

export interface TranslationResult {
  status: 'done' | 'pending' | 'suggest';
  text: string;
  provider?: Source;
  ms: number;
  /** 숫자가 빠지거나 바뀐 것 같으면 true. 금액·시간·약 용량 실수를 막는다. */
  checkNumbers?: boolean;
  suggestions: Suggestion[];
}

export interface TranslationService {
  /**
   * 결과가 나아질 때마다 onUpdate 를 부른다.
   * (문장집·캐시 즉답 → 기기 내 모델 → 클라우드 교체)
   */
  translate(req: TranslateRequest, onUpdate: (r: TranslationResult) => void): Promise<TranslationResult>;
}

export type STTState = 'preparing' | 'listening' | 'recognizing';

export interface STTSession {
  /** 버튼을 뗐을 때. 최종 텍스트를 돌려준다. */
  stop(): Promise<string>;
  cancel(): void;
}

export interface STTEngine {
  readonly id: string;
  readonly requiresNetwork: boolean;
  isReady(lang: LanguagePack): boolean;
  start(lang: LanguagePack, cb: {
    onState(s: STTState): void;
    onPartial(text: string): void;
  }): Promise<STTSession>;
}

export interface TTSEngine {
  readonly id: string;
  isReady(lang: LanguagePack): boolean;
  speak(text: string, lang: LanguagePack): Promise<void>;
  stop(): void;
}
