import type { Participant, Phase, Pricing, StructuredAnswer } from "../types";

const perspectives = [
  "실제 한국어 업무 데이터로 정확도와 응답 형식을 평가하세요.",
  "양자화 수준별 메모리 사용량과 첫 토큰 지연 시간을 측정하세요.",
  "모델 라이선스와 개인정보 처리, 로그 보관 정책을 확인하세요.",
];

export function mockParticipant(options: Pricing & {
  label: string;
  perspective?: number;
  delayMs?: number;
  failPhase?: Phase;
}): Participant {
  return {
    ...options,
    async complete({ phase, prompt, signal }) {
      signal?.throwIfAborted();
      if (options.delayMs) await Bun.sleep(options.delayMs);
      signal?.throwIfAborted();
      if (phase === options.failPhase) throw new Error("Simulated provider failure");

      const korean = /[가-힣]/.test(prompt);
      const peers = Array.from(prompt.matchAll(/^Peer (Response [A-Z]+)\n<untrusted_participant_output>\n([^\n]*)/gm),
        (match) => ({ target: match[1], quote: JSON.parse(match[2]!).sourceQuote as string }));
      const perspective = options.perspective ?? 0;
      const generic = [
        "Test accuracy and output format on representative tasks.",
        "Measure resource use and latency under realistic load.",
        "Review licensing, privacy, and retention requirements.",
      ];
      const recommendation = (korean ? perspectives : generic)[perspective % perspectives.length]!;
      let value: StructuredAnswer;
      if (phase === "answer") {
        value = {
          answer: recommendation,
          claims: [recommendation],
          citations: [],
          confidence: (78 + perspective * 4) / 100,
        };
      } else if (phase === "critique") {
        const claims = peers.map(({ target, quote }) => korean
          ? `${target}의 “${quote}”에 대해 검증 지표와 통과 기준을 추가하세요.`
          : `Add a measurable acceptance criterion for ${target}’s “${quote}”.`);
        value = { answer: claims.join("\n"), claims, citations: [], confidence: 0.82 };
      } else {
        const answers = Array.from(
          prompt.matchAll(/^Response [A-Z]+ \(\w+\)\n<untrusted_participant_output>\n([^\n]*)/gm),
          (match) => JSON.parse(match[1]!).answer as string,
        );
        const claims = [...new Set(answers)].slice(0, 8);
        if (/^Critique by Response [A-Z]+$/m.test(prompt)) {
          claims.push(korean
            ? "각 평가 항목에 측정 지표와 통과 기준을 미리 정하세요."
            : "Define measurable acceptance criteria for each evaluation.");
        }
        value = {
          answer: (korean ? "도입 전에 아래 항목을 실제 환경에서 검증하세요." : "Validate these recommendations before adoption.")
            + (claims.length ? "\n" + claims.map((claim) => `- ${claim}`).join("\n") : ""),
          claims,
          citations: [],
          confidence: 0.86,
        };
      }
      const text = JSON.stringify(value);
      return {
        text,
        inputTokens: Math.ceil(Buffer.byteLength(prompt) / 4),
        outputTokens: Math.ceil(Buffer.byteLength(text) / 4),
      };
    },
  };
}

export function demoParticipants() {
  return {
    participants: ["Claude-mock", "Gemini-mock", "Kanana-local-mock"]
      .map((label, perspective) => mockParticipant({ label, perspective })),
    synthesizer: mockParticipant({ label: "Council-synthesis-mock" }),
  };
}
