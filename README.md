# Triplan

여행 일정표(텍스트·URL·스크린샷·PDF)를 넣으면 항공편/공항 안내, AI 추천 경로, 동승자 연령별 준비물 체크리스트를 만들고
링크 하나로 동승자와 공유하는 반응형 웹앱. 오프라인에서도 열람·체크 가능.

## 구성

| 영역 | 구현 |
|---|---|
| 프레임워크 | Next.js 16 (App Router), TypeScript |
| DB | Postgres (`postgres` 드라이버, `db/schema.sql`) — Vercel Postgres / Neon / Supabase 등 |
| AI | Anthropic Claude (`claude-opus-5-5`, adaptive thinking, 서버측 refusal fallback) |
| 검색 그라운딩 | Claude 서버 도구 `web_search` / `web_fetch` (항공편 대조, 공항 안내, 여행지 사실 정보) |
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

## 권한

- 공유 링크(`/t/:token`, 추측 불가능한 128bit 토큰): 열람, 준비물 체크, 준비물 추가
- 편집 키(생성한 기기의 localStorage, 서버에는 해시만 저장): 일정·항공 수정, 동승자, 체크리스트 생성, 메모.
  다른 기기에서는 '공유' 탭의 편집 링크(`#key=...`)로 권한을 옮김

## 로컬 실행

```bash
cp .env.example .env.local   # DATABASE_URL, ANTHROPIC_API_KEY 입력
npm install
DATABASE_URL=... npm run db:migrate
npm run dev
```

서비스 워커는 production 빌드(`npm run build && npm start`)에서만 등록된다.

## Vercel 배포

1. 저장소 연결 → Storage에서 Postgres(Neon) 추가 (`DATABASE_URL` 자동 설정, 풀러 URL 사용 가능)
2. 환경변수 `ANTHROPIC_API_KEY` (선택: `AERODATABOX_API_KEY`, `TRIPLAN_MODEL`)
3. 최초 1회 `DATABASE_URL=... npm run db:migrate`
4. AI 라우트는 `maxDuration = 300`초. 경로·체크리스트 생성은 검색을 포함해 1~3분 걸릴 수 있다
5. 서버리스 요청 크기 제한(4.5MB) 때문에 이미지는 브라우저에서 2000px JPEG로 줄여 올리고, 파일당 4MB로 제한

## 알려진 한계 / 다음 단계

- 실시간 동기화는 폴링(5초). 사용자가 많아지면 Postgres LISTEN/NOTIFY + SSE 또는 Supabase Realtime으로 교체
- 경로·체크리스트 생성은 요청 안에서 동기 실행. 규모가 커지면 큐(Vercel Queues/Inngest 등)로 분리
- AeroDataBox 응답 형식은 문서 기준으로 방어적으로 파싱함 — 키를 넣고 실제 편명으로 한 번 확인 필요
- 오프라인에서 일정·항공 *수정*은 불가(열람·체크·메모만). 충돌 처리는 마지막 쓰기 우선
