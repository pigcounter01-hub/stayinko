# 운영 DB 기준 (Production DB Baseline)

- 최초 조사일: 2026-12-17 (읽기 전용 조사)
- 갱신일: 2026-12-20 — 마이그레이션 20261213044000~20261213069000 운영
  적용·검증 기록 반영. 20261213041000은 적용하지 않았고 분할본
  044000~049000으로 대체됐다.
  (이전 갱신: 2026-12-19, 20261213042000·20261213043000).
  이 갱신은 각 마이그레이션 파일과 적용·검증 기록을 근거로 했고, 운영 DB를 다시
  전수 조회한 것은 아니다. 개별 검증 기록이 없는 객체는 아래에 미확인으로 표시한다.
- 프로젝트: Supabase StayInKo 운영, ref `wafbrhxhvsbcqiskybsk`
- 조사 시점 행 수: `community_posts` 0건, `auth.users` 1명, 운영자(`stayinko_private.help_operators`) 1명
- 이 문서에는 비밀 키와 개인정보를 넣지 않는다. publishable key 등 공개 설정은 `dist/auth-config.json`을 본다.

운영 DB는 저장소 마이그레이션을 전부 적용한 상태가 아니다. 일부는 저장소를 거치지 않고
운영에 직접 적용됐고, 저장소에만 있는 마이그레이션도 많다. 새 DB 변경을 만들 때는
이 문서를 먼저 확인한다.

## 마이그레이션 대조 (2026-12-17 조사, 2026-12-18 갱신)

2026-12-17 조사 시점: 저장소 `supabase/migrations/` 77건, 운영 이력
(`supabase_migrations.schema_migrations`) 21건, 버전·이름이 정확히 일치하는 것은 17건이었다.
이후 032000~040000 9건, 042000·043000 2건, 044000~069000 26건이 저장소에
추가되고 운영에 적용·이력 기록됐다는 기록이 있어, 2026-12-20 기준 운영 이력은
58건으로 계산된다. 041000(내 데이터 내려받기, 499줄)은 운영에 적용하지 않았고
같은 기능을 짧게 나눈 044000~049000 6건이 그 대신 적용됐다. 저장소
마이그레이션 파일은 115건이다. 운영 이력 총수는 파일·기록 기준 계산이며
운영 이력 전수 재조회는 미확인이다.

### 2026-12-17~20 적용 마이그레이션 032000~069000

| 버전 | 이름 | 운영 적용·검증 기록 | 파일 기준 새 객체 (개별 검증 없는 것은 미확인) |
|---|---|---|---|
| 20261213032000 | member_messages_blocks | 2026-12-17 적용·이력 기록, 테이블 4개·함수 6개 검증 조회 완료 | 테이블 member_blocks·member_alert_mutes·member_direct_threads·member_direct_messages, 함수 community_member_visible·set_member_block·set_member_follow·set_member_alert_mute·start_member_direct_thread·my_member_direct_threads·send_member_direct_message 등, 인덱스 member_blocks_reverse·member_direct_threads_a/b·member_direct_messages_history(미확인), member_alerts.activity_key 컬럼(미확인) |
| 20261213033000 | first_version_missing_rpc | 2026-12-17 적용·이력 기록, 함수 7개 확인 | 테이블 stayinko_private.listing_review_documents, 함수 profile_nickname_available·search_stayinko·submit_housing_review·operator_housing_reviews·approve_housing_listing·request_housing_review_changes·my_housing_review_statuses, 비공개 함수 require_top_level_reply_parent·enforce_listing_review(미확인), 트리거 community_replies_check_parent·enforce_listing_review(미확인), 인덱스 member_profiles_nickname_ci·community_replies_thread_order(미확인), 컬럼 community_replies.parent_id·housing_listings.photo_paths/moderation_hidden/reviewed_at/reviewed_by·listing_review_documents.review_note(미확인) |
| 20261213034000 | operator_queue_summary | 2026-12-17 적용·이력 기록·함수 확인 | 함수 operator_queue_summary |
| 20261213035000 | unread_counts | 2026-12-17 적용·이력 기록, mark_conversation_read·my_unread_counts 함수 확인 | 함수 my_unread_counts·mark_conversation_read, 컬럼 member_direct_threads.last_read_a/last_read_b·listing_conversations.guest_last_read_at/host_last_read_at(미확인), 인덱스 member_alerts_unread_recipient(미확인) |
| 20261213036000 | room_post_filters | 2026-12-18 적용·확인 기록 (PR #40) | 함수 search_room_posts(text,text,bigint,bigint,date,text,boolean), 인덱스 community_posts_room_filter_idx(미확인). 전제 컬럼이 없으면 함수를 만들지 않는 조건부 파일이라, 함수 존재의 개별 검증 조회 기록은 미확인 |
| 20261213037000 | help_post_filters | 2026-12-18 적용·이력 기록·search_help_posts 확인 (PR #42) | 함수 search_help_posts(text,text,text,text,text,text), 인덱스 community_posts_help_filter_idx(미확인) |
| 20261213038000 | community_post_filters | 2026-12-18 적용·이력 기록·search_community_posts 확인 (PR #44) | 함수 search_community_posts(text,text,text,boolean,text), 인덱스 community_posts_community_filter_idx(미확인) |
| 20261213039000 | security_contact_guard | 2026-12-19 운영 적용·검증 완료 (PR #53 병합분). 트리거 7개(guard_blocked_public_content 6개 + validate_community_public_post 1개), housing-documents 버킷 public=false, 차단 판정 contact/prepayment/null 반환 확인 | 비공개 함수 has_blocked_public_content(text)·guard_blocked_public_content() 신규, validate_community_public_post()·can_read_housing_document(text) 재정의, 트리거 guard_blocked_public_content(community_replies·member_direct_messages·listing_messages·help_reviews·member_profiles·housing_listings), validate_community_public_post(community_posts), storage 정책 3종 "Hosts upload private housing evidence"(insert)·"Owners and operators read housing evidence"(select)·"Owners and operators delete housing evidence"(delete)(이름 단위 검증 기록은 미확인), 버킷 housing-documents 설정 public=false(확인)·file_size_limit 8388608·allowed_mime_types PDF/JPEG/PNG(미확인) |
| 20261213040000 | spam_submission_guard | 2026-12-19 운영 적용·검증 완료 (PR #56 병합분). guard_submission_rate 트리거 5개, stayinko_private.submission_guard_events 테이블 확인 | 테이블 stayinko_private.submission_guard_events, 비공개 함수 guard_submission_rate() 신규, 트리거 guard_submission_rate(community_posts·community_replies·member_direct_messages·listing_messages·stayinko_private.content_reports), 인덱스 submission_guard_events_member_action_time·submission_guard_events_member_hash_time(미확인), 제약 submission_guard_events_action_check(미확인), 옛 제출 제한 트리거 community_post_submission_limit·community_reply_submission_limit·community_report_submission_limit 제거(파일 기준, 운영에 있었는지는 미확인) |
| 20261213041000 | my_data_export | **운영 미적용·적용 금지** (PR #61 병합분, 499줄). 분할본 044000~049000으로 대체됐다 | 이 파일 자체는 운영에 적용되지 않았다 |
| 20261213042000 | activity_alerts_and_mutes | 2026-12-19 운영 적용·이력 기록·검증 완료 (PR #62 병합분). 트리거 4개 확인 | 비공개 함수 skip_muted_alert·push_activity_alert·notify_community_activity·notify_member_follow, 트리거 skip_muted_alert(member_alerts)·community_like_activity_alert·community_reply_activity_alert·member_follow_activity_alert, member_alerts.activity_key 컬럼·유니크 인덱스 member_alerts_unique_activity(미확인), member_alert_mutes 종류 제약에 message 추가(미확인) |
| 20261213043000 | help_review_alerts | 2026-12-19 운영 적용·이력 기록·검증 완료 (PR #63 병합분). help_review_activity_alert 트리거 1개 확인 | 비공개 함수 notify_help_review, 트리거 help_review_activity_alert(help_reviews), member_alert_mutes 종류 제약에 help_review 추가(미확인) |
| 20261213044000~049000 | my_data_export 분할 6건 (my_data_export_helpers·account_posts·messages·listings_saved·reviews_alerts·final) | 2026-12-19 순서대로 운영 적용·이력 기록·검증 완료 (PR #64 병합분). export_my_data() 존재, 회원(authenticated) 실행 가능·anon 실행 불가 확인 | 비공개 도우미 export_member_nickname·export_room_evidence_review·export_listing_evidence_review, 섹션 함수 export_my_account_posts·export_my_messages·export_my_listings_saved·export_my_reviews_alerts·export_my_connections(개별 이름 검증은 미확인), 최종 public.export_my_data() |
| 20261213050000 | post_edit_conflict_guard | 2026-12-19 운영 적용·이력 기록·검증 완료 (PR #66). touch_community_post_edited_at 트리거 1개 확인 | community_posts.edited_at 컬럼 보장, 비공개 함수 touch_community_post_edited_at, 트리거 touch_community_post_edited_at(community_posts) |
| 20261213051000~054000 | report_auto_hide·report_auto_hide_queue·report_auto_hide_decision·site_notice_banner | 2026-12-19 순서대로 운영 적용·이력 기록·검증 완료 (PR #67). 이력 4건과 get_site_notice() 0행(공지 꺼짐) 확인 | 테이블 stayinko_private.auto_moderation_holds·stayinko_private.site_notice, 비공개 함수 auto_hide_reported_content, 트리거 content_reports_auto_hide, 함수 operator_content_reports·operator_report_by_id·decide_content_report 재정의, get_site_notice·operator_site_notice·set_site_notice 신규(개별 이름 검증은 이력·get_site_notice 외 미확인) |
| 20261213055000 | operator_stats | 2026-12-19 운영 적용·이력 기록·검증 완료 (PR #68). anon 실행 불가·authenticated 실행 가능 확인 | 함수 operator_stats() |
| 20261213056000~064000 | bug_hunt_alerts_policies·post_guard·report_intake·unread_counts·report_restore·help_reviews·search·block_unify·deletion_storage | 2026-12-19 순서대로 운영 적용·이력 기록·검증 완료 (PR #69). 이력 9건, 정책 4개(replies_hidden_guard·replies_parent_public_guard·replies_parent_insert_guard·posts_author_own), guard_community_post_integrity 트리거 1개 확인 | 비공개 함수 guard_community_post_integrity·message_blocked, 트리거 guard_community_post_integrity(community_posts), 제한 정책 3개+posts_author_own, 함수 submit_content_report·my_unread_counts·decide_content_report·submit_help_review·help_review_candidates·search_stayinko·listing_message_permissions·start_listing_conversation·start_member_direct_thread·my_member_direct_threads·send_member_direct_message 재정의, is_deletion_requested_member 신규, storage 정책 operator_delete_deletion_member_files·operator_list_deletion_member_files(개별 이름 검증은 정책 4개·트리거 1개 외 미확인), member_alerts 종류 제약에 help_review 등 추가(미확인) |
| 20261213065000~069000 | room_posts_pagination·help_posts_pagination·community_posts_pagination·feed_pagination·direct_threads_pagination | 2026-12-19~20 순서대로 운영 적용·이력 기록·검증 완료 (PR #70). 이력 5건 확인 | search_room_posts·search_help_posts·search_community_posts·search_community_feed·community_member_feed·my_member_direct_threads에 p_limit/p_offset 인자 추가 재정의(인자 단위 검증 조회 기록은 미확인), 인덱스 community_posts_room_filter_idx·help_filter_idx·community_filter_idx 보장(미확인). 옛 인자 서명의 함수 잔존 여부는 미확인 |

- PR #43(계정 기본 기능 점검·보완, 2026-12-18 병합)은 마이그레이션이 없다.
- PR #44(커뮤니티 글 검색 필터, 2026-12-18 병합)의 마이그레이션
  20261213038000_community_post_filters는 2026-12-18 운영에 적용·이력 기록됐고
  search_community_posts 함수 존재를 검증 조회로 확인했다.
- PR #53(보안 점검, 병합)의 마이그레이션 20261213039000_security_contact_guard는
  운영 적용·검증이 완료됐다. 검증된 것은 트리거 7개, housing-documents 버킷
  public=false, has_blocked_public_content의 contact/prepayment/null 판정이다.
  storage 정책 3종의 이름 단위 존재와 버킷 용량·허용 형식 값은 미확인이다.
  PR #43의 동의 시각은 계정 메타데이터에 기록하므로 DB 객체 변경이 없다.
- PR #56(스팸·도배 방지, 병합)의 마이그레이션 20261213040000_spam_submission_guard는
  운영 적용·검증이 완료됐다. 검증된 것은 guard_submission_rate 트리거 5개와
  submission_guard_events 테이블이다. 인덱스 2개·action 체크 제약의 이름 단위 존재,
  옛 제출 제한 트리거가 운영에 있었는지는 미확인이다. 기준 수치(글 10분 10개 등)는
  베타 가정이라 실제 사용량을 보고 조정한다.
- 위 표의 미확인 객체는 마이그레이션 파일에 조건부·멱등으로 들어 있으나,
  운영에서 이름 단위로 조회해 확인한 기록이 없다는 뜻이다. 적용 실패 기록은 없다.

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
    옛 파일은 적용하지 않았고 033000이 profile_nickname_available을 만들었다(2026-12-17 적용·확인)
  - 20261212021000 listing_review_documents, 20261212020000 gate_listing_publication,
    20261212060000 housing_review_feedback — 호스트 매물 검수 흐름.
    옛 파일은 적용하지 않았고 033000이 listing_review_documents와 검수 RPC 5종을 넣었다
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

### 테이블 29개 (069000까지 적용 반영, 파일·기록 기준 계산·전수 재조회 미확인)

- public: community_posts, community_replies, help_reviews, housing_listings,
  listing_conversations, listing_messages, listing_reservations, member_alerts,
  member_alert_mutes, member_blocks, member_direct_messages, member_direct_threads,
  member_follows, member_profiles, saved_community_posts
- stayinko_private: account_deletion_audit, account_deletion_requests, community_likes,
  community_photo_reviews, content_reports, help_operators, help_requests,
  housing_inquiries, listing_message_blocks, listing_review_documents(033000),
  room_post_review_documents, submission_guard_events(040000),
  auto_moderation_holds(051000), site_notice(054000)

없는 것: operator_activity_log 등.

### public 함수 (069000까지 적용 반영, 파일·기록 기준·전수 재조회 미확인이라 총수는 적지 않는다)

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
start_member_direct_thread,
profile_nickname_available, search_stayinko, submit_housing_review,
operator_housing_reviews, approve_housing_listing, request_housing_review_changes,
my_housing_review_statuses (이상 033000), operator_queue_summary (034000),
my_unread_counts, mark_conversation_read (035000),
search_room_posts (036000, 065000에서 p_limit/p_offset 추가), search_help_posts
(037000, 066000에서 인자 추가), search_community_posts (038000, 067000에서
인자 추가), export_my_data (049000), get_site_notice·operator_site_notice·
set_site_notice (054000), operator_stats (055000),
is_deletion_requested_member (064000). search_community_feed·
community_member_feed는 068000, my_member_direct_threads는 069000에서
p_limit/p_offset 인자가 추가됐다

### stayinko_private 함수 (069000까지 적용 반영, 파일·기록 기준·전수 재조회 미확인이라 총수는 적지 않는다)

can_read_community_photo, can_read_housing_document, can_review_community_photo,
can_review_report_attachment, community_media_is_attached, enforce_room_post_review,
is_community_photo, is_report_attachment, is_unused_community_upload_path,
keep_moderated_listing_hidden, notify_listing_reservation, notify_new_listing_message,
queue_community_photos, track_community_post_edit, validate_community_public_post,
validate_community_repost,
require_top_level_reply_parent, enforce_listing_review (이상 033000, 개별 검증 조회 미확인),
has_blocked_public_content, guard_blocked_public_content (이상 039000 신규),
guard_submission_rate (040000 신규),
skip_muted_alert·push_activity_alert·notify_community_activity·
notify_member_follow (042000 신규), notify_help_review (043000 신규).
validate_community_public_post와 can_read_housing_document는 039000에서 재정의됐다.
이후 추가: export 도우미·섹션 함수 8개(044000~048000, 개별 이름 검증 미확인),
touch_community_post_edited_at(050000), auto_hide_reported_content(051000),
guard_community_post_integrity(057000), message_blocked(063000).

### storage 버킷 4개 (전부 비공개)

community-media, housing-documents, housing-photos, profile-photos

housing-documents는 039000 적용 후 public=false를 검증 조회로 확인했다.
file_size_limit 8388608(8MB)·allowed_mime_types(application/pdf, image/jpeg,
image/png)는 마이그레이션 파일 기준이며 운영 값의 개별 확인은 미확인이다.
storage.objects 정책 3종(본인 폴더 업로드, 본인·운영자 열람, 본인·운영자 삭제)은
039000 파일 기준이며 이름 단위 검증 기록은 미확인이다.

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

### RLS 정책 (public 29개는 032000 적용 반영 시점 수치, 이후 추가분은 아래 참조·전수 재조회 미확인)

community_posts 4(생성·삭제·읽기·수정 본인), community_replies 2, help_reviews 1(읽기),
housing_listings 4, listing_conversations 1, listing_messages 2, listing_reservations 1,
member_alerts 2, member_follows 1, member_profiles 4, saved_community_posts 3,
member_blocks 1, member_alert_mutes 1, member_direct_threads 1,
member_direct_messages 1. 056000에서 제한 정책 replies_hidden_guard·
replies_parent_public_guard·replies_parent_insert_guard와 posts_author_own이
추가돼 검증 조회로 4개 존재를 확인했다. 064000 storage 정책 2개는 파일 기준이며
이름 단위 검증은 미확인이다

## 코드가 전제하지만 운영에 없는 객체 (위험)

2026-12-17 조사에서 첫 버전 범위인데 운영에 없던 객체는 033000으로 해소됐다:
listing_review_documents 테이블과 profile_nickname_available, search_stayinko,
approve_housing_listing, operator_housing_reviews, my_housing_review_statuses,
request_housing_review_changes, submit_housing_review 함수 7개가 운영에 적용·확인됐다.

남은 것은 제외 범위 RPC 6종뿐이며 의도적으로 만들지 않았다:
my_activity_summary, my_stayinko_activity, my_discovery_suggestions,
my_member_achievements, refresh_my_meetup_reminders, record_service_error.
도달 가능한 화면에서의 호출은 프런트에서 막았고(검색 화면 추천 마운트 제거,
알림 화면 모임 알림 갱신 제거, 서비스 오류 기록 호출 제거),
my-activity.js·discovery-suggestions.js 모듈은 남아 있으나 마운트되지 않는다.

미확인: 위 표에 미확인으로 표시한 객체(032000~069000의 인덱스·컬럼·함수·
storage 정책 일부와 옛 인자 서명 함수 잔존 여부, 운영 이력·테이블·함수 총수)는
운영에서 이름 단위로 전수 재조회한 기록이 없다. 확인된 것은 각 마이그레이션
적용 때의 이력 기록과 표에 적은 검증 조회뿐이다. 다음 운영 DB 작업 때
읽기 전용 조회로 한 번에 확인하고 이 표시를 지운다.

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
