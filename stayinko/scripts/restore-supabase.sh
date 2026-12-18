#!/bin/sh
# StayInKo DB 복원 (새/빈 프로젝트 대상 전용, 운영 덮어쓰기 방지)
# 사용법: SUPABASE_DB_URL='postgresql://...(복원 대상)...' RESTORE_CONFIRM=yes \
#         ./scripts/restore-supabase.sh backups/<날짜시각>
set -eu

dir=${1:-}
if [ -z "$dir" ] || [ ! -f "$dir/roles.sql" ] || [ ! -f "$dir/schema.sql" ] || [ ! -f "$dir/data.sql" ]; then
  echo "사용법: restore-supabase.sh <roles.sql·schema.sql·data.sql이 있는 폴더>" >&2
  exit 1
fi
if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "SUPABASE_DB_URL 환경변수가 필요합니다 (복원 대상 프로젝트, 비공개)." >&2
  exit 1
fi
if [ "${RESTORE_CONFIRM:-}" != "yes" ]; then
  echo "복원은 대상 DB를 바꿉니다. 확인 후 RESTORE_CONFIRM=yes 를 붙여 다시 실행하세요." >&2
  exit 1
fi
case "$SUPABASE_DB_URL" in
  *wafbrhxhvsbcqiskybsk*)
    echo "접속 문자열이 운영 프로젝트(wafbrhxhvsbcqiskybsk)를 가리킵니다. 운영 덮어쓰기를 막기 위해 중단합니다." >&2
    echo "먼저 새/빈 프로젝트에 복원해 검증하세요 (BACKUP-RESTORE.ko.md)." >&2
    exit 1
    ;;
esac
command -v psql >/dev/null 2>&1 || { echo "psql이 필요합니다." >&2; exit 1; }

psql \
  --single-transaction \
  --variable ON_ERROR_STOP=1 \
  --file "$dir/roles.sql" \
  --file "$dir/schema.sql" \
  --command 'SET session_replication_role = replica' \
  --file "$dir/data.sql" \
  --dbname "$SUPABASE_DB_URL"

echo "DB 복원 완료. Storage 버킷·파일, Auth 설정, 검증 체크리스트는 BACKUP-RESTORE.ko.md를 따르세요."
