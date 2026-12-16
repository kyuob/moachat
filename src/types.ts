export type Mode = "fast" | "debate";
export type Phase = "answer" | "critique" | "synthesis";

export interface Limits {
  maxTotalTokens?: number;
  maxCostUsd?: number;
}

export interface Pricing {
  inputUsdPerMillion?: number;
  outputUsdPerMillion?: number;
}

export interface ProviderConfig extends Pricing {
  label: string;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
}

export interface CompletionRequest {
  phase: Phase;
  system: string;
  prompt: string;
  signal?: AbortSignal;
  repair?: boolean;
}

export interface Completion {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

export interface Participant extends Pricing {
  label: string;
  aliases?: string[];
  external?: boolean;
  outbound?: boolean;
  plainText?: boolean;
  timeoutMs?: number;
  complete(request: CompletionRequest): Promise<Completion>;
}

export interface StructuredAnswer {
  answer: string;
  claims: string[];
  citations: string[];
  confidence: number | null;
}

export interface AnswerEntry {
  label: string;
  response: string;
  source: "model" | "external";
  value?: StructuredAnswer;
  error?: string;
}

export interface CritiqueEntry {
  reviewer: string;
  value?: StructuredAnswer;
  error?: string;
}

export interface LedgerEntry {
  label: string;
  phase: Phase;
  attempt: 1 | 2;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export type CouncilRun = RunResult;

export interface RunResult {
  title?: string;
  threadId?: string;
  runId: string;
  question: string;
  mode: Mode;
  status: "running" | "completed" | "cancelled";
  createdAt: string;
  limits: Limits;
  budgetExceeded: boolean;
  answers: AnswerEntry[];
  critiques: CritiqueEntry[];
  synthesis: StructuredAnswer | null;
  comparison: AnswerEntry[];
  ledger: LedgerEntry[];
  totals: { totalTokens: number; costUsd: number };
}

export type CouncilEvent =
  | { type: "run.started"; runId: string; mode: Mode }
  | { type: "phase.started"; runId: string; phase: Phase }
  | { type: "security.warning"; runId: string; phase: Phase; label: string; findings: string[] }
  | { type: "participant.finished"; runId: string; phase: Phase; label: string; success: boolean }
  | { type: "budget.exceeded"; runId: string; totals: RunResult["totals"] }
  | { type: "run.finished"; runId: string; result: RunResult };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
