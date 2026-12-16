import { redactSecrets, requestSignal } from "../security";
import type { Participant, ProviderConfig } from "../types";

export function gemini(config: ProviderConfig): Participant {
  const { label, model, apiKey, timeoutMs, inputUsdPerMillion, outputUsdPerMillion } = config;
  const baseUrl = (config.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const modelId = encodeURIComponent(model.replace(/^models\//, ""));

  return {
    label, aliases: [model, model.replace(/^models\//, "")], timeoutMs, inputUsdPerMillion, outputUsdPerMillion,
    async complete({ system, prompt, signal }) {
      const response = await fetch(`${baseUrl}/models/${modelId}:generateContent`, {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          ...(apiKey ? { "x-goog-api-key": apiKey } : {}),
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
        signal: requestSignal(signal, timeoutMs),
      });
      if (!response.ok) throw new Error(`Gemini generateContent HTTP ${response.status}`);
      const data = await response.json();
      const parts = data.candidates?.[0]?.content?.parts;
      const usage = data.usageMetadata;
      const text = Array.isArray(parts)
        ? parts.filter((part) => !part.thought && typeof part.text === "string").map((part) => part.text).join("\n")
        : "";
      return {
        text: redactSecrets(text, apiKey ? [apiKey] : []),
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
      };
    },
  };
}
