# 국내·글로벌 AI 모델 / 비서 연동 매트릭스 (v2 · 2026 기준)

> **v2 핵심 정정**: “참여자로 외부에서 호출 가능 여부”와 “해당 비서가 MCP 도구를 소비함(클라이언트)”을 엄격히 분리했습니다. 미검증 항목은 `미검증`으로 명시합니다.

## 1. 글로벌 모델 / 비서

| 대상 | 참여자 호출 가능? | MCP 역할 | 권장 연동 방식 | 비고 |
|---|---|---|---|---|
| **OpenAI (GPT)** | **가능** (API) | ChatGPT는 MCP **소비자** | `openai-compat` API (기본) / `codex app-server` (선택·격리 필수) | 컨트롤러·참여자 겸용 |
| **Anthropic (Claude)** | **가능** (API) | Claude Desktop/Code는 MCP **소비자** | `anthropic` Messages API | 비평·리뷰 강점. 반대로 우리 `council.ask` MCP 서버를 Claude에서 호출 가능 |
| **Google Gemini** | **가능** (API) | 클라이언트/확장 중심 | `gemini` API | 장문 문맥·검색 그라운딩 |
| **Perplexity (Sonar)** | **가능** (API) | 없음 | `openai-compat` API | 실시간 웹 검색·출처 링크 |
| **Grok (xAI)** | **가능** (API) | 없음 | `openai-compat` API | 최신 이슈·다양한 관점 |
| **OpenRouter / Ollama / MLX** | **가능** (API) | 로컬 모델 런타임 | `openai-compat` API | 비용 0원 로컬 모델 및 다중 모델 통합 |
| **Manus** | 부분/미검증 | 에이전트 커넥터 | 공식 API 확인 후 추가 (`미검증`) | 1단계 MVP 제외 |
| **GPT Dots (OpenAI)** | 전용 메일 브리지 (실험) | 커스텀 MCP **소비자** (OAuth 2.1) | **역방향 `council.ask` MCP 연결** + 전용 메일함(Dotmail 등) 3단계 실험 | 상시 클라우드 에이전트 |
| **Claude Duet (Anthropic)** | 전용 메일 브리지 (실험) | 네이티브 MCP **소비자** + Mac 연결 | **역방향 `council.ask` MCP 연결** + 전용 업무 메일함 3단계 실험 | 상시 업무 에이전트 |
| **Gemini Spark (Tasks in Gemini)** | 공식 API는 `gemini`로 대체 | MCP **소비자** + Gmail/Docs 통합 | **역방향 `council.ask` MCP 연결** + 참여자는 `gemini` API / 붙여넣기 | 외부 메일 발송은 사전 승인 필요 |
| **Meta Muse** | Mac 앱 AX 브리지 (실험) | 없음 | Muse.app (`muse-app`, 1라운드) | `com.meta.endo` |
| **Genspark** | **불가** (웹 허브) | 없음 | 1회성 외부 붙여넣기 (`external-paste`) | 공개 개인 API 없음 |
| **Microsoft Copilot** | 개인용 **불가** | Copilot Studio는 MCP **소비자** | 1회성 외부 붙여넣기 (개인용) | M365 업무용 별도 |
| **Lindy / Martin / Dola** | **미검증** (메일 에이전트) | 메일 트리거 | 3단계 실험 이메일 플러그인 (`전용 계정 필수`) | 채팅 비서 아님 · 부수 행동 주의 |

---

## 2. 국내 모델 / 비서

| 대상 | 참여자 호출 가능? | MCP 역할 | 권장 연동 방식 | 비고 |
|---|---|---|---|---|
| **네이버 HyperCLOVA X (CLOVA Studio)** | **가능** (공식 API, NCP 과금) | 소비자 클로바X 웹은 닫힘 | CLOVA Studio API (OpenAI 호환 여부 착수 시 확인) | 한국어·국내 맥락 정식 참여자 |
| **카카오 Kanana 오픈 모델** | **가능** (로컬 실행) | 카카오 **PlayMCP**는 원격 MCP 도구 게이트웨이(**소비자 쪽**, 카나나 호출 경로 아님) | Ollama / MLX 로컬 실행 → `openai-compat` | “카나나 앱”이 아닌 **Kanana 오픈 웨이트 모델** 참여로 정직 표기 |
| **뤼튼 (Wrtn)** | **불가** | 웹 포털 중심 | 1회성 외부 붙여넣기 (`external-paste`) | 공식 개인 API 미개방 |

---

## 3. 어댑터 구성 예시
1. `openai-compat.ts` — OpenAI, Perplexity, xAI Grok, OpenRouter, Ollama(Kanana 로컬 포함)
2. `anthropic.ts` — Anthropic Messages API
3. `gemini.ts` — Google Gemini API
4. `external-paste.ts` — 닫힌 국내·외 웹 비서(뤼튼·Genspark 등) 답변을 1회성으로 가져오는 안전한 붙여넣기 어댑터
5. `mock.ts` — API 키 없이 전체 `Fast`/`Debate`/익명 상호비판/예산 상한/MCP 서버를 즉시 테스트하는 결정론적 모의 어댑터
6. `mac-app-bridge.ts` — Meta Muse(Muse.app)의 첫 답변을 가져오는 Mac 앱 AX 브리지

방 설정에서 AI Council에 손쉬운 사용 권한을 부여하고 Meta Muse를 선택합니다. Muse.app에 로그인한 뒤 대화창을 열고 입력란을 비워 두세요. Swift가 `AXUIElement`로 질문을 입력하고 새 답변을 읽습니다. 앱이 입력란이나 답변을 노출하지 않으면 외부 답변 붙여넣기를 이용하세요.
