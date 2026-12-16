import type { Participant } from "../types";

export function externalPaste(label: string, text: string): Participant {
  return {
    label,
    external: true,
    async complete({ phase, repair, signal }) {
      signal?.throwIfAborted();
      if (phase !== "answer" || repair) throw new Error("Pasted replies are available for Round 1 only");
      return { text, inputTokens: 0, outputTokens: 0 };
    },
  };
}
