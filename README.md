# Triplan

여행 일정표(텍스트·URL·스크린샷·PDF)를 넣으면 항공편/공항 안내, AI 추천 경로, 동승자 연령별 준비물 체크리스트를 만들고
링크 하나로 동승자와 공유하는 반응형 웹앱. 오프라인에서도 열람·체크 가능.

## 구성

| 영역 | 구현 |
|---|---|
| 프레임워크 | Next.js 16 (App Router), TypeScript |
| DB | Postgres (`postgres` 드라이버, `db/schema.sql`) — Vercel Postgres / Neon / Supabase 등 |
| AI | Claude (`claude-opus-5-5`) 또는 Gemini (`gemini-3.8-flash`, `GEMINI_MODEL`로 변경) — 키가 있는 것만 활성화, 둘 다 있으면 화면에서 선택 |
| 검색 그라운딩 | Claude: 서버 도구 `web_search`/`web_fetch` · Gemini: Google Search Grounding (`googleSearch`) |
| 항공편 조회 API | AeroDataBox(선택, `AERODATABOX_API_KEY`) — `lib/flights/provider.ts` |
| 실시간 공유 | 5초 rev 비교 폴링(변경 없으면 204) |
| 오프라인 | Service Worker(`public/sw.js`) + localStorage 스냅샷 + 변경 대기열 |

## 흐름

1. **`/new` 1단계** — 입력 → `/api/extract` 가 원문에 있는 정보만 추출 → 사용자가 확인·수정 후 저장
2. 저장 직후 **`/api/trips/:token/enrich`** — 항공편 대조(API → 없으면 웹 검색), 공항·터미널 안내, 날짜별 추천 경로
3. **2단계** — 동승자(영유아/어린이/청소년/성인/시니어) 등록 → 여행지 전압·날씨·입국요건 검색 + 연령별 체크리스트 생성
4. **3단계** — 일정 사이/날짜별/전체 메모, 공유 링크

## 정확성 원칙 (구현 위치)

- **데모/가짜 폴백 없음**: AI 실패 시 `AIError`로 실제 원인(키 없음, 한도 초과, 거부 등)을 그대로 표시 (`lib/ai/runner.ts`)
- **추출 단계는 웹 검색을 쓰지 않음**: 입력에 없는 값은 `null`, 충돌은 `missingInfo`로. 항공편마다 원문 인용(`sourceQuote`) 저장
- **사용자 값은 덮어쓰지 않음**: 항공편 대조 결과는 `verification`에 별도 표시(일치/다름/없음/미확인)
- **지어낸 출처 차단**: 모델이 적은 출처 URL 중 실제 검색·열람한 URL만 남기고, 출처 없는 '일치' 판정은 '미확인'으로 강등
- **읽을 수 없는 URL**: 서버에서 직접 읽어 JS 렌더링 전용/로그인/차단 페이지를 감지하면 AI에 넘기지 않고 안내.
  읽을 수 있는 입력이 하나도 없으면 AI를 호출하지 않음 (`lib/fetchUrl.ts`). 내부망 주소(SSRF) 차단
- 추천 경로는 사용자 일정과 분리 저장되어 'AI 추천'으로 표시

## AI 공급자 (Claude / Gemini)

- `lib/ai/runner.ts`가 공급자를 고르고, `lib/ai/anthropic.ts` · `lib/ai/gemini.ts`가 실제 호출을 담당한다. 프롬프트와 스키마는 공용
- 여행마다 사용한 AI를 저장(`trips.ai_provider`)하고, 편집 권한자는 여행 화면에서 AI를 바꿔 경로·준비물을 다시 만들 수 있다
- 고른 AI의 키가 없으면 다른 AI로 몰래 바꾸지 않고 에러를 낸다
- Gemini 검색 단계는 두 번 호출한다: ① `googleSearch`로 조사 → `groundingMetadata.groundingChunks`의 실제 출처 수집,
  ② 조사 결과만 근거로 JSON 스키마 출력(출처는 `S번호`로만 인용 → 실제 출처로 치환). 모델이 URL을 지어낼 수 없다
- **무료 등급 Gemini 키는 검색 그라운딩 호출이 429로 막힐 수 있다**(2026-12 실측: 일정 추출은 동작, 경로·항공·준비물 생성은 실패). 결제(유료 등급)를 켜거나 Claude를 쓴다
- 모델 과부하(503)는 간격을 늘려 3번 재시도 후 에러로 알린다. 잦으면 `GEMINI_MODEL`을 바꾼다
- Gemini 출처 링크는 Google의 리다이렉트 주소(`vertexaisearch.cloud.google.com/...`)이며 클릭하면 원문으로 이동한다

## URL 읽기

1. 서버가 페이지를 직접 읽는다. 화면 글자가 없는(자바스크립트로 그리는) 페이지는 HTML 속 데이터(JSON-LD, Next.js/Nuxt 초기 상태, 메타 태그)에서 글자 값을 뽑는다.
2. 그래도 못 읽으면(차단·시간 초과 등) AI 쪽 읽기 도구(Claude web_fetch, Gemini URL context)로 다시 읽는다. **AI가 실제로 그 페이지를 열었다는 기록이 있을 때만** 결과를 쓰고, 아니면 "읽지 못함"으로 알린다(주소만 보고 짐작 금지).
3. Gemini 웹 붙여넣기 방식에서는 서버가 못 읽은 URL을 Gemini가 직접 열도록 프롬프트에 넣는다.
4. 로그인이 필요한 예약 페이지는 어떤 방법으로도 읽을 수 없다 → 캡처 업로드 안내.

## 가족 맞춤 일정 (AI 일정안)

- 일정 탭의 **가족 맞춤 일정**: 동승자 + 여행 속도, 하루 일과, 낮잠 시간, 유모차, 이동 배려, 이동 수단, 숙소, 관심사를 받는다 (`plan.family`).
- **AI로 일정안 만들기** (`POST /api/trips/:token/plan`, `lib/ai/planner.ts`):
  - 확정 일정(입력·예약)은 id로 고정하고 빈 시간만 채운다. AI가 빠뜨린 확정 일정은 원래 날짜로 되돌린다.
  - 웹 검색으로 영업일·연령 제한을 확인하고, 실제 열람한 출처만 남긴다.
  - 결과는 `plan.proposal`(일정안)로 저장되고, 사용자가 **적용**해야 일정이 바뀐다. 확정 일정의 메모는 유지.
- **현실성 검증** (`validateDays`):
  - `GOOGLE_MAPS_API_KEY`가 있으면 장소 존재·폐업 여부·그 날 영업시간(Places API), 일정 사이 이동 시간(Routes API)을 확인한다.
  - 키가 없으면 이동 시간은 AI 추정치로 표시한다.
  - 규칙: 이동 시간보다 간격이 짧은 일정, 낮잠 시간 겹침, 일과 밖 일정, 항공편 도착 직후·출발 3시간 전 일정, 여행 속도보다 많은 일정에 경고를 붙인다.

## 예약 연계 (여행사·액티비티)

- AI 일정안의 각 일정에 예약 힌트(`booking: {kind, keywords}`)가 붙는다: activity / tour / ticket / transfer / restaurant / lodging.
- 일정 카드의 **예약 알아보기** → 파트너 링크. 링크는 항상 서버가 만든다(`/api/go`, 오픈 리다이렉트 방지). 클릭은 `partner_clicks`에 기록된다(제휴 정산·추천 개선용).
- 기본 파트너는 Google 검색/지도. 제휴사는 `PARTNER_LINKS` 환경변수로 코드 수정 없이 추가하고 화면에 '제휴'로 표시한다.
- 실시간 상품·가격 API(여행사·액티비티 플랫폼)를 붙일 때는 `lib/partners/index.ts`에 공급자를 추가한다.

## AI 없이 쓰기 (키 0개로 동작)

API 키가 하나도 없어도 서비스가 동작합니다. 일정 입력 화면(/new)의 세 가지 방식:

| 방식 | 필요한 것 | 설명 |
|---|---|---|
| AI 자동 분석 | `ANTHROPIC_API_KEY` 또는 `GEMINI_API_KEY` | 서버가 텍스트·URL·캡처를 분석. 키가 없으면 탭이 비활성화됨 |
| Gemini 웹 (무료) | 사용자의 Gemini 웹 계정 | ① 서버가 만든 프롬프트 복사 → ② gemini.google.com에 붙여넣기(캡처는 거기 첨부) → ③ 답변 붙여넣기 → 서버가 검증 |
| 직접 입력 | 없음 | 빈 양식에서 항공편·일정을 직접 입력 |

Gemini 웹 방식의 안전장치 (`lib/manual.ts`, `app/api/manual/*`):
- 프롬프트는 화면에 노출하지 않고 버튼으로 복사합니다(자동 복사가 막힌 경우에만 접힌 상자로 표시). 진짜 암호화는 아닙니다 — AI가 읽을 수 있는 글은 사람도 읽을 수 있으므로, 대신 아래 검증으로 품질을 지킵니다.
- 요청마다 `TP-XXXXXXXX` 요청 ID를 넣고, 다른 요청의 답변을 붙여넣으면 거부합니다.
- 답변의 JSON을 추출 스키마(zod)로 검증하고, 틀리면 Gemini에 그대로 보낼 **수정 요청 프롬프트**를 만들어 줍니다.
- 결과는 저장 전에 검토 화면에서 원문과 대조합니다.

AI 없이 제공되는 기능:
- **기본 체크리스트** (`lib/rules/checklist.ts`, `POST /api/trips/:token/checklist?mode=rules`): 국가별 전압·플러그·입국 사전등록 표(`lib/rules/countries.ts`), Open-Meteo 날씨(예보 또는 작년 같은 기간), 연령대별 템플릿.
- **지도**: 일정 장소마다 구글 지도 검색 링크, 하루 일정 전체의 대중교통 경로 링크.
- **공항·항공편**: 주요 공항 공식 사이트 링크(`lib/airports.ts`), FlightAware 실시간 운항 상태 링크.
- `AERODATABOX_API_KEY`만 있으면 ‘항공편 운항 정보 대조’ 버튼으로 편명·시간 대조(경로·공항 안내는 AI 필요).

## 권한

- 공유 링크(`/t/:token`, 추측 불가능한 128bit 토큰): 열람, 준비물 체크, 준비물 추가
- 편집 키(생성한 기기의 localStorage, 서버에는 해시만 저장): 일정·항공 수정, 동승자, 체크리스트 생성, 메모.
  다른 기기에서는 '공유' 탭의 편집 링크(`#key=...`)로 권한을 옮김

## 로컬 실행

Node.js 20 이상과 Docker가 필요하다 (Docker 대신 Neon 무료 Postgres URL을 써도 된다).

```bash
docker compose up -d          # 로컬 Postgres (localhost:5432)
cp .env.example .env.local    # GEMINI_API_KEY 또는 ANTHROPIC_API_KEY 입력
npm install
npm run db:migrate
npm run dev                   # http://localhost:3000
```

서비스 워커는 production 빌드(`npm run build && npm start`)에서만 등록된다.

## Vercel 배포

1. Vercel에서 GitHub 저장소 Import
2. Storage → Postgres(Neon) 생성 후 프로젝트에 연결 (`DATABASE_URL` 자동 설정)
3. 선택 환경변수: `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_MODEL`, `AERODATABOX_API_KEY`, `GOOGLE_MAPS_API_KEY`, `PARTNER_LINKS`. AI 키가 없어도 Gemini 웹·직접 입력·기본 체크리스트로 동작
4. Redeploy. 빌드(`npm run build`)가 먼저 `db/schema.sql`을 적용하므로 테이블을 따로 만들 필요가 없다 (여러 번 실행해도 데이터 유지)
5. AI 라우트는 `maxDuration = 300`초. 경로·체크리스트 생성은 1~3분 걸릴 수 있어 Hobby 요금제 제한에 걸리면 Pro 필요
6. 서버리스 요청 크기 제한(4.5MB) 때문에 이미지는 브라우저에서 2000px JPEG로 줄여 올리고, 파일당 4MB로 제한

## 알려진 한계 / 다음 단계

- 실시간 동기화는 폴링(5초). 사용자가 많아지면 Postgres LISTEN/NOTIFY + SSE 또는 Supabase Realtime으로 교체
- 경로·체크리스트 생성은 요청 안에서 동기 실행. 규모가 커지면 큐(Vercel Queues/Inngest 등)로 분리
- AeroDataBox 응답 형식은 문서 기준으로 방어적으로 파싱함 — 키를 넣고 실제 편명으로 한 번 확인 필요
- 오프라인에서 일정·항공 *수정*은 불가(열람·체크·메모만). 충돌 처리는 마지막 쓰기 우선
