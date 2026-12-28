import { languages } from '../languages/registry';
import { network } from '../core/network';
import { downloadPack, onPackChange, packStatus, type Group } from '../core/packs';
import { clearCache } from '../core/cache';
import { state } from './state';
import { $, h } from './dom';

export const mb = (n: number) => `${Math.max(1, Math.round(n / 1e6))}MB`;
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const iosBrowser = /iPhone|iPad/.test(navigator.userAgent) && !standalone;

export function mountTopBar() {
  const badge = $('badge'), dir = $('direction'), sheet = $<HTMLDialogElement>('sheet');

  const drawBadge = () => {
    const ready = packStatus('text').ready;
    badge.dataset.s = network.online ? 'on' : ready ? 'off' : 'need';
    badge.lastElementChild!.textContent = network.online ? (ready ? '온라인' : '온라인 · 팩 없음') : ready ? '오프라인 번역 중' : '오프라인 · 문장집만';
    badge.setAttribute('aria-label', `${badge.textContent}, 설정 열기`);
  };
  const drawDirection = () => {
    if (languages().length <= 2) {
      dir.replaceChildren(h('button', { type: 'button', className: 'swap', ariaLabel: `${state.from.label}에서 ${state.to.label}로 번역 중. 누르면 방향 전환`, onclick: () => state.swap() },
        state.from.label, h('b', {}, '⇄'), state.to.label));
      return;
    }
    // 언어팩이 3개 이상이면 선택기가 자동으로 나타난다.
    const pick = (cur: string, on: (c: string) => void) => {
      const s = h('select', { onchange: () => on(s.value) }, ...languages().map((l) => h('option', { value: l.code, selected: l.code === cur }, l.label)));
      return s;
    };
    dir.replaceChildren(pick(state.from.code, (c) => state.set(c, state.to.code)),
      h('button', { type: 'button', className: 'swap', ariaLabel: '방향 전환', onclick: () => state.swap() }, h('b', {}, '⇄')),
      pick(state.to.code, (c) => state.set(state.from.code, c)));
  };

  const pack = (g: Group, name: string, why: string) => {
    const s = packStatus(g);
    return h('div', { className: 'pack' },
      h('p', {}, h('strong', {}, name), s.ready ? ' · 준비됨' : ''),
      h('small', {}, why),
      s.busy && h('progress', { max: s.total || 1, value: s.have }),
      s.busy && h('small', {}, `${mb(s.have)} / ${mb(s.total)} · 화면을 켜 두세요`),
      !!s.error && !s.busy && h('small', { className: 'err' }, s.error),
      !s.ready && !s.busy && h('button', { type: 'button', className: 'primary', onclick: () => void downloadPack(g) },
        `${s.have ? '이어받기' : '받기'}${s.total ? ` (${mb(s.total - s.have)})` : ''}`));
  };
  const drawSheet = () => {
    if (!sheet.open) return;
    const auto = h('input', { type: 'checkbox', checked: state.autoSpeak, onchange: () => { state.autoSpeak = auto.checked; } });
    sheet.replaceChildren(
      h('h2', {}, '오프라인 준비'),
      (iosBrowser && h('p', { className: 'note' }, '아이폰은 먼저 공유 버튼에서 "홈 화면에 추가"를 하고, 홈 화면 아이콘으로 연 뒤 받으세요. Safari에서 받은 팩은 홈 화면 앱과 따로 저장됩니다.')) || '',
      pack('text', '번역팩', '인터넷 없이 모든 문장을 번역합니다.'),
      pack('voice', '음성팩', '인터넷 없이 한국어·영어 말소리를 알아듣습니다.'),
      h('label', { className: 'toggle' }, '말한 뒤 번역을 바로 읽어주기', auto),
      h('div', { className: 'sheet-end' },
        h('button', { type: 'button', className: 'plain', onclick: async (e) => { await clearCache(); (e.target as HTMLElement).textContent = '삭제했습니다'; } }, '저장된 번역 삭제'),
        h('button', { type: 'button', className: 'plain', onclick: () => sheet.close() }, '닫기')));
  };

  badge.onclick = () => { sheet.showModal(); drawSheet(); };
  sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
  network.onChange(drawBadge);
  onPackChange(() => { drawBadge(); drawSheet(); });
  state.subscribe(drawDirection);
  drawBadge();
  drawDirection();
}
