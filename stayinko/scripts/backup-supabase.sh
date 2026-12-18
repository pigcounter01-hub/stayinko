#!/bin/sh
# StayInKo 운영 DB 백업 (무료 범위, Supabase CLI db dump 3파일)
# 사용법: SUPABASE_DB_URL='postgresql://...' ./scripts/backup-supabase.sh [출력폴더]
# 접속 문자열은 환경변수로만 받고 출력·저장하지 않는다.
set -eu

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  echo "SUPABASE_DB_URL 환경변수가 필요합니다 (대시보드 Connect에서 확인, 비공개)." >&2
  exit 1
fi
command -v supabase >/dev/null 2>&1 || { echo "supabase CLI가 필요합니다." >&2; exit 1; }

stamp=$(date +%Y%m%d-%H%M%S)
out=${1:-"backups/$stamp"}
mkdir -p "$out"

# CLI 버전에 따라 --db-url / --remote 중 하나를 쓴다.
if supabase db dump --help 2>/dev/null | grep -q -- '--db-url'; then
  url_flag='--db-url'
else
  url_flag='--remote'
fi

supabase db dump "$url_flag" "$SUPABASE_DB_URL" -f "$out/roles.sql" --role-only
supabase db dump "$url_flag" "$SUPABASE_DB_URL" -f "$out/schema.sql"
supabase db dump "$url_flag" "$SUPABASE_DB_URL" -f "$out/data.sql" \
  --use-copy --data-only \
  -x "storage.buckets_vectors" -x "storage.vector_indexes"

{
  echo "created_at=$stamp"
  echo "note=Storage 파일과 Auth 설정은 이 백업에 포함되지 않음 (BACKUP-RESTORE.ko.md 참조)"
  for f in roles.sql schema.sql data.sql; do
    size=$(wc -c < "$out/$f" | tr -d ' ')
    if command -v sha256sum >/dev/null 2>&1; then
      hash=$(sha256sum "$out/$f" | awk '{print $1}')
    else
      hash=$(shasum -a 256 "$out/$f" | awk '{print $1}')
    fi
    echo "$f size=$size sha256=$hash"
  done
} > "$out/MANIFEST.txt"

echo "백업 완료: $out (roles.sql, schema.sql, data.sql, MANIFEST.txt)"
echo "Storage 파일 복사와 보관 장소 이동은 BACKUP-RESTORE.ko.md를 따르세요."
