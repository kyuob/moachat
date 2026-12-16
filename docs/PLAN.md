# AI Council v2 — 오픈소스 멀티 모델 카운슬 & 로컬 MCP 서버 플랜

> **v2 개정 (2026-12-16)**: 독립 검토 피드백을 반영해 MCP 방향 역전 오류, 국내 비서 현실성, 이메일 릴레이 기술 오류, 로컬 보안 위협 모델을 전면 정정하고 **TS 코어 + 로컬 MCP 서버(`council.ask`) 우선 → SwiftUI macOS 앱 부착** 순서로 재정렬했습니다.

---

## 1. 핵심 가설과 차별화

- **검증할 핵심 가설**: 여러 모델이 병렬로 구조화된 답변을 내고, **익명 상호비판 1라운드**를 거쳐 종합(또는 비교표 제시)할 때, 비용과 지연을 포함해 단일 모델 대비 유의미한 품질 우위가 있는가? (한국어 포함 30~50문항 평가셋으로 실측 검증)
- **진짜 차별화 — AI Council 자체를 로컬 MCP 서버(`council.ask`)로 노출**:
  - 기존 MCP 지원 비서(Claude Desktop, Claude Code, Codex, ChatGPT 커넥터 등)는 **외부 도구를 소비하는 클라이언트**입니다.
  - 따라서 AI Council이 표준 **stdio MCP 서버(`council.ask`)**가 되면, 사용자가 평소 쓰는 Claude/Codex/Desktop 안에서 즉시 멀티 모델 카운슬을 호출할 수 있습니다.
- **국산 모델 참여의 정직한 범위**:
  - 닫힌 소비자 앱(카나나 앱·에이닷·뤼튼)을 자동화한다고 과장하지 않고, **실제 공식 호출 가능한 국산 모델(네이버 CLOVA Studio HyperCLOVA X API, 카카오 Kanana 오픈 웨이트 로컬 Ollama/MLX)**을 정식 참여자로 지원합니다.
  - 닫힌 웹/앱 비서의 답변은 **1회성 “외부 답변 붙여넣기 가져오기”** 기능으로만 안전하게 합류시킵니다(내장 WebView·스크래핑 금지).

---

## 2. 아키텍처 & 단계별 구성

```text
ai-council/
├── package.json              # Bun + TypeScript 코어 · CLI · MCP 서버
├── src/
│   ├── types.ts              # ParticipantAdapter, StructuredAnswer, AnonymousCritique, BudgetCap
│   ├── adapters/
│   │   ├── openai-compat.ts  # OpenAI, Perplexity, xAI Grok, OpenRouter, Ollama(Kanana), 호환 API
│   │   ├── anthropic.ts      # Anthropic Messages API
│   │   ├── gemini.ts         # Google Gemini API
│   │   ├── external-paste.ts # 1회성 외부 답변 붙여넣기(신뢰할 수 없는 데이터 격리 태그)
│   │   └── mock.ts           # 오프라인 테스트·데모용 어댑터
│   ├── orchestrator/
│   │   ├── engine.ts         # Fast / Debate 상태머신, 익명 상호평가, 하드 예산 상한, 결정론적 폴백
│   │   └── store.ts          # SQLite(0600) 재개 가능 저장소(라운드별 멱등 저장)
│   ├── cli.ts                # stdio JSONL 이벤트 스트림 CLI (`ask`, `resume`, `demo`)
│   └── mcp-server.ts         # 표준 JSON-RPC 2.0 stdio MCP 서버 (`council.ask`, `council.status`)
├── tests/                    # 단위·통합·보안 회귀 테스트 (`bun test`)
├── mac/                      # [2단계] SwiftUI macOS 앱 (코어를 자식 프로세스 stdio 파이프로 제어 + Keychain)
└── docs/
    ├── PLAN.md               # 본 문서 (v2)
    └── ADAPTER_MATRIX.md     # 정정된 연동 매트릭스 (v2)
```

---

## 3. 비용 · 품질 · 컨트롤러 설계 (실측 기반)

1. **실제 비용 구조 직시**: 비용의 대부분은 컨트롤러가 아니라 **`참여자 수 × 라운드 × 각 참여자 컨텍스트`**에서 발생합니다. 비용 미터는 참여자별 입력/출력 토큰과 예상 USD를 실시간 누적하고, **하드 예산 상한(`maxCostUsd` / `maxTotalTokens`)** 초과 시 추가 라운드를 멈추고 현재 수집된 답변으로 즉시 종합합니다.
2. **사후 절단 대신 구조화 출력 요청**: 답변을 800~1,200자로 기계 절단하면 코드·표 핵심이 깨집니다. 참여자에게 처음부터 `{ answer, claims[], citations[], confidence }` 구조화 JSON 출력을 요청하고, 파싱 실패 시 1회 수리 재시도 → 원문 텍스트 폴백으로 안전하게 처리합니다.
3. **익명 상호평가 + 역할 분리**:
   - Debate 2라운드에서는 모델 이름을 가리고 `Response A / B / C`로 익명화해 동조 편향과 자기 선호 편향을 줄입니다.
   - 쟁점 전달 시 250토큰 압축만 넘기지 않고 **핵심 원문 인용 1~2줄**을 함께 전달합니다.
   - 경량 모델은 라우팅·정리에만 쓰고, **최종 종합은 사용자가 선택한 강한 모델(또는 모델별 비교표 + 차이점 제시)**을 사용합니다.
4. **교체 가능한 컨트롤러**  
   - macOS 방 설정에서 **OpenAI · Codex/GPT**(기본값), **Claude**, **Gemini · AGY**, **로컬 · Ollama/Kanana** 중 종합 담당을 고릅니다. Live 실행은 참여자 목록과 별도로 `cli.ts bridge`의 `synthesizer`에 선택한 어댑터를 전달합니다. 현재 연결은 OpenAI, Anthropic, Gemini API와 로컬 Ollama를 사용합니다.
   - 선택한 컨트롤러의 API 키가 없으면 선택된 다른 Live 참여자에게 종합을 맡기고 대화에 안내를 표시합니다. 대체할 참여자가 없으면 API 키 설정을 요청합니다.
   - `codex`(예: `codex app-server`), `claude`, `agy` CLI 연동은 같은 `ParticipantAdapter`(코어의 `Participant`) 계약을 구현하는 후속 플러그인으로 추가할 수 있습니다. CLI 실행은 빈 임시 작업 디렉터리에서 읽기 전용으로 격리하고 도구를 비활성화합니다.

---

## 4. 위협 모델 & 보안 경계

1. **로컬 통신 인증**: `127.0.0.1` WebSocket은 CORS가 없어 브라우저 CSWSH/DNS rebinding에 취약합니다. SwiftUI 맥 앱은 코어를 **자식 프로세스 stdio 파이프**(또는 `0600` Unix 도메인 소켓)로만 제어합니다.
2. **참여자 간 프롬프트 인젝션**: Debate에서 A의 답변이 B로 넘어갈 때 모든 외부/타 모델 응답을 `<untrusted_participant_output>` 데이터 블록으로 격리합니다. 추후 CLI 에이전트 어댑터를 붙일 경우 **도구 없음 · 읽기 전용 · 빈 임시 cwd**를 강제합니다.
3. **송신 동의 & 프라이버시**: 다른 제공자로 질문과 타 모델 답변을 넘기는 것은 제3자 데이터 제공입니다. 실행 전 송신 대상·제공자 목록 확인과 시크릿 패턴 경고를 제공합니다.
4. **시크릿·저장소 보호**: API 키는 환경변수/CLI 인자(`ps` 노출) 대신 Keychain 또는 stdin/로컬 0600 설정으로 전달하고 로그에서 마스킹합니다. SQLite 대화 기록은 `0600` 권한으로 저장합니다.
5. **이메일 릴레이 (3단계 실험 플러그인, MVP 제외)**: 별도 전용 메일 계정 필수(개인 Gmail `+별칭` 금지), 발신자 허용 목록 + DKIM/DMARC 검증 + HMAC 토큰 + `Auto-Submitted`(RFC 3834) 루프 차단 + 인바운드 자동 회신 금지를 충족할 때만 실험 기능으로 제공합니다.

---

## 5. 단계별 로드맵

- **1단계 (현재 착수 — 코어 + 로컬 MCP 서버 MVP)**:
  - TS 코어 + `Fast`/`Debate` 오케스트레이터 + 익명 상호비판 + 하드 예산 상한 + SQLite 재개 저장소
  - 어댑터 3종(OpenAI 호환 · Anthropic · Gemini) + 1회성 외부 붙여넣기 + Mock 어댑터
  - `cli.ts`(JSONL 이벤트) + `mcp-server.ts`(`council.ask`) + 전체 `bun test` 검증
- **2단계 (평가셋 실측 + SwiftUI macOS 앱)**:
  - 한국어 포함 30~50문항 평가셋으로 단일 모델 대비 품질·비용·지연 실측
  - SwiftUI macOS 앱(stdio 파이프 + Keychain + 실시간 카운슬 회의실 UI + 결과 비교표)
- **3단계 (실험 플러그인 & 오픈소스 공개)**:
  - 전용 계정 기반 이메일 릴레이 플러그인(선택), `README.md`·`CONTRIBUTING.md`, 이름 충돌 검토 후 공개
