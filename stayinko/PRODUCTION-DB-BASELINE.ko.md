# 운영 DB 기준 (Production DB Baseline)

- 조사일: 2026-12-17 (읽기 전용 조사)
- 프로젝트: Supabase StayInKo 운영, ref `wafbrhxhvsbcqiskybsk`
- 조사 시점 행 수: `community_posts` 0건, `auth.users` 1명, 운영자(`stayinko_private.help_operators`) 1명
- 이 문서에는 비밀 키와 개인정보를 넣지 않는다. publishable key 등 공개 설정은 `dist/auth-config.json`을 본다.

운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아니다. 일부는 저장소를 거치지 않고
운영에 직접 적용됐고, 저장소에만 있는 마이그레이션도 많다. 새 DB 변경을 만들 때는
이 문서를 먼저 확인한다.

## 마이그레이션 대조 (2026-12-17)

저장소 `supabase/migrations/` 77건, 운영 이력(`supabase_migrations.schema_migrations`) 21건.
버전·이름이 정확히 일치하는 것은 17건이다.

### 운영에만 있는 이력 4건

| 버전 | 이름 | 비고 |
|---|---|---|
| 20261211144841 | add_help_request_status | 저장소에는 20261212010000 같은 이름으로 있다. 같은 내용인지 미확인 |
| 20261211155110 | listing_message_blocks | 저장소에는 20261211155000 같은 이름으로 있다. 같은 내용인지 미확인 |
| 20261213024252 | stayinko_community_posting_and_search | 저장소에 파일이 없다. 글쓰기·검색 관련 변경으로 추정 |
| 20261213040604 | stayinko_community_phase_one_2026121302 | 저장소에 파일이 없다. 버전 순서상 마지막이지만 실제로는 025000 적용 전에 이미 있었다. 이전 조사에서는 이름이 `stayinko_community_phase_one`으로 보였으나 현재 이력 이름은 위와 같다 |

### 저장소에만 있는 마이그레이션 60건

이력이 없다고 객체가 없는 것은 아니다. 운영 직접 적용분(위 4건)과 이후 조건부
마이그레이션(027000~031000)이 일부 객체를 만들었다. 아래는 판단이 필요한 항목이다.
이번 기준 기록에서는 어느 것도 운영에 적용하지 않았다.

- **첫 버전 범위인데 운영 객체가 없는 것 (적용 여부 판단 필요)**
  - 20261213015000 profile_nickname_availability — 닉네임 중복 확인.
    아래 033000 적용 대기 참조
  - 20261212021000 listing_review_documents, 20261212020000 gate_listing_publication,
    20261212060000 housing_review_feedback — 호스트 매물 검수 흐름.
    아래 033000 적용 대기 참조
  - 회원 차단·직접 메시지·알림 음소거는 20261213032000으로 운영에 적용됐다
    (2026-12-17, 이력 기록과 테이블 4개·함수 6개 검증 조회 완료)
- **운영에 이미 있는 객체와 겹쳐 보이는 것 (중복 적용 주의)**
  - 20261211130100 create_help_intake, 20261212010000 add_help_request_status,
    20261211155000 listing_message_blocks — 운영 이력의 동명·유사 항목과 대조 필요
  - 20261212024000 account_deletion_requests, 20261212025000 process_account_deletion —
    031000이 조건부로 같은 테이블·함수를 만들었다
  - 20261212026000~029000 member_profiles·profile_photos·member_follows·saved_posts —
    테이블은 운영에 있으나 이력은 없다
  - 20261213012000 community_photo_reviews, 20261213013000 community_photo_review_audit —
    사진 심사 테이블·함수는 운영에 있으나 이력은 없다
  - 20261213019000~022000 community_post_details 계열 — `post_details` 컬럼과 제약은
    운영에 있으나 이력은 없고, 운영 직접 적용분과 내용이 다를 수 있다
  - 20261212030000~033000, 20261213010000~018000 일부 — 피드·검색·신고 첨부·제출 제한 등
    객체 존재 여부를 항목별로 확인해야 한다
- **기획 v2 첫 버전 제외 범위 (적용하지 않는 것이 기본)**
  - 모임·챌린지·프리미엄·스폰서·브랜드 제휴·업적·추천:
    20261212023000, 034000~040000, 043000, 050000~058000, 20261213018000
  - 운영자 대시보드·활동 로그·회원 정지·서비스 오류:
    20261212046000, 048000, 061000~063000, 20261213011000
  - 그 밖의 부가 기능: 20261212041000 my_activity, 044000 member_reports,
    047000 community_submission_limits, 051000 friend_invites,
    054000 personal_activity_summary, 20261213014000 restrict_api_schema_creation,
    016000 edit_community_attachments, 017000 prioritize_upcoming_meetup_events

## 운영 객체 목록 (2026-12-17)

### 테이블 25개 (032000 적용 반영)

- public: community_posts, community_replies, help_reviews, housing_listings,
  listing_conversations, listing_messages, listing_reservations, member_alerts,
  member_alert_mutes, member_blocks, member_direct_messages, member_direct_threads,
  member_follows, member_profiles, saved_community_posts
- stayinko_private: account_deletion_audit, account_deletion_requests, community_likes,
  community_photo_reviews, content_reports, help_operators, help_requests,
  housing_inquiries, listing_message_blocks, room_post_review_documents

없는 것: operator_activity_log, listing_review_documents 등.
(listing_review_documents는 아래 033000 적용 대기)

### public 함수 51개 (032000 적용 반영)

account_deletion_request, advance_help_request, change_listing_reservation,
community_member_feed, community_reactions, confirm_my_room_post_evidence_deletion,
decide_content_report, help_request_status, help_review_candidates, is_help_operator,
listing_message_permissions, member_trust, my_community_photo_reviews,
my_member_connections, my_room_post_review_statuses, operator_account_deletion_evidence,
operator_account_deletion_requests, operator_community_photo_queue,
operator_complete_account_deletion, operator_confirm_account_deletion_evidence,
operator_content_reports, operator_decide_community_photo, operator_decide_room_post_review,
operator_help_requests, operator_housing_inquiries, operator_report_by_id,
operator_room_post_reviews, reconfirm_room_post, refresh_my_room_reconfirmation_alerts,
request_listing_reservation, request_my_room_post_evidence_deletion,
room_reconfirmation_interval, search_community_feed(text), search_community_feed(text, text),
set_account_deletion_request, set_community_bookmark, set_community_like,
set_listing_message_block, set_member_follow, start_listing_conversation,
submit_content_report, submit_help_request, submit_help_review, submit_housing_inquiry,
submit_room_post_review, community_member_visible, my_member_direct_threads,
send_member_direct_message, set_member_alert_mute, set_member_block,
start_member_direct_thread

### stayinko_private 함수 16개

can_read_community_photo, can_read_housing_document, can_review_community_photo,
can_review_report_attachment, community_media_is_attached, enforce_room_post_review,
is_community_photo, is_report_attachment, is_unused_community_upload_path,
keep_moderated_listing_hidden, notify_listing_reservation, notify_new_listing_message,
queue_community_photos, track_community_post_edit, validate_community_public_post,
validate_community_repost

### storage 버킷 4개 (전부 비공개)

community-media, housing-documents, housing-photos, profile-photos

### community_posts

- 컬럼 20개: id, author_id, category(기본 'General'), subject(기본 ''), body,
  topic(기본 ''), region(기본 ''), area(기본 ''), recommendation(기본 ''),
  media(기본 '[]'), created_at, moderation_hidden(기본 false), quote_id,
  is_repost(기본 false), post_details(기본 '{}'), sponsored(기본 false), edited_at,
  review_status(기본 'approved'), reviewed_at, room_reconfirmed_at
- 체크 제약 13개: 종류별 post_details 검증(room/looking/request/question/general/
  offer/travel/food/language/beauty), 스폰서 카테고리, area·region·topic 80자,
  body 4000자, category 6종, 내용 필수, media(방 글 10장·기타 5장),
  post_details 객체 1500자, recommendation 2048자, review_status 3종, subject 100자

### RLS 정책 (public 29개, 032000 적용 반영)

community_posts 4(생성·삭제·읽기·수정 본인), community_replies 2, help_reviews 1(읽기),
housing_listings 4, listing_conversations 1, listing_messages 2, listing_reservations 1,
member_alerts 2, member_follows 1, member_profiles 4, saved_community_posts 3,
member_blocks 1, member_alert_mutes 1, member_direct_threads 1,
member_direct_messages 1

## 코드가 전제하지만 운영에 없는 객체 (위험)

`dist/` 코드가 호출하지만 2026-12-17 운영에 없는 것들이다. 해당 화면은 운영에서
오류가 나거나 비어 보일 수 있어, 배포 전 실제 계정 검증에서 먼저 확인한다.

- 테이블: listing_review_documents (호스트 매물 검수 문서)
- 첫 버전 RPC: profile_nickname_available, search_stayinko,
  approve_housing_listing, operator_housing_reviews, my_housing_review_statuses,
  request_housing_review_changes, submit_housing_review
- 제외 범위 RPC: my_activity_summary, my_stayinko_activity,
  my_discovery_suggestions, my_member_achievements, refresh_my_meetup_reminders,
  record_service_error

회원 차단·직접 메시지는 032000으로 해결됐다. 제외 범위 RPC는 만들지 않으며,
도달 가능한 화면에서의 호출은 프런트에서 막았다(검색 화면 추천 마운트 제거,
알림 화면 모임 알림 갱신 제거, 서비스 오류 기록 호출 제거).
my-activity.js·discovery-suggestions.js 모듈은 남아 있으나 마운트되지 않는다.

> 적용 대기(2026-12-17): 닉네임 확인·통합 검색·호스트 매물 검수와
> 프로필/매물/댓글 컬럼 보장을 넣는
> `20261213033000_first_version_missing_rpc.sql`이 PR로 준비됐다. 운영에 적용하면
> 위 목록에서 listing_review_documents 테이블과 첫 버전 RPC 7개를 지우고,
> 마이그레이션 이력(22→23건)·테이블(25→26개)·함수(51→58개) 수를 이 문서에
> 반영한다. 적용 전까지 이 문서의 기준은 바꾸지 않는다.

## 새 마이그레이션 작성 규칙

1. 운영에 전제 객체(테이블·함수·버킷·정책)가 없을 수 있다고 가정하고,
   조건부·멱등 SQL로 쓴다. `if not exists`, `to_regclass`/`to_regprocedure` 확인,
   기존 정책의 의미를 유지하는 방식이 027000~031000의 선례다.
2. 이미 적용된 마이그레이션 파일은 수정하지 않는다. 변경은 항상 새 타임스탬프 파일로
   추가한다. (예외는 한 번도 적용에 성공하지 못한 파일뿐이며, 그 경우에도 PR에 이유를 적는다.)
3. 적용 순서는 DB 먼저, 프런트 나중으로 PR 본문에 명시한다.
4. 운영 적용 후에는 `supabase_migrations.schema_migrations`에 이력을 기록하고,
   컬럼·함수·정책 존재를 검증 조회로 확인한다. 적용 사실과 검증 결과를
   `VERIFICATION-BACKLOG.ko.md`에 남긴다.
5. 저장소에만 있는 옛 마이그레이션을 운영에 적용할 때는 버전 순서가 운영 이력보다
   앞이라는 점을 감안해, 그대로 실행하지 말고 현재 운영 객체와 대조한 뒤
   조건부·멱등 형태로 다시 작성하는 것을 기본으로 한다.
6. 이 문서의 객체 목록은 조사 시점 기준이다. 운영에 마이그레이션을 적용하면
   이 문서도 함께 갱신한다.
