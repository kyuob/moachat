import { redactSecrets, requestSignal } from "../security";
import type { Participant, ProviderConfig } from "../types";

export function openAICompatible(config: ProviderConfig): Participant {
  const { label, model, apiKey, timeoutMs, inputUsdPerMillion, outputUsdPerMillion } = config;
  const baseUrl = (config.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");

  return {
    label, aliases: [model], timeoutMs, inputUsdPerMillion, outputUsdPerMillion,
    async complete({ system, prompt, signal }) {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        }),
        signal: requestSignal(signal, timeoutMs),
      });
      if (!response.ok) throw new Error(`Chat Completions HTTP ${response.status}`);
      const data = await response.json();
      const text = data.choices?.[0]?.message?.content;
      const citations: unknown = data.citations;
      let output = typeof text === "string" ? text : "";
      // Perplexity can supply citations outside the message.
      if (Array.isArray(citations) && citations.every((url) => typeof url === "string")) {
        try {
          const answer = JSON.parse(output);
          if (Array.isArray(answer?.citations)) {
            answer.citations = [...new Set([...answer.citations, ...citations])];
            output = JSON.stringify(answer);
          }
        } catch {
          // The orchestrator handles malformed structured output.
        }
      }
      return {
        text: redactSecrets(output, apiKey ? [apiKey] : []),
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      };
    },
  };
}
