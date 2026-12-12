# 요청 반영 점검표

2026-12-13에 소스, 테스트, 공개 배포와 서비스 설정을 대조했습니다. ‘구현’은 앱 코드와 테스트에서 확인한 상태이며, 외부 계정의 실제 연결까지 완료됐다는 뜻은 아닙니다. 기존 요청 가운데 운영 연결이 남은 항목을 먼저 적었습니다.

## 아직 끝나지 않은 일

| 요청 | 현재 상태 | 완료에 필요한 작업 |
| --- | --- | --- |
| Google, 카카오 로그인 | 로그인 화면, SDK와 콜백 구현. 공급자 운영 설정 미완료 | plop용 Supabase 프로젝트, 공급자 앱과 콜백 설정, 실제 로그인 확인 |
| 웹과 Mac 데이터 동기화, 마이그레이션 | 저장, 병합, 백업 코드 구현. 실제 DB 업로드 미실행 | DB 생성, SQL 적용, 두 계정 접근 차단 확인, 로컬 백업 후 첫 병합과 왕복 검증 |
| 공개 웹 AI | 인증, 요청 제한, AI 호출 코드 구현. 로그인 연결 전에는 사용 불가 | 로그인 연결 후 실제 계정으로 요청 검증 |
| ChatGPT 등 웹 AI와 원격 MCP 연결 | Mac 로컬 MCP와 설정 안내 구현. 인증된 원격 MCP 서버는 없음 | 계정 인증과 권한 동의를 갖춘 원격 MCP 설계, 구현, 검증 |
| 업데이트 후 마이크 권한을 항상 유지 | 이미 허용한 권한의 재요청 방지 구현 | Apple Developer ID 서명, 공증 전에는 macOS가 업데이트 후 다시 물을 수 있음 |

공개 웹의 `/api/config`는 확인 당시 Supabase 주소와 공개 키가 비어 있었습니다. Supabase 조직의 프로젝트 목록에도 plop 프로젝트가 없었습니다. **기존 Mac 기록은 DB에 업로드하지 않았습니다.**

운영 DB를 생성하는 담당자가 비밀번호를 직접 입력하고 제출해야 합니다. 계정 연결이 끝나기 전까지 완료로 표시하지 않습니다.

## 앱에서 확인한 요청

| 영역 | 반영 내용 | 확인 근거 |
| --- | --- | --- |
| 보기와 탐색 | 하루 목록, 주간 보드, 시간표를 같은 위치에서 전환. 날짜 클릭으로 하루 보기 강제 전환하지 않음 | `App.tsx`, `MotionTabs.tsx`, `task-list.test.ts`, `panel-drag.test.ts` |
| 할 일 구분 | 선택한 날짜의 미완료, 완료한 일, 날짜 미정, 지난 할 일을 분리. 완료 목록은 아코디언 | `TaskListView.tsx`, `TaskPanel.tsx` |
| 드래그 | 목록 순서 변경, 날짜 이동, 패널과 목록, 시간표 사이 양방향 이동, 되돌리기 | `useDrag.ts`, `listOrder.ts`, `list-drag.test.ts`, `panel-drag.test.ts` |
| 완료, 중요 표시 | 취소선 없이 분류 색 유지. 원형 완료 버튼과 체크 반응 통일. 중요도는 느낌표, 실제 기한은 마감 표시 | `cards.tsx`, `checkPop.ts`, `tabMotion.css` |
| 오늘과 반복 일정 | 오늘 본문 열의 은은한 빛, 날짜 머리글 배경 제거, 오늘 수면, 식사 대비 개선 | `Timeline.tsx`, `calendarTools.css`, `tabMotion.css` |
| 편집 조작 | 0.6초 호버 후 공간 열기, 중앙 편집창, 우클릭 수정, 완료, 삭제, 바깥 클릭으로 닫기 | `Timeline.tsx`, `ItemContextMenu.tsx`, `context-menu.test.ts` |
| 하루 계획과 비서 탭 | 대화 옆 실제 시간표, 직접 드래그 추가, 배치, 크기 조절. 별도 계획 모달과 중복 요청 버튼 제거 | `ChatSchedule.tsx`, `ChatPlanner.tsx`, `briefing-flow.test.ts` |
| 채팅 | 복사, 텍스트 선택, 설정 안의 모델 선택, 플로팅 창 배치 복구 | `AgentChat.tsx`, `clipboard.ts`, `chat.css` |
| 받아쓰기 | 말하는 중 직접 편집, 일시정지, 재개, 반복 인식 중복 억제 | `dictationDraft.ts`, `dictation-draft.test.ts`, `dictation-editor.test.ts` |
| 분류 | 다섯 기본 분류, 이름, 색, 아이콘 편집, 일괄 변경, AI 분류 관리 | `CategorySettings.tsx`, `category-agent.test.ts`, `category-settings.test.ts` |
| 챙길 날 | 생일 전용 상단 고정 버튼 제거. 생일 외 기념일도 관리 | `Birthdays.tsx`, `CalendarTools.tsx`, `birthdays-series.test.ts` |
| 회고 | 월간 3–4문장, 연간 6–8문장 지침, 문단 구분, 수치, 활동 나열과 고정 마무리 문구 배제 | `recapRules.ts`, `planning-recap.test.ts` |
| 과거 기록과 기억 | 과거 기간 조회, 편집, 간결한 태스크 제목 지침, 단발성 지시 분리, 종료된 활동 기억 정리 | `recall.ts`, `rules.ts`, `memoryPolicy.ts`, `memory-lifecycle.test.ts` |
| 브리핑, 알림 | 루틴에서 시각 조정, 시작 전, 시작 시각 알림, 테스트 알림 결과 안내 | `RoutinesView.tsx`, `SettingsView.tsx`, `reminder-settings.test.ts` |
| 업데이트 | 사이드바 버튼, 자동 확인 간격, 재시작 후 쿨다운, GitHub 제한 해제 시각 준수 | `NavigationRail.tsx`, `updates.test.ts`, `selfupdate.test.ts` |
| 저장 경로, 앱 이름 | plop 이름과 물결 효과, 기존 데이터 경로 복구, 새 폴더 기록 백업, 병합, 기존 설치명 변경 | `data-directory.test.ts`, `mcp-connection.test.ts`, `PlopRipple.tsx` |
| 비서 꾸미기, MCP | 앱 내부에서 이름, 색, 모양, 질감 편집, 로컬 MCP 설정, 상태 확인, Claude Desktop 연결 | `PlopWelcome.tsx`, `mcp-connection.test.ts`, `mcp.test.ts` |
| 반응형, 접근성 | 작은 화면의 패널, 대화 전환, 키보드 이동, 줄바꿈, 동작 줄이기 | `responsive.css`, `useTabMotion.ts`, `list-drag.test.ts` |
| 문서, 작업 규칙 | 슬로건, 할 일 보기, AI 비서, 저장 위치를 설명하는 README, 예시 GIF, 한국어 Conventional Commit 검사, 아키텍처 그림 | `README.md`, `AGENTS.md`, `.githooks`, `architecture.md` |

모델을 재학습시키는 방식은 아닙니다. 요청마다 지침, 관련 기록과 정리된 기억을 함께 전달하고, 나온 변경안을 앱이 검증합니다. 자세한 흐름은 [아키텍처 설명](architecture.md#비서는-어떻게-판단하나요)에 적었습니다.

## 모아와 기록 정리

모아의 JD 보관과 루틴 제거, plop 방향의 채용 마감 전달은 모아 저장소에서 구현했습니다. plop은 가까운 마감을 읽고, 완료하거나 직접 고친 기록을 덮어쓰지 않으며 3일 전과 당일에 알립니다. 이번 확인에서는 모아 최신 공개 릴리스가 [v1.7.0](https://github.com/vlmbuyd/moa-career/releases/tag/v1.7.0)인 것을 확인했습니다. 사용자의 관심 공고 전체를 다시 캡처하거나 개인 기록을 다시 수정하지는 않았습니다.

노션 주요 기록 341개 가져오기와 기존 제목의 느낌표 접두사 49개 정리는 이전 작업에서 완료 보고됐습니다. 이번 UI 점검에서는 중복 추가나 개인 데이터 재처리를 하지 않았습니다.

## 확인의 한계

자동 테스트와 예시 데이터 화면으로 앱 동작을 확인했습니다. 모든 화면 크기, 모든 외부 AI 클라이언트, 실제 음성 환경과 모든 채용 사이트의 저장 결과를 보장하는 검사는 아닙니다. 소셜 로그인, 운영 DB, 실제 기기 간 동기화는 위의 남은 작업으로 계속 관리합니다.
