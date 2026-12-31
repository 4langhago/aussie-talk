# 바로통역 (한국어 · English · Indonesia)

설치형 웹앱(PWA). 번역과 음성 인식이 휴대폰 안에서 돌아 비행기 모드에서도 동작합니다.

## 실행

```bash
npm ci
npm run packs     # 오프라인 모델 내려받기(최초 1회, 약 160MB)
npm run dev       # 개발
npm run build && npm run preview   # 서비스워커까지 확인: http://localhost:4173
```

마이크와 오프라인 저장은 **HTTPS 또는 localhost** 에서만 됩니다. 휴대폰 시험은 배포 주소로 하세요.

### GitHub Pages 배포
주소: https://4langhago.github.io/aussie-talk/

`main` 에 올리면 GitHub Actions 가 모델을 받아 빌드하고 `gh-pages` 브랜치로 배포합니다.
Settings → Pages 의 Source 는 "Deploy from a branch / gh-pages" 로 둡니다.

## 구조

```
src/
  core/
    types.ts                LanguagePack · TranslationService · STTEngine · TTSEngine 인터페이스
    network.ts              오프라인 감지(onLine + 실제 도달 확인 + 실패 신고)
    fallback.ts             폴백 체인(준비 안 되면 건너뜀, 시간 초과 시 다음)
    translation-service.ts  문장집 → 캐시 → 기기 모델/클라우드 → 추천
    phrasebook.ts           완전 일치 번역, 비슷한 문장 추천
    packs.ts                모델 팩 이어받기·해시 검증·저장
    cache.ts                번역 결과 IndexedDB 캐시
    numbers.ts              숫자 누락 경고
  providers/  neural.ts(기기 모델) · cloud.ts(프록시) · polish.ts(호주 표현 보정)
  speech/     web-stt.ts(온라인) · ondevice-stt.ts(오프라인) · web-tts.ts · speech-service.ts
  workers/    번역·음성 추론(화면을 멈추지 않게 분리)
  ui/         top-bar · talk-log · mic-button
  languages/  ko.json · en.json · registry.ts
  phrasebooks/ ko.json · en.json · index.json
scripts/      fetch-packs.mjs(모델 준비) · build-sw.mjs(서비스워커)
server/       worker.js(선택: 클라우드 번역 프록시)
```

## 폴백 순서

| | 온라인 | 오프라인 |
|---|---|---|
| 번역 | 문장집 → 캐시 → 기기 모델 즉시 표시 → 클라우드 결과로 교체(설정 시, 2.5초 제한) | 문장집 → 캐시 → 기기 모델 → 비슷한 문장 추천 |
| 음성 인식 | 브라우저 실시간 인식 → 음성팩 | 음성팩 → 키보드 받아쓰기 안내 |
| 읽어주기 | OS 음성(en-AU, ko-KR) | OS 음성(기기에 저장된 것) |

온라인 번역은 Gemini(사용자가 앱 설정에 넣은 키, 그 기기에만 저장) → 프록시(`server/worker.js`, 선택) → MyMemory(키 없음, IP 당 하루 한도) 순서로 씁니다. 설정에서 끌 수 있습니다.

마이크를 누르고 있으면 한 문장 통역, 짧게 누르면 말이 끊길 때마다 번역하는 실시간 통역입니다.

## 회화 데이터 늘리기

- `data/phrases.txt` 문장: `한국어;다른 표현 | English;another way | Bahasa;variasi`, 현지인이 하는 말은 앞에 `>`, 인니어 전용은 `[id]`
- `data/words.txt` 문형에 끼우는 단어, `data/patterns.txt` 문형
- `data/tests.txt` 꼭 맞아야 하는 번역. `npm test` 로 확인하며, 틀리면 배포가 멈춥니다.
- `scripts/simulate.mjs` 대화 시뮬레이션: `printf 'ko>id 얼마예요?\n' | node scripts/simulate.mjs`

앱은 문장집(말투 차이 허용) → 문형 → 기기 모델 순서로 번역합니다.

## 언어 추가 (예: 일본어)

1. `src/languages/ja.json` 추가(`enabled: true`)
2. `src/phrasebooks/ja.json` 추가(같은 문장 id 사용)
3. `scripts/fetch-packs.mjs` 에 `mt-ja-en`, `mt-en-ja`, 음성 모델을 넣어 `packs/ja` 생성

선택기에 자동으로 나타납니다. 영어가 끼지 않는 쌍(한↔일)은 영어를 거쳐 번역합니다. 문형 엔진(`grammar.ts`)은 한·영·인니만 지원합니다.

## 모델과 라이선스

| 구성 | 출처 | 라이선스 |
|---|---|---|
| 번역 모델 | Mozilla Firefox Translations | MPL-2.0 |
| 번역 엔진 | Bergamot WASM | MPL-2.0 |
| 영어 음성 | Moonshine v2 tiny | MIT |
| 한국어 음성 | Moonshine v2 tiny | Moonshine Community License(비상업 및 연 매출 100만 달러 미만 조건. 앱을 판매하기 전 원문 확인) |

## 알려진 한계

- 기기 모델은 작아서 주어가 빠진 한국어나 관용구를 틀릴 수 있습니다. 약·알레르기는 퀵칩 문장을 쓰세요.
- iOS 는 앱을 열 때 키보드를 자동으로 띄우지 못하게 막습니다. 입력창을 한 번 눌러야 합니다.
