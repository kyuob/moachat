const patterns: Record<string, RegExp> = {
  "API key": /\b(?:sk-[\w-]{8,}|AIza[\w-]{20,}|(?:gh[pousr]_|github_pat_)[\w_]{12,}|AKIA[A-Z0-9]{16})\b/gi,
  "bearer token": /\bBearer\s+[a-z0-9._~+/-]{8,}=*/gi,
  "credential assignment": /\b(?:api[_ -]?key|password|secret|access[_ -]?token)\s*[:=]\s*["']?[^\s"'<>;,}{]{6,}/gi,
  "private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
};

const pii = {
  email: /\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  "phone number": /(?:\+82[- ]?|\b0)1[016789][- ]?\d{3,4}[- ]?\d{4}\b|\b\d{3}[- .]\d{3}[- .]\d{4}\b/,
  "Korean resident registration number": /\b\d{6}-[1-8]\d{6}\b/,
};

export function scanOutbound(text: string): string[] {
  return Object.entries({ ...patterns, ...pii })
    .filter(([, pattern]) => new RegExp(pattern.source, pattern.flags).test(text))
    .map(([name]) => name);
}

export function redactSecrets(text: string, knownSecrets: string[] = []): string {
  for (const secret of knownSecrets) {
    if (secret) text = text.replaceAll(secret, "[REDACTED]");
  }
  for (const pattern of Object.values(patterns)) {
    text = text.replace(pattern, "[REDACTED]");
  }
  return text;
}

export function wrapUntrusted(text: string): string {
  const escaped = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<untrusted_participant_output>\n${escaped}\n</untrusted_participant_output>`;
}

export function requestSignal(signal?: AbortSignal, timeoutMs = 60_000): AbortSignal {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new Error("timeoutMs must be a positive integer of at most 2147483647");
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
