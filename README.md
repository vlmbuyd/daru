<p align="center"><img src="build/icon.png" width="88" height="88" alt=""></p>
<h1 align="center">plop</h1>
<p align="center"><strong>할 일은 툭, 하루는 가볍게.</strong></p>
<p align="center">생각나는 일을 말하거나 적으면 AI 비서와 함께 정리하고 하루를 계획합니다.</p>

<p align="center">
  <a href="https://plop-8be.pages.dev/">웹에서 체험하기</a> &nbsp; | &nbsp;
  <a href="https://github.com/vlmbuyd/plop/releases/latest">Mac 앱 다운로드</a>
</p>

## 툭 던지고, 하나씩

상단의 고정 탭에서 목록과 시간표를 고르고, 이날 할 일과 주간 보드를 부드럽게 전환합니다. 할 일을 끌어 순서와 날짜를 바꾸고, 완료한 일은 접어둡니다. 날짜 없이 던져 둔 일과 지난 미완료는 옆에서 함께 관리합니다.

휴대폰에서는 패널을 필요할 때 열고, 태블릿과 데스크톱에서는 화면 너비에 맞춰 목록과 시간표를 펼칩니다.

![선택 표시가 미끄러지며 주간 보드와 시간표로 전환하는 화면](docs/images/plop-tabs.gif)

## 비서와 함께 정리하기

미뤄 둔 일부터 이번 주 계획까지, 시간표 옆에서 대화하며 정리합니다. 받아쓰기 중에도 타이핑하거나 문장을 고칠 수 있습니다.

![받아쓰기 도중 문장을 고치고 입력을 이어가는 동작 예시](docs/images/plop-dictation.gif)

[비서 꾸미기](docs/images/plop-persona.gif) | [하루 목록](docs/images/plop-list.gif) | [사용 안내](docs/guide.md) | [새 버전 소식](RELEASE-NOTES.md)

웹은 로그인 없이 체험할 수 있습니다. Google과 카카오 로그인, 기기 간 동기화는 연결 준비 중입니다. Mac 앱은 로컬에 기록을 저장합니다. [데이터 저장 구조](docs/architecture.md)를 확인할 수 있습니다.

<details>
<summary>개발과 기여</summary>

Node.js 24를 사용합니다. Mac 앱에는 Xcode 명령줄 도구가 필요합니다.

```sh
npm ci
npm test
npm run build
```

웹 빌드는 `npm run build:web`, Mac 실행은 `npm start`입니다. 개인 기록과 분리하려면 `DARU_TEST_DATA="$(mktemp -d)" npm start`를 사용합니다.

[공통 작업 규칙](AGENTS.md)과 [웹 배포 안내](docs/web-deployment.md)를 참고하세요. 커밋은 `fix: 받아쓰기 중복 입력 수정`처럼 작성하며, `git config core.hooksPath .githooks`로 형식 검사를 켭니다.

오류는 [이슈](https://github.com/vlmbuyd/plop/issues)에 재현 순서와 함께 남겨 주세요.

</details>
