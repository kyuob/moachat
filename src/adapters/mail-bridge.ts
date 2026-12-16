import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { requestSignal } from "../security";
import type { Participant } from "../types";
import { runProcess } from "./subprocess";

export function checkMailAvailability(): boolean {
  return process.platform === "darwin" &&
    ["/System/Applications/Mail.app", "/Applications/Mail.app"].some(path => existsSync(path));
}

export function matchesMailSubject(subject: string, tag: string) {
  return /^\[AI단톡방 #[a-z0-9-]+\]$/i.test(tag) && subject.normalize().includes(tag);
}

export function stripEmailReplyQuotes(body: string) {
  const lines: string[] = [];
  for (const line of body.split(/\r\n?|\n/)) {
    const trimmed = line.trim();
    if (/^(?:On .+ wrote:|.+(?:님이|님께서) 작성:|-+\s*(?:Original Message|Forwarded message|원본 메시지|원본 메일)\s*-+|_{5,})$/i.test(trimmed)
      || /^(From|Sent|보낸 사람|보낸사람|보낸 날짜)\s*:/i.test(trimmed)) break;
    if (!trimmed.startsWith(">")) lines.push(line);
  }
  return lines.join("\n").trim();
}

const sendScript = `
on run argv
  set {recipientAddress, threadTag, questionBody} to argv
  tell application "/System/Applications/Mail.app"
    set outgoing to make new outgoing message with properties {visible:false, subject:threadTag, content:questionBody}
    tell outgoing to make new to recipient at end of to recipients with properties {address:recipientAddress}
    if not (send outgoing) then error "send failed"
  end tell
end run`;

const pollScript = `
on run argv
  set {threadTag, recipientAddress} to argv
  tell application "/System/Applications/Mail.app"
    ignoring case
      set replies to (every message of inbox whose subject contains threadTag and sender contains recipientAddress)
      repeat with msg in replies
        set replyAddress to extract address from (sender of msg)
        set replySubject to subject of msg as text
        considering case
          set tagMatches to replySubject contains threadTag
        end considering
        if tagMatches and replyAddress is recipientAddress then
          set replyText to content of msg as text
          if replyText is not "" then return replyAddress & linefeed & replySubject & linefeed & replyText
        end if
      end repeat
    end ignoring
  end tell
  return ""
end run`;

async function mailScript(script: string, args: string[], signal: AbortSignal) {
  const { code, stdout, stderr } = await runProcess(["/usr/bin/osascript", "-", ...args], script, signal);
  if (code !== 0) {
    if (/-1743|-1744|not authorized|not permitted|권한/i.test(stderr)) {
      throw new Error("시스템 설정 → 개인정보 보호 및 보안 → 자동화에서 Mail 접근을 허용해 주세요.");
    }
    throw new Error("Mail 앱을 열고 메일 계정과 연결 상태를 확인해 주세요.");
  }
  return stdout;
}

interface MailOptions {
  id: string;
  label: string;
  toEmail: string;
  replyTimeoutMs?: number;
  pollIntervalMs?: number;
}

export function createMailParticipant(
  { id, label, toEmail, replyTimeoutMs = 180_000, pollIntervalMs = 3_000 }: MailOptions,
  execute = mailScript,
): Participant {
  if (!id.trim() || !label.trim() || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(toEmail)) {
    throw new Error("메일 비서 이름과 이메일 주소를 확인해 주세요.");
  }
  if (replyTimeoutMs > 600_000 || ![replyTimeoutMs, pollIntervalMs].every(n => Number.isInteger(n) && n > 0 && n <= 2_147_480_000)) {
    throw new Error("메일 대기 시간을 확인해 주세요.");
  }
  return {
    label, aliases: [toEmail], external: true, outbound: true, timeoutMs: replyTimeoutMs + 1000,
    async complete({ phase, repair, prompt, signal }) {
      if (phase !== "answer" || repair) throw new Error("메일 비서에게는 첫 질문만 보내요.");
      const deadline = requestSignal(signal, replyTimeoutMs);
      const tag = `[AI단톡방 #${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}]`;
      try {
        deadline.throwIfAborted();
        await execute(sendScript, [toEmail, tag, prompt], deadline);
        while (true) {
          await delay(pollIntervalMs, undefined, { signal: deadline });
          const reply = await execute(pollScript, [tag, toEmail], deadline);
          const [address, subject, ...body] = reply.split(/\r?\n/);
          if (address?.toLowerCase() !== toEmail.toLowerCase() || !subject || !matchesMailSubject(subject, tag)) continue;
          const text = stripEmailReplyQuotes(body.join("\n"));
          if (text) return { text, inputTokens: 0, outputTokens: 0 };
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (deadline.aborted) throw new Error("메일 답장을 기다리는 시간이 지났어요. Mail 앱에서 답장을 확인해 주세요.");
        throw error;
      }
    },
  };
}
