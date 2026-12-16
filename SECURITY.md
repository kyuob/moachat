# Security Policy

## Security Architecture

AI Council is designed to run locally on macOS with minimal attack surface:

1. **No Open Network Listeners**: The macOS SwiftUI app communicates with the core engine strictly over private child-process `stdin`/`stdout` JSONL pipes. No `127.0.0.1` HTTP or WebSocket server is opened.
2. **Credential Hygiene**:
   - API keys (optional, under *Developer Settings*) are stored in the **macOS Keychain** (`dev.aicouncil.mac`) and passed only over private `stdin` JSON payloads—never via CLI arguments (`argv`) or inherited environment files.
   - Local CLI subprocesses (`codex`, `claude`, `agy`/`gemini`) execute in an isolated temporary directory (`tmpdir()/ai-council-cli-sandbox`) with a strict environment variable allowlist (`PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_ALL`, `TERM`, `TMPDIR`, `XDG_*`), preventing workspace `.env` secrets from leaking.
3. **Local Data & Privacy**:
   - Conversation checkpoints are stored in a local SQLite database created with `0600` (owner-only) permissions.
   - Outbound prompts are scanned for common secret/PII patterns with warnings, and detected secrets are masked in persisted records.
   - External replies (e.g., from Mail or Mac App Bridge) are wrapped in untrusted XML boundaries before peer review or synthesis.
4. **Third-Party App Integrations (Opt-In)**:
   - **Meta Muse (`Muse.app`)**: Uses macOS Accessibility (`AXUIElement`) only when explicitly enabled by the user and granted Accessibility permission in System Settings.
   - **Email Assistant (Experimental)**: Uses macOS `Mail.app` Automation only when explicitly enabled; reply polling checks the Inbox only and requires both the unique `[AI단톡방 #ID]` tracking tag and a matching sender address.
   - **Claude Desktop MCP Installer**: Backs up `claude_desktop_config.json` to `claude_desktop_config.backup.json` before atomically merging the `ai-council` entry. To restore your original config, copy `claude_desktop_config.backup.json` back over `claude_desktop_config.json` and restart Claude Desktop.

## Reporting a Vulnerability

If you discover a security vulnerability, please do **not** open a public issue with exploit details. Instead, use GitHub's **Private Vulnerability Reporting** (Security Advisories) on this repository once published, or contact the maintainer directly with reproduction steps.
