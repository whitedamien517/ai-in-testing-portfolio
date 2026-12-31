// Static quality checks — the cheap filter that runs before execution.
//
// These encode the house rules for generated tests. A test that fails here
// never reaches the runner; the issues go back to the model as repair
// feedback. Rules are deliberately opinionated: generated code that needs
// a human to fix its style isn't saving anyone time.

import type { PageFixture, QualityIssue } from "./types.ts";

export function checkQuality(code: string, fixture: PageFixture): QualityIssue[] {
  const issues: QualityIssue[] = [];

  // 1. Must assert something. A test with no expect() is a script, not a test.
  if (!/expect\s*\(/.test(code)) {
    issues.push({ rule: "has-assertions", detail: "No expect() assertion found" });
  }

  // 2. No hard waits. waitForTimeout is how generated tests hide flakiness.
  if (/waitForTimeout|setTimeout|sleep\s*\(/.test(code)) {
    issues.push({
      rule: "no-hard-waits",
      detail: "Hard wait found — use web-first assertions / auto-waiting locators",
    });
  }

  // 3. Selectors must be grounded in the snapshot. Invented test-ids are
  //    the #1 failure mode of LLM-generated tests.
  const knownTestIds = new Set(fixture.elements.map((e) => e.testId).filter(Boolean));
  for (const match of code.matchAll(/getByTestId\(['"]([^'"]+)['"]\)/g)) {
    if (!knownTestIds.has(match[1])) {
      issues.push({
        rule: "grounded-selectors",
        detail: `getByTestId('${match[1]}') does not exist in the page snapshot`,
      });
    }
  }
  const knownNames = new Set(fixture.elements.map((e) => e.name.toLowerCase()));
  for (const match of code.matchAll(/getByRole\(['"][^'"]+['"],\s*\{\s*name:\s*['"]([^'"]+)['"]/g)) {
    if (!knownNames.has(match[1].toLowerCase())) {
      issues.push({
        rule: "grounded-selectors",
        detail: `getByRole name '${match[1]}' does not exist in the page snapshot`,
      });
    }
  }

  // 4. No brittle CSS chains when role/test-id locators exist.
  if (/locator\(['"][^'"]*(nth-child|>\s*div|>\s*span)/.test(code)) {
    issues.push({
      rule: "resilient-locators",
      detail: "Brittle CSS selector — prefer getByRole / getByTestId",
    });
  }

  // 5. Must navigate to the fixture URL (not an invented one).
  if (!code.includes(fixture.url)) {
    issues.push({ rule: "correct-url", detail: `Test never visits ${fixture.url}` });
  }

  return issues;
}
