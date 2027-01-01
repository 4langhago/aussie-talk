import { languages } from '../languages/registry';
import { network } from '../core/network';
import { downloadPack, onPackChange, packStatus, type Group } from '../core/packs';
import { clearCache } from '../core/cache';
import { cloudOn, gemini, geminiKey } from '../providers/cloud';
import { state } from './state';
import { $, h } from './dom';

export const mb = (n: number) => `${Math.max(1, Math.round(n / 1e6))}MB`;
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const iosBrowser = /iPhone|iPad/.test(navigator.userAgent) && !standalone;

export function mountTopBar(onCloudChange: () => void) {
  const badge = $('badge'), dir = $('direction'), sheet = $<HTMLDialogElement>('sheet');

  const drawBadge = () => {
    const ready = packStatus('text').ready;
    badge.dataset.s = network.online ? 'on' : ready ? 'off' : 'need';
    badge.lastElementChild!.textContent = network.online ? '온라인' : ready ? '오프라인' : '문장집만';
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
      s.ariaLabel = '언어 선택';
      return s;
    };
    dir.replaceChildren(pick(state.from.code, (c) => state.set(c, state.to.code)),
      h('button', { type: 'button', className: 'swap only', ariaLabel: '방향 전환', onclick: () => state.swap() }, h('b', {}, '⇄')),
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
  const cloudBox = () => {
    const on = h('input', { type: 'checkbox', checked: cloudOn.get(), onchange: () => { cloudOn.set(on.checked); onCloudChange(); } });
    const key = h('input', { type: 'password', id: 'gkey', autocomplete: 'off', placeholder: geminiKey.get() ? '키가 저장되어 있습니다' : 'Gemini API 키 붙여넣기', ariaLabel: 'Gemini API 키' });
    const msg = h('small', {}, geminiKey.get() ? '고급 번역을 쓰는 중입니다.' : '키는 이 휴대폰에만 저장되고 Google에만 전송됩니다.');
    const save = h('button', { type: 'button', className: 'primary', onclick: async () => {
      const v = key.value.trim();
      if (!v) return;
      msg.textContent = '확인하는 중…'; save.disabled = true;
      try {
        await gemini([{ text: '안녕하세요' }], 'Translate from Korean to English. Output only the translation.', AbortSignal.timeout(10000), v);
        geminiKey.set(v); onCloudChange(); drawSheet();
      } catch (e) { msg.className = 'err'; msg.textContent = e instanceof TypeError ? '연결하지 못했습니다. 인터넷을 확인해 주세요.' : `저장하지 않았습니다. ${e instanceof Error ? e.message : ''}`; }
      save.disabled = false;
    } }, '확인하고 저장');
    return h('div', { className: 'pack' },
      h('label', { className: 'toggle flat' }, '인터넷이 될 때 온라인 번역 쓰기', on),
      h('small', {}, '켜면 입력한 문장이 번역 서비스(MyMemory, 키를 넣으면 Google Gemini)로 전송됩니다. 민감한 내용은 끄고 쓰세요.'),
      h('details', { open: !geminiKey.get() }, h('summary', {}, `번역 품질 높이기 (Gemini)${geminiKey.get() ? ' · 사용 중' : ''}`),
        h('small', {}, '앞뒤 대화를 보고 번역해 기본 번역보다 자연스럽습니다. ', h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener' }, 'Google AI Studio'), '에서 키를 만들어 붙여넣으세요.'),
        key, save, msg,
        !!geminiKey.get() && h('button', { type: 'button', className: 'plain', onclick: () => { geminiKey.set(''); onCloudChange(); drawSheet(); } }, '키 삭제')));
  };
  const drawSheet = () => {
    if (!sheet.open) return;
    const auto = h('input', { type: 'checkbox', checked: state.autoSpeak, onchange: () => { state.autoSpeak = auto.checked; } });
    sheet.replaceChildren(
      h('h2', {}, '온라인 번역'),
      cloudBox(),
      h('h2', { className: 'next' }, `오프라인 준비 (${state.from.label} ↔ ${state.to.label})`),
      (iosBrowser && h('p', { className: 'note' }, '아이폰은 먼저 공유 버튼에서 "홈 화면에 추가"를 하고, 홈 화면 아이콘으로 연 뒤 받으세요. Safari에서 받은 팩은 홈 화면 앱과 따로 저장됩니다.')) || '',
      pack('text', '번역팩', '인터넷이 없을 때 쓰는 비상용입니다. 뜻이 틀릴 수 있으니 짧게 말해 주세요.'),
      pack('voice', '음성팩', [state.from, state.to].some((l) => !l.speechModelId) ? `인터넷 없이 ${[state.from, state.to].filter((l) => l.speechModelId).map((l) => l.label).join(', ')}만 알아듣습니다. ${[state.from, state.to].filter((l) => !l.speechModelId).map((l) => l.label).join(', ')} 말소리는 인터넷이 필요합니다.` : '인터넷 없이 두 언어의 말소리를 알아듣습니다.'),
      h('label', { className: 'toggle' }, '누르고 말한 뒤 번역 읽어주기', auto),
      h('div', { className: 'sheet-end' },
        h('button', { type: 'button', className: 'plain', onclick: async (e) => { await clearCache(); (e.target as HTMLElement).textContent = '삭제했습니다'; } }, '저장된 번역 삭제'),
        h('button', { type: 'button', className: 'plain', onclick: () => sheet.close() }, '닫기')));
  };

  badge.onclick = () => { sheet.showModal(); drawSheet(); };
  sheet.onclick = (e) => { if (e.target === sheet) sheet.close(); };
  network.onChange(drawBadge);
  onPackChange(() => { drawBadge(); if (!sheet.contains(document.activeElement) || !(document.activeElement as HTMLInputElement).value) drawSheet(); });
  state.subscribe(drawDirection);
  drawBadge();
  drawDirection();
}
