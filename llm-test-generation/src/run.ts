// CLI: run the generation loop over every flow in the fixture, write kept
// tests to generated/, and print the keep/prune report.
//
//   node src/run.ts                                  mock generator, offline
//   GEN_PROVIDER=llm OPENAI_API_KEY=... node src/run.ts

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { llmGenerator, mockGenerator, simulatedRunner } from "./generators.ts";
import { generateForFlow } from "./loop.ts";
import type { PageFixture } from "./types.ts";

const fixture = JSON.parse(
  await readFile(new URL("../fixtures/login-page.json", import.meta.url), "utf8"),
) as PageFixture;

const generator = process.env.GEN_PROVIDER === "llm" ? llmGenerator : mockGenerator;
console.log(`Generating tests for "${fixture.page}" via ${generator.name} generator...\n`);

await mkdir(new URL("../generated", import.meta.url), { recursive: true });
const kept: string[] = [];

for (const flow of fixture.flows) {
  const outcome = await generateForFlow(fixture, flow, generator, simulatedRunner);
  const mark = outcome.status === "kept" ? "KEPT  " : "PRUNED";
  console.log(`${mark}  ${flow}  (${outcome.attempts} attempt${outcome.attempts > 1 ? "s" : ""})`);
  for (const h of outcome.history) {
    for (const issue of h.issues) {
      console.log(`         attempt ${h.attempt}: [${issue.rule}] ${issue.detail}`);
    }
    if (h.runError) console.log(`         attempt ${h.attempt}: [execution] ${h.runError}`);
  }
  if (outcome.status === "kept" && outcome.finalCode) {
    kept.push(outcome.finalCode.replace(/^import.*$/m, "").trim());
  }
}

const spec = `import { test, expect } from "@playwright/test";\n\n${kept.join("\n\n")}\n`;
await writeFile(new URL("../generated/login.generated.spec.ts", import.meta.url), spec);
console.log(
  `\n${kept.length}/${fixture.flows.length} tests kept -> generated/login.generated.spec.ts`,
);
