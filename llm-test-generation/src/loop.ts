// The loop: generate -> static quality checks -> execute -> repair or prune.
//
// Feedback is specific and mechanical (rule name + detail + run error),
// because vague feedback ("make it better") produces vague repairs. The
// repair budget is the guardrail against sunk cost: a test that can't pass
// in N attempts is pruned and reported, not merged and fixed by hand later.

import { checkQuality } from "./quality.ts";
import type { Generator, PageFixture, TestOutcome, TestRunner } from "./types.ts";

export const MAX_ATTEMPTS = 3;

export async function generateForFlow(
  fixture: PageFixture,
  flow: string,
  generator: Generator,
  runner: TestRunner,
): Promise<TestOutcome> {
  const history: TestOutcome["history"] = [];
  let code = await generator.generate(fixture, flow);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const issues = checkQuality(code, fixture);
    let runError: string | undefined;

    if (issues.length === 0) {
      runError = (await runner.run(code)) ?? undefined;
    }
    history.push({ attempt, issues, runError });

    if (issues.length === 0 && !runError) {
      return { flow, status: "kept", attempts: attempt, finalCode: code, history };
    }
    if (attempt === MAX_ATTEMPTS) break;

    const feedback = [
      ...issues.map((i) => `[${i.rule}] ${i.detail}`),
      ...(runError ? [`[execution] ${runError}`] : []),
    ].join("\n");
    code = await generator.repair(fixture, flow, code, feedback);
  }

  return { flow, status: "pruned", attempts: MAX_ATTEMPTS, history };
}
