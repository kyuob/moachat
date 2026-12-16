# MoaChat

<p align="center">
  <img src="docs/images/cover.png" alt="MoaChat — Multi-AI Group Chatroom for macOS" width="100%">
</p>

<p align="center">
  <strong>A cozy, open-source macOS group chatroom where multiple AI assistants answer together, anonymously review each other, and synthesize one clear answer.</strong>
</p>

<p align="center">
  <a href="./README.ko.md">한국어 문서 (README.ko.md)</a> ·
  <a href="./SECURITY.md">Security</a> ·
  <a href="./ASSETS_LICENSE.md">Assets License</a> ·
  <a href="./LICENSE">MIT License</a>
</p>

---

## New in v0.2.0

- **Apple on-device assistant** uses Apple Foundation Models on supported Macs with Apple Intelligence enabled on macOS 26+. Build with an SDK that includes FoundationModels to use it for answers, peer review, or moderation.
- **Same-room follow-ups** share up to four recent questions and summaries with the selected assistants. Choose **새 대화** for a fresh start. For an entirely on-device conversation, select only Apple as participant and moderator.

## Why MoaChat?

- **Zero API keys required to start**: Automatically discovers official CLI tools already signed in on your Mac (`codex` → Dots, `claude` → Duet, `agy`/`gemini` → Spark) and local free models (`Ollama` → Kanana).
- **Warm storybook macOS UI**: Native SwiftUI (macOS 13+) with unified Light (*Warm Paper*) and Dark (*Espresso*) themes, **50 illustrated animal profile avatars**, custom nicknames, and conversation rename/delete.
- **2-Round Debate & Synthesis**: Run *Fast* mode for parallel answers + summary, or *Debate* mode for anonymized peer critique (`Response A/B/C`) before the moderator synthesizes a final answer.
- **Optional Integrations**:
  - **Meta Muse (`Muse.app`)**: Native macOS Accessibility (`AXUIElement`) bridge with background-first submission and generation-completion detection.
  - **1-Click Claude Desktop MCP**: Registers `ai-council` as a stdio MCP server (`council.ask`, `council.status`) with automatic config backup.
  - **Email Assistant (Experimental)**: Opt-in Mac `Mail.app` bridge with unique tracking tags and strict sender matching.
  - **Developer Settings (Collapsed)**: Optional API keys (stored in macOS Keychain) and USD/token budgets for OpenAI, Anthropic, Gemini, Perplexity, Grok, and OpenAI-compatible endpoints.
- **Security First**: Zero external npm runtime dependencies, no open `127.0.0.1` HTTP/WebSocket ports (private stdin/stdout JSONL pipe), `0600` SQLite history, and isolated CLI subprocess execution. See [SECURITY.md](./SECURITY.md).

---

## Quick Start (Build Standalone `.app` on macOS 13+)

**Requirements**: macOS 13.0+, Xcode Command Line Tools (`swiftc`), and [Bun](https://bun.sh) (only needed to build; the built `MoaChat.app` bundles a standalone compiled core binary).

```sh
# 1. Run all tests
bun test tests

# 2. Build standalone macOS app (bundles compiled core + 50 avatars + AppIcon)
sh mac/build.sh

# 3. Launch
open dist/MoaChat.app
```

> **Note on Gatekeeper & Code Signing**: `mac/build.sh` automatically signs with your local `Apple Development` certificate if present (so macOS Accessibility permission persists across rebuilds), or falls back to ad-hoc signing (`-`). Unsigned/ad-hoc `.app` bundles shared directly may be blocked by macOS Gatekeeper unless built locally or notarized.

---

## CLI & MCP Usage

```sh
# Offline demo (no accounts or API keys needed)
bun run src/cli.ts demo --mode debate "What should developers consider when running local LLMs?"

# Run stdio MCP server (council.ask, council.status)
bun run src/cli.ts mcp
```

---

## Honest Scope, Permissions & Third-Party Notices

- **Local CLI Assistants (`Dots`, `Duet`, `Spark`)**: Answers come from each provider's actual model via your signed-in local CLI (`codex`, `claude`, `agy`/`gemini`). Personal mobile/web-only features (such as private calendar, reminders, or app memory) are not included.
- **Meta Muse (`Muse.app`)**: Requires macOS **Accessibility** permission (`System Settings → Privacy & Security → Accessibility`). Please respect each third-party service's terms of use; UI changes in Muse may affect Accessibility extraction.
- **Email Assistant (Experimental)**: Requires macOS **Mail** automation permission and an email-capable assistant address.
- **Claude Desktop MCP Backup & Restore**: One-click installation backs up `~/Library/Application Support/Claude/claude_desktop_config.json` to `claude_desktop_config.backup.json` before merging. To revert, restore the backup file and restart Claude Desktop.
- **Trademarks**: OpenAI/ChatGPT/Codex, Anthropic/Claude, Google/Gemini, Meta/Meta Muse, Ollama, Apple/macOS, and Naver are trademarks of their respective owners. MoaChat is an independent, unofficial open-source project.

---

## Project Structure

```text
moachat/
├── src/                    # Zero-dependency Bun/TypeScript core, adapters, MCP server
├── mac/                    # Native SwiftUI macOS 13+ app, build script, AppIcon, 50 avatars
├── tests/                  # Deterministic unit & integration tests (bun test)
├── docs/                   # Architecture notes & cover banner
├── ASSETS_LICENSE.md       # Provenance & license for avatars, icon, and cover
├── SECURITY.md             # Security model & vulnerability reporting
└── LICENSE                 # MIT License
```

## License

Code: [MIT License](./LICENSE) · Visual assets: [ASSETS_LICENSE.md](./ASSETS_LICENSE.md)
