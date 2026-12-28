import type { LanguagePack, TTSEngine } from '../core/types';

/** OS 내장 음성. 기기에 저장된 음성(localService)을 우선해 오프라인에서도 읽는다. */
export class WebTTS implements TTSEngine {
  readonly id = 'os-voice';
  private voices: SpeechSynthesisVoice[] = [];
  private keep: SpeechSynthesisUtterance | null = null; // 일부 브라우저의 조기 GC 방지

  constructor() {
    if (!('speechSynthesis' in window)) return;
    const load = () => { this.voices = speechSynthesis.getVoices(); };
    load();
    speechSynthesis.addEventListener?.('voiceschanged', load);
  }

  isReady(lang: LanguagePack) { return 'speechSynthesis' in window && (!this.voices.length || !!this.pick(lang)); }

  private pick(lang: LanguagePack) {
    const norm = (s: string) => s.replace('_', '-').toLowerCase();
    const score = (v: SpeechSynthesisVoice) =>
      (norm(v.lang) === norm(lang.locale) ? 4 : 0) + (v.localService ? 2 : 0) + (v.default ? 1 : 0);
    return this.voices.filter((v) => norm(v.lang).startsWith(lang.code)).sort((a, b) => score(b) - score(a))[0];
  }

  /** iOS 는 첫 음성 출력이 터치 안에서 일어나야 한다. 마이크를 누르는 순간 빈 소리로 잠금을 푼다. */
  unlock() {
    if (this.keep || !('speechSynthesis' in window)) return;
    this.keep = new SpeechSynthesisUtterance(' ');
    this.keep.volume = 0;
    speechSynthesis.speak(this.keep);
  }

  speak(text: string, lang: LanguagePack): Promise<void> {
    if (!('speechSynthesis' in window)) return Promise.reject(new Error('이 기기는 읽어주기를 지원하지 않습니다'));
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang.locale;
    const v = this.pick(lang);
    if (v) u.voice = v;
    u.rate = 0.95;
    this.keep = u;
    return new Promise((res, rej) => {
      u.onend = () => res();
      u.onerror = (e) => (e.error === 'canceled' || e.error === 'interrupted' ? res() : rej(new Error(e.error)));
      speechSynthesis.speak(u);
    });
  }
  stop() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
}
