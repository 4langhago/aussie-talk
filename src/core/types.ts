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
  /** 이 언어를 쓰는 곳의 긴급전화 */
  emergency?: { number: string; label: string };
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
  /** 앞선 대화. 클라우드 번역이 생략된 주어·지시어를 알아듣게 한다. */
  context?: { source: string; target: string }[];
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
  /** 온라인 번역까지 시도했지만 실패했다 */
  online?: boolean;
  /** 인터넷은 되지만 온라인 번역 한도를 다 써서 기기 모델로 번역했다 */
  limited?: boolean;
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
  /** onSegment 가 있으면 실시간 통역: 말이 잠깐 끊길 때마다 한 문장씩 넘기고 계속 듣는다. */
  start(lang: LanguagePack, cb: {
    continuous?: () => boolean;
    /** 시작을 기다리는 중에 취소할 때 */
    signal?: AbortSignal;
    onSegment?: (text: string) => void;
    /** 듣기가 저절로 끝났을 때(연결 끊김 등) */
    onEnd?: (error: string) => void;
    /** 듣기는 계속되지만 한 문장을 알아듣지 못했을 때 */
    onMiss?: () => void;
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
