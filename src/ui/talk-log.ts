import type { LanguagePack, Suggestion, TranslationResult } from '../core/types';
import { downloadPack, onPackChange, packStatus } from '../core/packs';
import { phrasesFor } from '../core/phrasebook';
import type { WebTTS } from '../speech/web-tts';
import { HOME, state } from './state';
import { iosBrowser, mb } from './top-bar';
import { $, h } from './dom';

const LABEL = { phrasebook: '여행 문장집', cache: '저장된 번역', neural: '기기 번역(참고용)', cloud: '온라인 번역' } as const;
/** 자동 번역이 틀리면 위험한 말 */
const HEALTH = /아파|아프|열이 |토했|토할|설사|배탈|알레르기|임신|피가|다쳤|숨을|숨쉬|혈압|당뇨|천식|처방|복용|약을|allerg|medicine|tablet|pill|dose|symptom|pregnan|blood/i;
const KEEP = 60; // 화면에는 최근 대화만 둔다

export class TalkLog {
  private el = $('log');
  private live: HTMLElement | null = null;
  private view: 'empty' | 'phrases' | 'talk' = 'empty';
  private talk: HTMLElement[] = [];

  constructor(private tts: WebTTS, private onPick: (s: Suggestion) => void) {
    this.empty();
    onPackChange(() => { if (this.view === 'empty') this.empty(); });
    state.subscribe(() => { if (this.view === 'empty') this.empty(); });
  }

  speak(text: string, lang: LanguagePack) {
    if (!this.tts.isReady(lang)) return this.say(`${lang.label} 음성이 기기에 없습니다. 휴대폰 설정에서 음성을 받아 주세요.`);
    this.tts.speak(text, lang).catch(() => this.say('읽어주기가 막혔습니다. 무음 모드와 음량을 확인하고 다시 눌러 주세요.'));
  }

  /** 새 카드 하나를 만들고, 결과가 나아질 때마다 그 카드만 갱신한다. */
  card(source: string, from: LanguagePack, to: LanguagePack, live = false) {
    this.show();
    const el = this.live ?? h('article', { className: 'card' });
    this.live = live ? el : null;
    if (!el.isConnected) { this.el.append(el); }
    if (!live) { this.talk.push(el); while (this.talk.length > KEEP) this.talk.shift()!.remove(); }
    const update = (r: TranslationResult) => {
      const src = h('p', { className: 'src', lang: from.locale, dir: from.rtl ? 'rtl' : 'ltr' }, source);
      if (r.status === 'done') {
        const out = h('button', { type: 'button', className: `out${r.text.length > 70 ? ' long' : ''}`, lang: to.locale, dir: to.rtl ? 'rtl' : 'ltr', ariaLabel: `${r.text}. 크게 보기`, onclick: () => this.big(r.text, to) }, r.text);
        el.replaceChildren(src, out, r.provider !== 'phrasebook' && r.provider !== 'cloud' && HEALTH.test(source) ? h('p', { className: 'note' }, '⚠️ 건강 관련 문장은 자동 번역이 틀릴 수 있습니다. 아래 병원 버튼의 문장을 쓰거나 짧게 나눠 말해 주세요.') : '', r.checkNumbers ? h('p', { className: 'note' }, '⚠️ 숫자가 다를 수 있습니다. 원문과 비교해 주세요.') : '', h('div', { className: 'acts' },
          h('button', { type: 'button', className: 'main', onclick: () => this.speak(r.text, to) }, '🔊 읽어주기'),
          h('button', { type: 'button', onclick: () => this.speak(source, from) }, '원문 듣기'),
          h('small', {}, `${r.limited ? '온라인 한도 초과 · ' : ''}${LABEL[r.provider!]} · ${r.ms < 5 ? '즉시' : `${(r.ms / 1000).toFixed(2)}초`}`)));
      } else {
        const waiting = r.status === 'pending';
        // 미리보기 중 글자가 깜빡이지 않도록 직전 결과를 흐리게 남겨 둔다.
        const old = waiting && live ? el.querySelector('.out') : null;
        if (old) { old.classList.add('pending'); el.querySelector('.src')!.textContent = source; return; }
        el.replaceChildren(src,
          h('p', { className: 'note' }, waiting ? (live ? '…' : '번역하는 중…')
            : r.suggestions.length ? '그대로 번역할 수 없어 비슷한 문장을 찾았습니다. 뜻이 맞는지 보고 고르세요.'
            : packStatus('text').ready ? '번역하지 못했습니다. 문장을 짧게 나눠 다시 입력해 주세요.'
            : r.online ? '온라인 번역을 지금 쓸 수 없고 번역팩도 없습니다. 왼쪽 위 상태를 눌러 번역팩을 받아 두세요.'
            : '번역팩이 없어 문장집에 있는 말만 됩니다. 왼쪽 위 상태를 눌러 번역팩을 받아 주세요.'),
          ...r.suggestions.map((s) => this.row(s)));
      }
      this.bottom();
    };
    return { el, update };
  }

  dropLive() {
    this.live?.remove();
    this.live = null;
    if (!this.talk.length && this.view === 'talk') this.empty();
  }

  say(text: string) {
    this.show();
    const n = h('p', { className: 'note' }, text);
    this.el.append(n);
    this.bottom();
    setTimeout(() => { n.remove(); if (!this.talk.length && !this.live && this.view === 'talk') this.empty(); }, 5000);
  }

  phrases(id: string, title: string) {
    this.view = 'phrases';
    const mine = state.from.code === HOME, sos = [state.from, state.to].find((l) => l.emergency)?.emergency;
    this.el.replaceChildren(h('div', { className: 'list' },
      (id === 'medical' || id === 'trouble') && !!sos && h('a', { className: 'sos', href: `tel:${sos.number}` }, sos.label),
      h('h2', {}, mine ? `${title} · 누르면 읽어 줍니다` : `${title} · 상대가 자주 하는 말`),
      ...phrasesFor(id, state.from.code, state.to.code, mine).map((s) => this.row(s))));
    this.el.scrollTop = 0;
  }

  /** 문장 목록을 닫고 대화로 돌아온다. */
  show() {
    if (this.view === 'talk') return;
    this.view = 'talk';
    this.el.replaceChildren(...this.talk, ...(this.live ? [this.live] : []));
    this.bottom();
  }
  home() { this.talk.length ? this.show() : this.empty(); }

  private empty() {
    this.view = 'empty';
    const t = packStatus('text');
    const setup = !t.ready && h('div', { className: 'setup' },
      h('p', {}, iosBrowser ? '아이폰은 공유 버튼 → "홈 화면에 추가" 후, 홈 화면 아이콘으로 열어 번역팩을 받으세요.' : '번역팩을 한 번 받아 두면 인터넷 없이도 모든 문장을 번역합니다.'),
      !iosBrowser && (t.busy ? h('progress', { max: t.total || 1, value: t.have, style: 'width:100%' as any })
        : h('button', { type: 'button', className: 'primary', onclick: () => void downloadPack('text') }, `번역팩 받기${t.total ? ` (${mb(t.total - t.have)})` : ''}`)),
      !!t.error && h('p', { className: 'note err' }, t.error));
    this.el.replaceChildren(h('div', { className: 'list' }, setup,
      h('h2', {}, state.from.code === HOME ? '처음 건넬 말' : '상대가 자주 하는 말'),
      ...phrasesFor('basic', state.from.code, state.to.code, state.from.code === HOME)
        .slice(0, 5).map((s) => this.row(s))));
  }

  private row(s: Suggestion) {
    return h('button', { type: 'button', className: 'row', onclick: () => this.onPick(s) }, h('strong', {}, s.source), h('span', {}, s.target));
  }

  private big(text: string, lang: LanguagePack) {
    const d = $<HTMLDialogElement>('big');
    const p = h('p', { lang: lang.locale, dir: lang.rtl ? 'rtl' : 'ltr' }, h('span', {}, text));
    d.replaceChildren(p, h('div', { className: 'acts' },
      h('button', { type: 'button', onclick: () => this.speak(text, lang) }, `🔊 ${lang.ui.speak}`),
      h('button', { type: 'button', onclick: () => d.close() }, '닫기')));
    d.showModal();
    // 화면에 꽉 차는 가장 큰 글자를 찾는다.
    let size = 92;
    do p.style.fontSize = `${size}px`; while ((p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth) && (size -= 4) > 28);
  }

  private bottom() { this.el.scrollTop = this.el.scrollHeight; }
}
