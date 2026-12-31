// CLI entry point.
//
//   node src/run.ts            run evals, write reports, print summary
//   node src/run.ts --ci       same, but exit 1 if the gate fails (for CI)
//   RUNS=5 node src/run.ts     runs per case (default 3)
//
// Provider selection is via EVAL_PROVIDER (mock | openai | anthropic).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { getProvider } from "./providers.ts";
import { renderMarkdown } from "./report.ts";
import { runEval } from "./runner.ts";
import type { GoldenCase } from "./types.ts";

const ci = process.argv.includes("--ci");
const runsPerCase = Number(process.env.RUNS ?? 3);

const cases = JSON.parse(
  await readFile(new URL("../data/golden.json", import.meta.url), "utf8"),
) as GoldenCase[];

const provider = getProvider();
console.log(`Running ${cases.length} cases x ${runsPerCase} runs via ${provider.name}...`);

const report = await runEval(provider, cases, runsPerCase);

await mkdir(new URL("../reports", import.meta.url), { recursive: true });
const stamp = report.startedAt.replace(/[:.]/g, "-");
await writeFile(
  new URL(`../reports/eval-${stamp}.md`, import.meta.url),
  renderMarkdown(report),
);
await writeFile(
  new URL(`../reports/eval-${stamp}.json`, import.meta.url),
  JSON.stringify(report, null, 2),
);

for (const r of report.cases) {
  console.log(
    `  ${r.passRate === 1 ? "PASS" : "FAIL"}  ${r.case.id.padEnd(26)} ` +
      `pass ${(r.passRate * 100).toFixed(0)}%  mean ${r.meanScore.toFixed(2)}  σ ${r.scoreStdDev.toFixed(2)}`,
  );
}
console.log(
  `\nOverall: mean ${report.overall.meanScore.toFixed(2)}/5, ` +
    `pass rate ${(report.overall.passRate * 100).toFixed(0)}%, ` +
    `deterministic failures ${report.overall.deterministicFailures}`,
);
console.log(`Gate: ${report.gate.passed ? "PASS" : `FAIL — ${report.gate.failures.join("; ")}`}`);
console.log(`Reports written to reports/eval-${stamp}.{md,json}`);

if (ci && !report.gate.passed) process.exit(1);
