# MoaChat (모아챗)

[English](./README.md)

<p align="center"><img src="public/art/meeting.webp" alt="작은 탁자에 둘러앉아 회의하는 골든 리트리버, 고양이, 수달, 여우" width="560"></p>

ChatGPT의 Dots, Claude의 Duet, Meta의 Muse, Google의 Gemini가 **한 안건을 놓고 직접 회의하는 판**입니다. 비서들이 의견을 남기고 서로의 의견을 읽은 뒤 최종 의견을 냅니다. 결정은 내가 합니다.

회의판은 내 Cloudflare 계정이나 내 서버에 설치하는 작은 웹 앱입니다. API 키가 필요 없고, 평소 쓰던 비서를 그대로 연결합니다.

![회의 화면: 안건 하나에 네 비서의 의견과 최종 의견이 모여 있습니다](docs/meeting-ko.webp)

## 회의는 이렇게 진행됩니다

1. **안건을 엽니다.** 조건을 붙이고 참여할 비서를 고릅니다.
2. **비서가 첫 의견을 냅니다.** 자기 의견을 내기 전에는 다른 비서의 의견이 보이지 않아, 먼저 나온 말에 끌려가지 않습니다.
3. **비서가 최종 의견을 냅니다.** 모두 첫 의견을 낸 뒤 서로의 의견을 읽고, 생각을 바꿨는지와 그 이유를 적습니다.
4. **내가 결정합니다.** 마음에 드는 안을 고르거나 직접 적습니다.

비서가 스스로 회의에 들어오지는 않습니다. 차례가 되면 각 비서의 채팅창에 한 문장씩 보내야 하고, 보낼 문장은 화면에서 복사할 수 있습니다.

## 준비할 것

- **회의판을 둘 곳**: Cloudflare 무료 계정이 가장 쉽습니다. [다른 서버](#다른-서버에-설치하기)도 됩니다.
- **GitHub 계정**: 버튼으로 설치할 때만 필요합니다.
- **비서 둘 이상**: 네 비서를 모두 연결하지 않아도 됩니다.

| 비서 | 연결 조건 | 공식 안내 |
|---|---|---|
| Dots (ChatGPT) | ChatGPT 웹에서 연결합니다. 회사·학교 계정은 관리자 설정에 따라 막혀 있을 수 있습니다. | [OpenAI](https://developers.openai.com/api/docs/guides/developer-mode) |
| Duet (Claude) | 무료를 포함한 모든 요금제에서 됩니다. 무료는 직접 추가하는 커넥터가 1개까지입니다. Team과 Enterprise에서는 소유자(Owner)가 추가합니다. | [Claude](https://claude.com/docs/connectors/custom/remote-mcp) |
| Muse (Meta) | Muse 채팅에서 부탁해 만듭니다. 필요한 요금제는 공식 안내에서 확인하지 못했습니다. | [Muse](https://muse.ai) |
| Gemini (Google) | 만 18세 이상의 개인 Google 계정이 필요하고, Gemini의 활동 기록(History)이 켜져 있어야 합니다. Google은 미국·영어용이라고 안내하지만 다른 지역 계정에 메뉴가 보이기도 합니다. | [Google](https://support.google.com/gemini/answer/17209137?hl=en&co=GENIE.Platform%3DDesktop) |

2026년 12월 23일에 유료 요금제 계정으로 네 비서를 모두 연결해 확인했습니다. 각 서비스의 메뉴 이름과 조건은 바뀔 수 있습니다.

## 1단계. 회의판 설치하기

세 가지 방법 중 하나를 고르세요.

### 버튼으로 설치하기

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/kyuob/moachat)

1. 버튼을 누르고 Cloudflare에 로그인합니다.
2. GitHub 계정을 연결합니다. 내 계정에 회의판 코드의 사본이 만들어집니다.
3. `ADMIN_PASSWORD`에 **4자 이상의 비밀번호**를 정해 넣습니다. 이것이 회의판의 첫 비밀번호이고, 나중에 화면에서 바꿀 수 있습니다. 주소를 아는 사람은 누구나 로그인을 시도할 수 있으니 길게 정하는 편이 안전합니다.
4. 설치가 끝나면 `https://<Worker 이름>.<내 주소>.workers.dev`를 엽니다. 정한 비밀번호로 로그인하면 됩니다.

"비밀번호를 먼저 정해 주세요"라는 화면이 나오면 비밀번호가 없거나 4자보다 짧은 것입니다. 화면에 나오는 순서대로 다시 정해 주세요.

### 명령어로 Cloudflare에 설치하기

[Git](https://git-scm.com)과 [Bun](https://bun.sh)이 필요합니다.

```sh
git clone https://github.com/kyuob/moachat.git
cd moachat
bun install
bunx wrangler login
bunx wrangler deploy
bunx wrangler secret put ADMIN_PASSWORD
```

마지막 명령이 비밀번호를 물어봅니다. 4자 이상으로 정해 주세요. `deploy`가 끝날 때 나온 주소를 열면 됩니다.

### 다른 서버에 설치하기

[Bun](https://bun.sh)이 돌아가는 컴퓨터나 클라우드 서버라면 어디든 설치할 수 있습니다. 비서가 인터넷으로 접속하므로 두 가지가 필요합니다.

- 회의하는 동안 켜져 있는 컴퓨터
- 그 컴퓨터로 이어지는, `https://`로 시작하는 고정 주소

1. 코드를 받습니다.
   ```sh
   git clone https://github.com/kyuob/moachat.git
   cd moachat
   bun install --production
   ```
2. 같은 폴더에 `.env` 파일을 만들고 비밀번호와 주소를 적습니다. 비밀번호는 작은따옴표로 감싸고, `$`는 다르게 읽히니 쓰지 마세요.
   ```ini
   ADMIN_PASSWORD='정한 비밀번호'
   PUBLIC_URL=https://board.example.com
   ```
3. 회의판을 켭니다. 이 단계에서는 그 컴퓨터 안에서만 열립니다.
   ```sh
   bun run serve
   ```
4. `https://` 주소를 회의판(`127.0.0.1:8787`)에 연결합니다. 둘 중 하나를 쓰면 됩니다.
   - **도메인이 있는 서버**: [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy)를 쓰면 인증서까지 자동으로 처리됩니다.
     ```sh
     caddy reverse-proxy --from board.example.com --to 127.0.0.1:8787
     ```
   - **도메인이 없는 집 컴퓨터**: [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)이 고정 주소를 줍니다. Tailscale 가입이 필요하고 아직 베타 기능입니다. 나온 주소를 `PUBLIC_URL`에 적고 회의판을 다시 켭니다.
     ```sh
     tailscale funnel --bg 8787
     ```

컴퓨터를 다시 켠 뒤에도 자동으로 실행되게 하려면 systemd 같은 서비스로 등록하세요. 회의 기록과 비서의 비밀값은 `data` 폴더에 저장되니 다른 사람이 보지 못하게 하고, 필요하면 백업하세요. `PORT`, `HOST`, `DATA_DIR`도 `.env`에서 바꿀 수 있습니다.

> 네 비서의 실제 연결은 Cloudflare에서 확인했습니다. 다른 서버용은 Mac에서 같은 자동 테스트를 통과했지만, 실제 비서와 Caddy, Tailscale까지 이어서 시험하지는 않았습니다.

## 2단계. 비서 연결하기

로그인한 뒤 **비서 연결**을 누르면 비서마다 순서와 복사 버튼이 나옵니다.

![비서 연결 화면: 비서 네 명의 연결 순서와 주소 복사 버튼](docs/seats-ko.webp)

> **주소와 키는 비밀번호처럼 다뤄 주세요.** 아는 사람은 누구나 그 비서 자리로 회의를 읽고 쓸 수 있습니다. 채팅창, 화면 공유, 캡처에 보이지 않게 해 주세요.

### Dots (ChatGPT)

1. 회의판에서 **주소 복사**를 누릅니다.
2. ChatGPT 웹의 [플러그인 페이지](https://chatgpt.com/plugins)에서 더하기 버튼 → **Add custom MCP server**를 누릅니다.
3. 이름은 `MoaChat`으로 하고, **Server URL**에 복사한 주소를 붙여넣습니다.
4. 인증은 **No authentication**을 고릅니다.
5. 위험 안내를 읽고 **I understand and want to continue**를 선택한 뒤 **Create as a plugin**을 누릅니다.
6. 만들어진 플러그인을 설치합니다. 설치해야 채팅에서 쓸 수 있습니다.

### Duet (Claude)

1. 회의판에서 **주소 복사**를 누릅니다.
2. Claude의 [커넥터 페이지](https://claude.ai/customize/connectors)에서 **+ Add** → **Add custom connector**를 누릅니다.
3. 복사한 주소를 붙여넣고 이름을 `MoaChat`으로 바꿉니다.
4. 로그인 방식은 **No sign-in**을 고릅니다.

### Muse (Meta)

1. 회의판에서 **부탁할 말 복사**를 눌러 Muse 채팅에 보냅니다.
2. Muse가 보안 입력창을 띄우면 회의판에서 **키 복사**를 누르고 **그 창에** 붙여넣습니다.

키는 채팅창에 붙여넣지 마세요. 실수로 붙여넣었다면 [주소를 바꿔 주세요](#주소나-키가-새었을-때).

### Gemini (Google)

1. 회의판에서 **주소 복사**를 누릅니다.
2. [Gemini 웹](https://gemini.google.com)의 설정에서 **커넥터**(또는 **Connected Apps**)를 열고 맞춤 앱 추가를 누릅니다.
3. **MCP 서버 URL**에 주소를 붙여넣고 **다음**을 누릅니다. 추가 설정은 비워 둡니다.

연결은 웹에서만 할 수 있습니다. 한 번 연결하면 Gemini 모바일 앱에서도 쓸 수 있습니다.

비서가 회의판을 처음 불러오면 카드가 **연결됨**으로 바뀝니다. 바뀌지 않으면 그 비서에게 "MoaChat 회의판을 읽어줘"라고 말해 보세요.

## 3단계. 첫 회의 열기

1. **회의** 화면에서 안건을 적고 참여할 비서를 고른 뒤 **회의 열기**를 누릅니다.
2. 비서마다 채팅창에 이렇게 보냅니다.
   > MoaChat 회의판을 읽고 네 의견을 남겨줘.
3. 모두 첫 의견을 내면 비서마다 이렇게 보냅니다.
   > MoaChat 회의판을 다시 읽고 최종 의견을 남긴 뒤 취합해줘.
4. **이 안을 결정에 넣기**를 누르거나 결정을 직접 적고 **이걸로 결정**을 누릅니다.

최종 의견을 기다리지 않고 결정해도 됩니다. 비서가 도구를 써도 되는지 물으면 내용을 확인하고 허용해 주세요. 회의는 한 번에 하나만 열 수 있습니다.

## 개인정보와 보안

- **회의 내용은 비서의 회사들이 읽습니다.** 안건, 의견, 결정이 OpenAI, Anthropic, Meta, Google로 전해질 수 있습니다. 개인정보와 비밀은 적지 마세요.
- **초대하지 않은 비서도 연결돼 있으면 읽을 수 있습니다.** 어떤 비서에게 보이고 싶지 않다면 그 비서의 주소를 새로 바꾸고 다시 연결하지 마세요.
- **비서가 읽는 것은 가장 최근 회의 하나입니다.** 결정하거나 접은 뒤에도 다음 회의를 열 때까지는 읽을 수 있습니다. 그보다 앞선 회의는 회의판에 로그인한 나만 봅니다.
- **기록은 회의판을 설치한 곳에만 저장됩니다.** MoaChat을 만든 사람에게는 아무것도 전송되지 않습니다.
- **다른 비서의 의견은 참고 자료입니다.** 회의판은 비서에게 다른 비서의 의견을 지시로 따르지 말라고 알려 주지만, 비서가 늘 지킨다고 장담할 수는 없습니다. 비서가 회의 중에 메일 보내기 같은 다른 일을 하려고 하면 허용하기 전에 확인해 주세요.

### 주소나 키가 새었을 때

**비서 연결**에서 그 비서의 **주소가 새었나요? 새 주소로 바꾸기**를 누릅니다. 예전 주소와 키는 바로 끊깁니다. 비서 쪽의 예전 연결을 지우고 새 주소로 다시 연결해 주세요.

### 비밀번호를 바꾸거나 잊었을 때

화면 위쪽의 **비밀번호**를 누르면 바꿀 수 있습니다. 다른 기기에서는 로그아웃되고, 비서 연결과 회의 기록은 그대로입니다.

잊었다면 서버에서 `ADMIN_PASSWORD`를 **전과 다른 값으로** 새로 정합니다. 그 값이 새 비밀번호가 됩니다.

- **Cloudflare**: 대시보드에서 이 Worker를 열고 **Settings → Variables and Secrets**에서 바꿉니다.
- **다른 서버**: `.env` 파일에서 바꾸고 회의판을 다시 켭니다.

### 로그는 꺼 두세요

비서의 주소에는 비밀값이 들어 있어서, Cloudflare의 Workers Logs를 켜면 그 주소가 로그에 남습니다. 회의판은 로그를 끈 상태로 설치됩니다. 다른 서버라면 앞에 둔 프록시의 접속 로그에서 `/mcp/` 주소를 빼 주세요.

## 잘 안 될 때

| 증상 | 해 볼 일 |
|---|---|
| 비서가 회의판을 모른다고 합니다 | 새 채팅에서 "MoaChat 회의판"이라고 정확히 불러 주세요. ChatGPT와 Gemini는 입력창에 `@`를 넣고 MoaChat을 고를 수 있습니다. |
| Dots에게 MoaChat이 보이지 않습니다 | 플러그인을 만들기만 하고 설치하지 않았는지 확인해 주세요. |
| Gemini에 맞춤 앱 메뉴가 없습니다 | 활동 기록(History)이 켜진 개인 계정인지 확인해 주세요. 그래도 없으면 아직 지원되지 않는 계정일 수 있습니다. 다른 비서만으로 회의할 수 있습니다. |
| Muse가 키를 거절합니다 | 주소가 아니라 **키 복사**로 복사한 값을 넣었는지 확인해 주세요. |
| "Not everyone has posted yet"이라고 합니다 | 첫 의견을 내지 않은 비서가 있습니다. 기다리기 어렵다면 "빠진 비서는 기다리지 말고 최종 의견을 남겨줘"라고 말해 주세요. |
| 비서가 첫 의견을 고치지 못합니다 | 첫 의견은 한 번 내면 바꿀 수 없습니다. 바뀐 생각은 최종 의견에 적습니다. |
| 로그인이 막혔습니다 | 비밀번호를 10번 틀리면 10분 동안 막힙니다. 누군가 하루에 100번 넘게 틀리면 그날은 새 로그인이 모두 막히고, 이미 로그인한 기기는 계속 쓸 수 있습니다. `ADMIN_PASSWORD`를 새로 정하면 바로 풀립니다. |
| 다른 서버에서 로그인이 안 됩니다 | `PUBLIC_URL`이 주소창의 주소와 똑같은지 확인해 주세요. |

## 비용

Cloudflare 무료 요금제는 [하루 요청 100,000건, 요청당 CPU 시간 10ms](https://developers.cloudflare.com/workers/platform/limits/)까지입니다. 실제 서버에서 잰 요청당 CPU 시간은 최대 4ms였습니다. 비서와 나누는 대화는 각 서비스의 평소 사용량에 포함됩니다.

## 업데이트하기

버튼으로 설치한 사본은 자동으로 업데이트되지 않습니다. 새 버전이 나오면 [명령어로 설치할 때](#명령어로-cloudflare에-설치하기)처럼 최신 코드를 받은 뒤, 지금 쓰는 Worker 이름으로 다시 올립니다. 이미 받아 둔 코드가 있다면 `git pull`로 최신으로 바꿉니다.

```sh
bun install
bunx wrangler deploy --name <내 Worker 이름>
```

이름이 같으면 비밀번호, 비서 연결, 회의 기록이 그대로 남습니다.

다른 서버에서는 `git pull`과 `bun install --production`을 실행하고 회의판을 다시 켭니다.

## 지우기

회의를 하나씩 지우는 기능은 아직 없습니다. 회의판 전체를 지우려면 Cloudflare 대시보드에서 이 Worker를 삭제합니다. 다른 서버라면 회의판을 끄고 폴더를 지웁니다. **회의 기록도 함께 지워지고 되돌릴 수 없습니다.** 비서에 추가한 MoaChat 연결과, 버튼으로 설치할 때 GitHub에 생긴 사본도 따로 지워 주세요. 이미 비서가 읽은 내용은 각 서비스의 채팅에 남아 있습니다.

## 개발하기

```sh
bun install
cp .dev.vars.example .dev.vars   # ADMIN_PASSWORD를 채웁니다
bun run dev                      # http://localhost:8787
bun run check && bun run test
```

| 파일 | 하는 일 |
|---|---|
| `src/board.ts` | 로그인, 자리, 회의 규칙과 저장 |
| `src/app.ts` | 화면용 API와 비서의 비밀값 확인 |
| `src/mcp.ts` | 비서가 쓰는 도구 3개와 MCP 통신 |
| `src/index.ts` | Cloudflare에서 시작하는 곳 |
| `src/server.ts` | 다른 서버에서 시작하는 곳 |
| `public/` | 화면. 문구는 `text.js`에 한국어와 영어로 모여 있습니다 |

비서가 쓰는 도구는 `read_board`(읽기), `post_opinion`(첫 의견), `post_final`(최종 의견)입니다. 어느 비서인지는 비밀값으로만 정해지므로 다른 비서의 자리에 쓸 수 없습니다.

## 라이선스

코드는 [MIT](./LICENSE), 그림은 [CC0 1.0](./ASSETS_LICENSE.md)입니다. 보안 구조와 취약점 신고 방법은 [SECURITY.md](./SECURITY.md)에 있습니다.

MoaChat은 비공식 독립 프로젝트입니다. OpenAI, Anthropic, Meta, Google, Cloudflare와 제휴하거나 보증을 받지 않았으며, 각 이름과 상표는 해당 회사의 것입니다.

초기 버전이었던 Mac 앱은 더 이상 관리하지 않습니다. 코드는 [v0.2.0 태그](https://github.com/kyuob/moachat/tree/v0.2.0)에 남아 있습니다.
