import type { Participant } from "../types";

export type MacAppId = "muse-app" | "apple-local";
const defaultTimeoutMs = 120_000;

export function isMacAppId(value: unknown): value is MacAppId {
  return value === "muse-app" || value === "apple-local";
}

type Message =
  | { type: "mac_app_ask"; requestId: string; appId: MacAppId; prompt: string; timeoutMs: number }
  | { type: "mac_app_cancel"; requestId: string };

interface Answer {
  requestId: string;
  ok: boolean;
  text?: string;
  error?: string;
}

export class MacAppBridge {
  private readonly pending = new Map<string, (answer: Answer) => void>();

  constructor(private readonly emit: (message: Message) => void) {}

  requestAsk(appId: MacAppId, prompt: string, signal?: AbortSignal, timeoutMs = defaultTimeoutMs): Promise<string> {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const requestId = crypto.randomUUID();
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        return this.pending.delete(requestId);
      };
      const cancel = (reason: unknown) => {
        if (!cleanup()) return;
        reject(reason);
        this.emit({ type: "mac_app_cancel", requestId });
      };
      const abort = () => cancel(signal?.reason);
      const timer = setTimeout(() => cancel(new Error("Mac 앱 비서 응답 시간이 초과됐어요.")), timeoutMs);
      this.pending.set(requestId, ({ ok, text, error }) => {
        cleanup();
        if (ok && text?.trim()) resolve(text.trim());
        else reject(new Error(error || "Mac 앱 비서의 답변을 읽지 못했어요."));
      });
      signal?.addEventListener("abort", abort, { once: true });
      try {
        this.emit({ type: "mac_app_ask", requestId, appId, prompt, timeoutMs });
      } catch (error) {
        cleanup();
        reject(error);
      }
    });
  }

  handleAnswer(answer: Answer) {
    this.pending.get(answer.requestId)?.(answer);
  }
}

export function createMacAppParticipant({ bridge, appId, label, timeoutMs = defaultTimeoutMs }: {
  bridge: MacAppBridge; appId: MacAppId; label?: string; timeoutMs?: number;
}): Participant {
  if (appId === "apple-local") {
    return {
      label: label || "Apple 온디바이스", aliases: ["Apple Intelligence", "apple-local"],
      outbound: false, plainText: true, timeoutMs: timeoutMs + 1000,
      async complete({ system, prompt, signal }) {
        const text = await bridge.requestAsk(appId, [system, prompt].filter(Boolean).join("\n\n"), signal, timeoutMs);
        return { text, inputTokens: 0, outputTokens: 0 };
      },
    };
  }
  return {
    label: label || appId,
    aliases: ["Meta Muse"], external: true, outbound: true, timeoutMs: timeoutMs + 1000,
    async complete({ phase, prompt, signal, repair }) {
      if (phase !== "answer" || repair) throw new Error("Mac 앱 비서는 첫 답변만 지원해요.");
      const text = await bridge.requestAsk(appId, prompt, signal, timeoutMs);
      return { text, inputTokens: 0, outputTokens: 0 };
    },
  };
}
