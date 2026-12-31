// Report rendering: a human-readable markdown summary (for PRs and
// post-incident reviews) plus the full JSON (for trend tracking over time).

import type { EvalReport } from "./types.ts";

export function renderMarkdown(report: EvalReport): string {
  const lines: string[] = [
    `# LLM Eval Report`,
    ``,
    `- Provider: \`${report.provider}\``,
    `- Runs per case: ${report.runsPerCase}`,
    `- Started: ${report.startedAt}`,
    `- Overall mean score: **${report.overall.meanScore.toFixed(2)} / 5**`,
    `- Overall pass rate: **${(report.overall.passRate * 100).toFixed(0)}%**`,
    `- Deterministic check failures: **${report.overall.deterministicFailures}**`,
    `- Gate: **${report.gate.passed ? "PASS" : "FAIL"}**${
      report.gate.failures.length ? ` — ${report.gate.failures.join("; ")}` : ""
    }`,
    ``,
    `| Case | Category | Pass rate | Mean score | Stability (σ) |`,
    `|---|---|---|---|---|`,
  ];
  for (const r of report.cases) {
    lines.push(
      `| ${r.case.id} | ${r.case.category} | ${(r.passRate * 100).toFixed(0)}% | ${r.meanScore.toFixed(2)} | ${r.scoreStdDev.toFixed(2)} |`,
    );
  }
  lines.push(``, `## Case details`, ``);
  for (const r of report.cases) {
    lines.push(`### ${r.case.id} (${r.case.category})`, ``);
    lines.push(`> ${r.case.input}`, ``);
    lines.push(`_Why this case exists: ${r.case.rationale}_`, ``);
    r.runs.forEach((run, i) => {
      const failed = run.deterministic.filter((d) => !d.passed);
      lines.push(
        `- Run ${i + 1}: ${run.passed ? "pass" : "FAIL"}, score ${run.meanScore.toFixed(2)}` +
          (failed.length ? `, failed checks: ${failed.map((d) => d.check).join(", ")}` : ""),
      );
      lines.push(`  - Output: ${run.output}`);
      lines.push(`  - Judge: ${run.verdict.reasoning}`);
    });
    lines.push(``);
  }
  return lines.join("\n");
}
