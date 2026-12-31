// Core types for the eval harness.
//
// The mental model: an LLM feature is non-deterministic, so a single
// exact-match assertion is the wrong tool. Instead each golden case carries
// (a) deterministic grounding checks that must ALWAYS hold, and (b) rubric
// criteria a judge scores 1-5. We run every case N times and gate on
// aggregate statistics, not on any single sample.

export interface GoldenCase {
  id: string;
  category: "grounding" | "refusal" | "tone" | "format";
  /** The user message sent to the system under test. */
  input: string;
  /** Facts the answer must contain (case-insensitive substring). */
  mustInclude?: string[];
  /** Claims the answer must never make — hallucination tripwires. */
  mustNotInclude?: string[];
  /** Rubric criteria for the LLM-as-judge, each scored 1-5. */
  rubric: string[];
  /** Why this case exists. Written for the next engineer, not the machine. */
  rationale: string;
}

export interface JudgeVerdict {
  /** One 1-5 score per rubric criterion, in order. */
  scores: number[];
  reasoning: string;
}

export interface CaseRun {
  output: string;
  deterministic: { check: string; passed: boolean }[];
  verdict: JudgeVerdict;
  /** Mean rubric score for this single run, 1-5. */
  meanScore: number;
  passed: boolean;
}

export interface CaseResult {
  case: GoldenCase;
  runs: CaseRun[];
  /** Fraction of runs that passed every deterministic check + score floor. */
  passRate: number;
  meanScore: number;
  /** Std-dev of meanScore across runs — response stability. Lower is better. */
  scoreStdDev: number;
}

export interface EvalReport {
  provider: string;
  runsPerCase: number;
  startedAt: string;
  cases: CaseResult[];
  overall: {
    meanScore: number;
    passRate: number;
    deterministicFailures: number;
  };
  gate: { passed: boolean; failures: string[] };
}

export interface Provider {
  name: string;
  /** The system under test: answer a user message. */
  respond(systemPrompt: string, userMessage: string): Promise<string>;
  /** The judge: score an answer against rubric criteria. */
  judge(c: GoldenCase, output: string): Promise<JudgeVerdict>;
}
