# StayInKo

원본 StayInKo의 홈, 탐색, 계정 화면을 바탕으로 새로 작성한 HTML, CSS, JavaScript 프로젝트입니다. 원본의 이미지 리소스를 재사용했습니다.

`python3 serve.py`를 실행하면 http://127.0.0.1:4173 에서 볼 수 있습니다. 화면과 동작의 소스는 `dist/index.html`, `dist/style.css`, `dist/app.js`에 있습니다. 별도 빌드 과정이 필요 없습니다.

Supabase는 이메일 인증, 공유 게시글과 매물, 메시지, 주거 예약 요청, 알림 및 관리자 신고 처리를 지원합니다. 실결제·환불·정산은 출시 검증 범위에 남아 있습니다.

제목의 Fraunces와 본문의 Manrope는 SIL Open Font License 1.1로 배포됩니다. 상업용 웹사이트에서 사용할 수 있으며, 폰트와 라이선스 원문은 `dist/assets/fonts/`에 포함되어 있습니다. 홈 갤러리에는 원본 프로젝트의 실내 사진을 사용했습니다.

## Supabase 이메일 인증

로컬 서버는 기본적으로 Supabase 요청을 비활성화합니다. 개발 프로젝트를 연결하려면 별도 JSON 파일에 `url`, `publishableKey`, `helpIntake`를 설정하고 `python3 serve.py --auth-config /path/to/dev-auth.json`을 실행합니다. 로컬 서버는 운영 프로젝트 설정을 거부합니다. 배포용 정적 설정은 `dist/auth-config.json`에 있습니다.

Supabase Auth에서 이메일 확인을 활성화하고, 해당 환경의 `/login/?confirmed=1`과 `/login/?recovery=1` URL (이전 가입 메일을 위해 `/mypage/`도 유지)을 리디렉션 허용 목록에 추가합니다. 운영 프로젝트의 Site URL은 실제 공개 앱 주소를 사용합니다. 신규 외부 사용자 메일 수신과 재설정은 해당 환경에서 설치된 메일 발송 경로로 검증합니다.

### 인증 서버 통합 테스트

`npm test`는 격리된 PostgreSQL 마이그레이션과 인증 오류 응답 테스트를 실행합니다.
실제 메일 인증은 로컬 Supabase의 이메일 확인을 켜고 Mailpit이 실행된 상태에서
`STAYINKO_TEST_PUBLISHABLE_KEY`를 로컬 공개 키로 설정한 다음 `npm run test:auth:local`로 검증합니다.
이 테스트는 로컬 Supabase와 Mailpit 주소만 허용하며 운영 프로젝트에 테스트 회원을 만들 수 없습니다.

Google과 Apple 로그인은 연결된 Supabase Auth 프로젝트에서 제공자를 활성화해야 표시됩니다. 앱의 허용된 리디렉션 URL에 `/login/?social=1`을 추가하고, 제공자 콘솔에 해당 Supabase 프로젝트의 `/auth/v1/callback`을 등록합니다. 앱에서 소셜 로그인을 시작하기 전에 약관·개인정보 동의를 확인합니다.

## Windows 로컬 개발

Docker Desktop, Supabase CLI, Python 3을 설치한 뒤 이 폴더에서 PowerShell로 `./Start-StayInKo.ps1`을 실행합니다. 로컬 DB에 아직 적용되지 않은 마이그레이션을 반영한 뒤 웹을 열고, 인증 메일은 로컬 메일함으로 보냅니다. 앱은 `http://127.0.0.1:4173`, 메일함은 `http://127.0.0.1:54324`에서 열립니다.

Node.js가 설치되어 있으면 `./Start-StayInKo.ps1 -TestAuth`로 가입·인증·중복 가입·재설정·세션 갱신·게시글 작성·수정·삭제·사진 및 동영상 접근 권한·로그아웃 로컬 통합 테스트를 실행할 수 있습니다. 최초 앱 시작 시 마이그레이션으로 새 로컬 DB를 구성합니다. 기존 Supabase 프로젝트의 계정, 게시물과 업로드 파일을 가져오는 절차는 별도입니다.

### Windows 로컬 DB·첨부파일 백업 및 복구

Python 3.11 이상과 Linux 컨테이너 모드의 Docker Desktop이 필요합니다. 같은 Supabase CLI 버전으로 복구하세요. 계정·게시글·첨부파일이 ZIP에 포함되므로 로컬 비공개 폴더에 보관하세요.

1. 웹을 종료하고 이 폴더에서 `supabase stop`을 실행합니다.
2. 예를 들어 `python scripts/local_backup.py backup ../stayinko-local-backup.zip`을 실행합니다. 완료 후 `./Start-StayInKo.ps1`로 원래 앱을 다시 시작할 수 있습니다.
3. 앱 폴더를 별도로 복사하고 복사본의 `supabase/config.toml`에서 `project_id`를 새 이름으로 바꿉니다. 원래 프로젝트를 종료해 두면 복원본에서 같은 로컬 포트를 사용할 수 있습니다.
4. 복사한 폴더에서 `python scripts/local_backup.py restore ../stayinko-local-backup.zip`을 실행한 뒤 `./Start-StayInKo.ps1`로 복원본을 엽니다. 기존 데이터 볼륨이 있는 프로젝트로의 복원은 거부됩니다.
5. 기존 계정으로 로그인해 게시글과 첨부파일을 확인합니다. 브라우저에만 저장된 데이터와 로컬 메일함은 백업 범위에서 제외됩니다.
