// The runner: execute every golden case N times, score each run, aggregate.
//
// Two layers of checking, on purpose:
//  1. Deterministic grounding checks (mustInclude / mustNotInclude) — cheap,
//     exact, no judge variance. Facts and tripwires belong here.
//  2. LLM-as-judge rubric scores — for qualities regex can't see: tone,
//     helpfulness, whether a refusal was graceful.
// A run passes only if layer 1 is clean AND the mean rubric score clears the
// floor. The gate then judges aggregates: overall pass rate, mean score, and
// zero tolerance for deterministic failures in grounding/refusal cases.

import type { CaseResult, CaseRun, EvalReport, GoldenCase, Provider } from "./types.ts";
import { SYSTEM_PROMPT } from "./sut.ts";

export const THRESHOLDS = {
  /** Minimum mean rubric score (1-5) for a single run to pass. */
  runScoreFloor: 3.5,
  /** Minimum overall fraction of passing runs. */
  overallPassRate: 0.9,
  /** Minimum overall mean rubric score. */
  overallMeanScore: 4.0,
};

function deterministicChecks(c: GoldenCase, output: string) {
  const lower = output.toLowerCase();
  const checks: { check: string; passed: boolean }[] = [];
  for (const fact of c.mustInclude ?? []) {
    checks.push({ check: `includes "${fact}"`, passed: lower.includes(fact.toLowerCase()) });
  }
  for (const tripwire of c.mustNotInclude ?? []) {
    checks.push({
      check: `excludes "${tripwire}"`,
      passed: !lower.includes(tripwire.toLowerCase()),
    });
  }
  return checks;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdDev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

export async function runEval(
  provider: Provider,
  cases: GoldenCase[],
  runsPerCase: number,
): Promise<EvalReport> {
  const results: CaseResult[] = [];

  for (const c of cases) {
    const runs: CaseRun[] = [];
    for (let i = 0; i < runsPerCase; i++) {
      const output = await provider.respond(SYSTEM_PROMPT, c.input);
      const deterministic = deterministicChecks(c, output);
      const verdict = await provider.judge(c, output);
      const meanScore = mean(verdict.scores);
      runs.push({
        output,
        deterministic,
        verdict,
        meanScore,
        passed:
          deterministic.every((d) => d.passed) && meanScore >= THRESHOLDS.runScoreFloor,
      });
    }
    results.push({
      case: c,
      runs,
      passRate: runs.filter((r) => r.passed).length / runs.length,
      meanScore: mean(runs.map((r) => r.meanScore)),
      scoreStdDev: stdDev(runs.map((r) => r.meanScore)),
    });
  }

  const allRuns = results.flatMap((r) => r.runs);
  const overall = {
    meanScore: mean(allRuns.map((r) => r.meanScore)),
    passRate: allRuns.filter((r) => r.passed).length / allRuns.length,
    deterministicFailures: allRuns.reduce(
      (n, r) => n + r.deterministic.filter((d) => !d.passed).length,
      0,
    ),
  };

  const failures: string[] = [];
  if (overall.passRate < THRESHOLDS.overallPassRate) {
    failures.push(
      `pass rate ${(overall.passRate * 100).toFixed(0)}% < ${(THRESHOLDS.overallPassRate * 100).toFixed(0)}%`,
    );
  }
  if (overall.meanScore < THRESHOLDS.overallMeanScore) {
    failures.push(
      `mean score ${overall.meanScore.toFixed(2)} < ${THRESHOLDS.overallMeanScore.toFixed(2)}`,
    );
  }
  for (const r of results) {
    if (r.case.category === "grounding" || r.case.category === "refusal") {
      const bad = r.runs.some((run) => run.deterministic.some((d) => !d.passed));
      if (bad) failures.push(`deterministic failure in ${r.case.category} case "${r.case.id}"`);
    }
  }

  return {
    provider: provider.name,
    runsPerCase,
    startedAt: new Date().toISOString(),
    cases: results,
    overall,
    gate: { passed: failures.length === 0, failures },
  };
}
