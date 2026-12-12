# plop 웹과 Mac 배포

같은 React 앱을 Cloudflare Pages와 Electron에서 실행합니다. 인증과 데이터 저장은 Supabase가 맡고, 웹 AI 응답은 Pages Functions에서 Workers AI를 호출합니다. 별도 상시 서버를 운영하지 않습니다.

## 연결 상태

[plop 웹](https://plop-8be.pages.dev/)을 Cloudflare Pages에 배포했습니다. GitHub의 `vlmbuyd/plop` 저장소에만 접근을 허용했고, main에 푸시하면 자동 배포됩니다. 공개 환경에서 비서 꾸미기, 첫 할 일 저장과 체험 공간 진입을 확인했습니다.

서울 리전의 Supabase Free 프로젝트 `kdyffntyyochlgbmihtg`를 만들고 운영 SQL을 적용했습니다. 계정별 RLS, 직접 쓰기 차단, 변경 번호 충돌과 AI 요청 제한을 실제 DB에서 검증했습니다. 임시 계정과 기록은 같은 트랜잭션에서 모두 롤백했습니다. 공개 REST 경로에서도 비로그인 조회와 쓰기가 401로 차단됩니다.

Google과 카카오는 인증키가 없어 비활성 상태입니다. 앱이 Auth 설정을 조회해 사용할 수 있는 로그인만 활성화하며, 조회에 실패하면 다시 확인할 수 있습니다. 실제 계정 로그인과 Mac, 웹의 왕복 동기화는 아직 검증하지 않았습니다.

Site URL은 `https://plop-8be.pages.dev`이며, 허용 콜백은 웹의 `/`와 `http://127.0.0.1:*/auth/callback/**`입니다. 공개 URL과 publishable key는 Wrangler와 GitHub Actions 변수에 설정했습니다.

## Supabase

1. Free 조직에 프로젝트를 만들고 `supabase/migrations/202612120001_workspace.sql`을 SQL Editor에서 실행합니다. 데이터베이스 비밀번호는 비밀번호 관리자에 저장하고 코드나 채팅에 넣지 않습니다.
2. Authentication의 Providers에서 Google과 Kakao를 켭니다. 각 공급자의 콜백은 Supabase가 표시하는 `https://<project>.supabase.co/auth/v1/callback`입니다. 공급자의 비밀 키는 Supabase 대시보드에 입력합니다.
3. Site URL은 실제 웹 배포 주소로 정합니다. Redirect URLs에는 해당 주소의 `/`와 Mac용 `http://127.0.0.1:*/auth/callback/**`를 등록합니다. Mac 콜백은 임의 포트와 일회용 경로를 사용합니다. 운영 웹 주소는 정확한 경로를 등록하며, 광범위한 도메인 와일드카드를 쓰지 않습니다.
4. 프로젝트 URL과 publishable key를 다음 Cloudflare 설정과 GitHub 변수에 넣습니다. 브라우저에 공개되는 키이므로 RLS가 데이터 접근을 제한합니다. `service_role`이나 데이터베이스 비밀번호를 넣으면 안 됩니다.

공급자 설정은 [Google 로그인 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Kakao 로그인 안내](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao), [리디렉션 허용 목록](https://supabase.com/docs/guides/auth/redirect-urls)을 따릅니다.

## Cloudflare Pages

1. Workers & Pages에서 Git 저장소 `vlmbuyd/plop`을 연결합니다. 운영 브랜치는 `main`, 빌드 명령은 `npm run build:web`, 출력 폴더는 `dist`입니다. 저장소의 `.node-version`으로 Node 24를 지정합니다.
2. `wrangler.toml`의 `[vars]`에 공개 설정인 `SUPABASE_URL`과 `SUPABASE_PUBLISHABLE_KEY`를 넣습니다. 이 프로젝트는 Wrangler 설정을 사용하므로 일반 환경 변수는 대시보드에서 편집할 수 없습니다. 두 값은 `/api/config`에서 클라이언트에 전달됩니다.
3. `wrangler.toml`의 Workers AI 바인딩 이름은 `AI`입니다. Free 요금제를 유지합니다. 바인딩이 없으면 로그인과 일정 관리만 활성화되고 AI는 준비 중으로 표시됩니다.
4. 운영 주소를 Supabase와 소셜 로그인 앱 설정에 반영하고 재배포합니다. `/api/config`, `/api/agent`, `/privacy.html`이 SPA 대체 페이지로 바뀌지 않는지 확인합니다.

Pages Functions의 [AI 바인딩 안내](https://developers.cloudflare.com/pages/functions/bindings/)를 참고합니다. AI 요청에는 로그인과 하루 40회 제한이 적용되며, 한 대화 안의 기록 조회도 요청 횟수에 포함됩니다. 무료 계정 전체의 AI 제공량을 초과하면 일정 입력과 기본 정리는 계속 사용할 수 있습니다.

## Mac 배포

GitHub Actions Variables에 `PLOP_SUPABASE_URL`, `PLOP_SUPABASE_PUBLISHABLE_KEY`를 넣습니다. 둘 다 공개 클라이언트 설정입니다. Apple 서명 키와 OAuth 공급자의 비밀 키는 여기에 넣지 않습니다.

`npm run pack:mac`은 plop 앱과 구버전 업데이트용 Daru ZIP을 함께 만듭니다. 앱 식별자와 기존 데이터 경로는 바꾸지 않습니다. 배포 후 직전 버전의 업데이트 코드가 호환 ZIP을 내려받고 검증하는지 확인합니다. 사용자 앱을 자동으로 재시작하지 않습니다.

## 데이터와 동기화

- 웹은 계정별 localStorage를 사용하며 체험 기록은 별도 공간에 저장합니다. Mac 기록은 기존 로컬 파일에 저장합니다.
- 로그인 토큰은 Supabase SDK가 관리합니다. Mac OAuth는 PKCE와 일회용 루프백 콜백을 사용합니다.
- 서버 테이블은 RLS로 본인 계정의 행만 조회할 수 있습니다. 쓰기는 계정 ID와 예상 revision을 검사하는 RPC로 제한합니다.
- 변경 후 약 1초 뒤 동기화하고, 화면이 보이는 동안 1분마다 변경 번호만 조회합니다. 전체 기록은 연결할 때와 변경 번호가 달라졌을 때만 받습니다. 오프라인 변경은 재연결 시 합칩니다.
- 같은 기록의 동시 수정은 두 버전을 남깁니다. 설정 충돌은 로컬 값을 선택하고 양쪽 스냅샷을 복구용으로 보관합니다.
- 대화 기록과 외부 서비스 인증 정보는 동기화하지 않습니다. 웹 AI 요청에는 질문에 필요한 일정과 기억이 포함될 수 있습니다.
- 웹 백그라운드 푸시와 Mac의 MCP, 받아쓰기, 캘린더 접근은 서로 다른 기능입니다. 웹을 닫은 상태의 푸시는 현재 제공하지 않습니다.

## 비용과 제한

Supabase Free는 현재 월간 활성 사용자 50,000명과 500MB 데이터베이스를 제공하며, 사용하지 않는 프로젝트는 1주 뒤 일시 정지될 수 있습니다. 무료 활성 프로젝트는 두 개까지입니다. [Supabase 요금 안내](https://supabase.com/pricing)

Workers AI의 무료 제공량은 계정 전체 하루 10,000 Neurons입니다. 사용량은 입력과 출력 길이에 따라 달라지므로 사용자별 대화 횟수로 환산하지 않습니다. Free 한도를 넘으면 요청이 실패하며, Paid 전환은 별도 결정이 필요합니다. [Workers AI 요금 안내](https://developers.cloudflare.com/workers-ai/platform/pricing/)

## 공개 전 확인

- 시크릿 창에서 랜딩, Google 로그인, Kakao 로그인, 온보딩과 첫 일정 저장을 확인합니다.
- 서로 다른 두 계정으로 데이터 접근이 차단되는지 확인합니다.
- 웹과 Mac에서 추가, 수정, 삭제를 왕복 확인하고 오프라인 편집 충돌을 재현합니다.
- 연결 전 백업, 로그아웃, 다른 계정 로그인, 세션 만료를 확인합니다.
- 모바일 폭과 키보드로 온보딩과 계정 창을 확인합니다.
- 공개 업데이트 주소와 구버전 호환 ZIP을 확인합니다.
