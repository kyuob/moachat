# MoaChat (모아챗 · AI 비서 단톡방)

<p align="center">
  <img src="docs/images/cover.png" alt="MoaChat — macOS 멀티 AI 비서 단톡방" width="100%">
</p>

<p align="center">
  <strong>여러 AI 비서가 한 단톡방에서 각자 생각을 나누고, 익명 상호 검토와 사회자 요약을 거쳐 한눈에 정리해 주는 오픈소스 macOS 네이티브 앱입니다.</strong>
</p>

<p align="center">
  <a href="./README.md">English README</a> ·
  <a href="./SECURITY.md">보안 정책</a> ·
  <a href="./ASSETS_LICENSE.md">에셋 라이선스</a> ·
  <a href="./LICENSE">MIT 라이선스</a>
</p>

---

## v0.2.0의 새 기능

- **Apple 온디바이스**는 macOS 26 이상에서 Apple Intelligence를 켠 지원 Mac의 Apple Foundation Models로 답변, 상호 검토, 사회자 요약을 수행합니다. FoundationModels가 포함된 SDK로 빌드해 주세요.
- **이어 말하기**는 같은 대화방의 최근 질문과 요약을 최대 4회까지 선택한 비서에게 전달합니다. 처음부터 시작하려면 **새 대화**를 누르세요. 모든 처리를 Mac 안에서 하려면 참여 비서와 사회자로 Apple만 선택하세요.

## 주요 특징

- **API 키 없이 바로 시작하는 초보자 중심 연결**
  - **내 맥 비서 자동 찾기**: 이미 로그인해 둔 공식 CLI(`codex` → Dots, `claude` → Duet, `agy`/`gemini` → Spark)와 로컬 무료 AI(`Ollama` → Kanana)를 자동 감지해 API 키 없이 연결합니다.
  - **Mac 앱 비서 (Meta Muse)**: `/Applications/Muse.app`이 설치돼 있으면 macOS 손쉬운 사용(`AXUIElement`)으로 백그라운드 우선 연동하며, 생성 완료 감지 후 완성된 답변을 가져옵니다.
  - **공식 앱 연결 (Claude Desktop MCP 원클릭)**: 기존 설정을 자동 백업한 뒤 `ai-council` stdio MCP 서버를 원클릭 등록합니다.
  - **이메일 비서 (실험실)**: Mac 기본 `Mail.app`을 통해 `[AI단톡방 #ID]` 태그와 발신자 검증으로 답장을 자동 수집합니다.
  - **개발자용 고급 설정 (접힘)**: API 키(macOS Keychain 저장)와 USD/토큰 한도는 방 설정 맨 아래 접힘 영역에 보관합니다.
- **따뜻한 수채화 페이퍼 UI & 동물 프로필 50종**
  - 라이트(크림 페이퍼) / 다크(에스프레소) / 시스템 테마 원클릭 전환
  - 고양이 14종 · 강아지 14종 · 기타 동물 22종 총 **50종 내장 프로필 사진**과 별명 커스터마이징
  - 대화방 목록 이름 변경(Rename) · 삭제(Delete) 및 로컬 SQLite 영구 저장
- **보안·프라이버시 우선 설계**
  - 외부 npm 의존성 0개, 오픈 `127.0.0.1` 포트 없음(SwiftUI ↔ 코어 사설 stdin/stdout JSONL 파이프), `0600` SQLite, 격리된 CLI 하위 프로세스 실행. 자세한 내용은 [SECURITY.md](./SECURITY.md)를 참고하세요.

---

## 빠른 시작 (macOS 13+)

**빌드 요구 사항**: macOS 13.0 이상, Xcode Command Line Tools (`swiftc`), [Bun](https://bun.sh) *(빌드 시 `bun build --compile`로 코어 바이너리를 `.app` 내부에 내장하므로 빌드 후에는 단독 실행됩니다.)*

```sh
# 1. 테스트 실행
bun test tests

# 2. 단독 실행 macOS 앱 빌드 (컴파일된 코어 + 50종 아바타 + AppIcon 포함)
sh mac/build.sh

# 3. 실행
open dist/MoaChat.app
```

> **서명 & Gatekeeper 안내**: 로컬에 `Apple Development` 인증서가 있으면 `mac/build.sh`가 자동으로 서명해 재빌드해도 손쉬운 사용 권한이 유지됩니다. 인증서가 없으면 ad-hoc 서명(`-`)으로 빌드됩니다.

---

## 정직한 지원 범위 · 권한 · 상표 고지

- **3대 AI (`Dots · Duet · Spark`)**: 로컬에 로그인된 공식 CLI(`codex`, `claude`, `agy`/`gemini`)를 통해 각 사의 실제 AI 모델이 답변합니다. 단, 모바일/웹 전용 개인 비서 앱의 개인 일정·기억·예약 기능은 포함되지 않습니다.
- **Meta Muse (`Muse.app`)**: **시스템 설정 → 개인정보 보호 및 보안 → 손쉬운 사용** 권한이 필요합니다. 타사 서비스의 이용약관을 준수해 사용해 주세요.
- **이메일 비서 (실험실)**: Mac `Mail` 앱 자동화 권한과 자동 답장이 가능한 이메일 비서 주소가 필요합니다.
- **Claude Desktop MCP 백업/복원**: 등록 시 `~/Library/Application Support/Claude/claude_desktop_config.json`이 `claude_desktop_config.backup.json`으로 백업됩니다. 복원하려면 백업 파일을 원본 위치로 덮어쓴 뒤 Claude Desktop을 재시작하세요.
- **상표 고지**: OpenAI/ChatGPT/Codex, Anthropic/Claude, Google/Gemini, Meta/Meta Muse, Ollama, Apple/macOS, Naver는 각 권리사의 상표이며, MoaChat은 비공식 독립 오픈소스 프로젝트입니다.

---

## 라이선스

코드: [MIT License](./LICENSE) · 이미지/아이콘 에셋: [ASSETS_LICENSE.md](./ASSETS_LICENSE.md)
