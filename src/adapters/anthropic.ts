import { redactSecrets, requestSignal } from "../security";
import type { Participant, ProviderConfig } from "../types";

export function anthropic(config: ProviderConfig): Participant {
  const { label, model, apiKey, timeoutMs, inputUsdPerMillion, outputUsdPerMillion } = config;
  const baseUrl = (config.baseUrl ?? "https://api.anthropic.com/v1").replace(/\/+$/, "");

  return {
    label, aliases: [model], timeoutMs, inputUsdPerMillion, outputUsdPerMillion,
    async complete({ system, prompt, signal }) {
      const response = await fetch(`${baseUrl}/messages`, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "anthropic-version": "2023-06-01",
          ...(apiKey ? { "x-api-key": apiKey } : {}),
        },
        body: JSON.stringify({ model, system, max_tokens: 2048, messages: [{ role: "user", content: prompt }] }),
        signal: requestSignal(signal, timeoutMs),
      });
      if (!response.ok) throw new Error(`Anthropic Messages HTTP ${response.status}`);
      const data = await response.json();
      const content: unknown = data.content;
      const text = Array.isArray(content)
        ? content.filter((block) => block.type === "text").map((block) => block.text).join("\n")
        : "";
      return {
        text: redactSecrets(text, apiKey ? [apiKey] : []),
        inputTokens: (data.usage?.input_tokens ?? 0) + (data.usage?.cache_creation_input_tokens ?? 0)
          + (data.usage?.cache_read_input_tokens ?? 0),
        outputTokens: data.usage?.output_tokens ?? 0,
      };
    },
  };
}
