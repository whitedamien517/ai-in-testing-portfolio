// Types for the test-generation loop.
//
// The loop is the product, not the generation. Any LLM can emit plausible
// Playwright code; most of it is subtly wrong — invented selectors, missing
// assertions, hard waits, tests that pass against a broken app. So every
// generated test must survive three filters:
//   1. Static quality checks (assertions present, no hard waits, selectors
//      grounded in the snapshot — nothing invented).
//   2. Execution (it must actually pass against the app).
//   3. Repair budget (failures go back to the model with the error; after
//      N attempts the test is pruned, not kept on life support).

export interface PageFixture {
  page: string;
  url: string;
  elements: { role: string; name: string; testId?: string; selector: string }[];
  flows: string[];
}

export interface GeneratedTest {
  flow: string;
  code: string;
}

export interface QualityIssue {
  rule: string;
  detail: string;
}

export interface TestOutcome {
  flow: string;
  status: "kept" | "pruned";
  attempts: number;
  finalCode?: string;
  history: { attempt: number; issues: QualityIssue[]; runError?: string }[];
}

export interface Generator {
  name: string;
  generate(fixture: PageFixture, flow: string): Promise<string>;
  repair(fixture: PageFixture, flow: string, code: string, feedback: string): Promise<string>;
}

export interface TestRunner {
  name: string;
  /** Returns null on pass, or the failure message. */
  run(code: string): Promise<string | null>;
}
