# StayInKo — Codex 작업 지침

레포 루트가 아니라 `stayinko/` 폴더가 앱이다. 모든 작업은 이 폴더 기준으로 한다.

## 프로젝트 지도

- `dist/` — 정적 앱 소스 (빌드 과정 없음). `dist/app.js`가 메인, 기능별 모듈이 분리돼 있다.
  - `dist/community-layout.js` — Community 글 종류/카테고리 정의 (단일 진실 공급원)
  - `dist/community-data.js` — Community Supabase 데이터 접근
  - `dist/listing-data.js` — 호스트 매물 데이터 접근
  - `dist/language.js` — 한국어 번역 사전. 새 UI 문구는 여기에 번역을 추가한다.
- `supabase/migrations/` — DB 마이그레이션. **이미 적용된 파일은 절대 수정하지 않는다.**
  변경은 항상 새 타임스탬프 파일로 추가한다.
- `PRODUCTION-DB-BASELINE.ko.md` — 운영 DB 기준(객체 목록, 저장소와의 차이, 마이그레이션
  작성 규칙). 운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아니므로, DB 변경 전에
  먼저 확인하고 운영 적용 후 함께 갱신한다.
- `tests/` — `npm test` (node --test). 마이그레이션은 `tests/staging-migrations.test.mjs`가 검증한다.
- `RELEASE-PLAN.ko.md` — 출시 순서와 통과 기준. `VERIFICATION-BACKLOG.ko.md` — 미검증 항목 기록.
  검증 상태가 바뀌면 이 파일들을 갱신한다. 소스 확인은 실환경 검증을 대신하지 않는다.

## 실행/검증 명령

- 로컬 실행: `python3 serve.py` → http://127.0.0.1:4173 (Windows는 `./Start-StayInKo.ps1`)
- 테스트: `npm test`
- 문법 확인: `node --check dist/app.js` 등 수정한 JS 파일마다
- UI 변경은 모바일 폭(390px)에서 확인한다.

## 아키텍처 결정 (바꾸려면 먼저 합의)

1. **통합 게시판 구조 (2026-12-25 확정)**: 방·커뮤니티를 하나로 합쳤다. 상단 메뉴는
   전체·추억·방 내놓아요·방 구해요·도움·자유(All·Memories·Rooms available·
   Looking for a room·Help·Free talk), 하단은 홈·검색·글쓰기(+)·메시지·MY다.
   홈 문구는 "Live in Korea. Share your memories." 도움은 옛 질문
   (request/question/offer), 자유는 옛 생활정보(general/travel/food/language/beauty)
   글을 그대로 매핑한다. `/help/`, `/housing/`, `/write/`, `/search/`와 옛 cat 주소
   (housing/question/life 등)는 새 탭으로 모아 보낸다.
2. **글 종류**: `community_posts.post_details.kind` =
   room / looking / request / question / general. 종류별 필드는 DB 제약으로 검증된다.
   추억은 DB 변경 없이 general 종류 + `topic='Korea memory'` 표식으로 저장하고
   장소는 `region`, 태그는 `area`에 둔다(`community-layout.js` MEMORY_TOPIC).
   새 DB 종류를 추가하면 마이그레이션 제약, `community-layout.js`, 작성 폼, 번역을 함께 바꾼다.
3. **주거 두 벌 유지**: Community 방 글(가벼운 회원 글)과 `housing_listings`
   (검수·예약 가능한 호스트 매물, 배지 "Verified stay")는 역할이 달라 합치지 않는다.
4. **도움 두 벌 유지**: 공개 요청 글("Ask the community")과 비공개 운영자 접수
   ("Book local help", `stayinko_private.help_requests`, `/concierge`)는 합치지 않는다.
   연락처 등 개인정보는 공개 글에 넣지 않는다.
5. **개인정보**: 비공개 데이터는 `stayinko_private` 스키마 + security definer RPC로만 접근한다.
   공개 테이블은 RLS와 컬럼 단위 grant를 유지한다.

## 작업 규칙

- 한 작업 = 한 브랜치 = 한 PR. main에 직접 커밋하지 않는다.
- 관련 없는 파일은 건드리지 않는다. 특히 `dist/app.js`는 크므로 수정 범위를 최소화한다.
- DB 변경이 있으면: 마이그레이션 파일 추가 → `npm test` → 적용 순서(DB 먼저, 프론트 나중)를 PR에 명시.
- 새 UI 문구는 영어 원문 + `dist/language.js` 한국어 번역을 쌍으로 추가한다.
- 완료 보고에는 실행한 검증(명령과 결과)과 못 한 검증을 구분해서 적는다.
  못 한 검증은 `VERIFICATION-BACKLOG.ko.md`에 남긴다.
- 배포 사이트가 레포보다 뒤처지지 않게, 병합 후 배포 여부를 PR/백로그에 기록한다.
