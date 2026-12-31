# LLM Test-Generation Loop

Generate Playwright tests from a page snapshot — then run every generated
test through **run-repair-prune** before it earns a place in the suite.
Generation is the easy part; the loop is the product.

## Run it

Zero dependencies, Node ≥ 22.6.

```bash
node src/run.ts                                    # mock generator, offline
GEN_PROVIDER=llm OPENAI_API_KEY=... node src/run.ts
GEN_PROVIDER=llm ANTHROPIC_API_KEY=... node src/run.ts
```

Kept tests land in `generated/login.generated.spec.ts`, with a keep/prune
report showing exactly what was wrong with each first draft.

## The loop

For each flow in the fixture (`fixtures/login-page.json` — an
accessibility-snapshot-style page description plus the flows to cover):

1. **Generate** a test from the snapshot.
2. **Static quality checks** (`src/quality.ts`) — the cheap filter:
   - must contain an `expect()` (a test with no assertions is a script);
   - no hard waits (`waitForTimeout` hides flakiness);
   - selectors grounded in the snapshot — invented test-ids/role names are
     rejected before execution, because they're the #1 LLM failure mode;
   - no brittle CSS chains; must visit the real URL.
3. **Execute** — in production, `npx playwright test` in a subprocess; the
   offline demo uses a simulated runner encoding known app behavior.
4. **Repair or prune** — failures go back to the model as specific,
   mechanical feedback (rule + detail + run error). After 3 attempts the
   test is pruned and reported, not merged on life support.

The mock generator's first drafts contain the classic failure modes on
purpose — an invented `login-button` test-id, a `waitForTimeout(2000)`, a
test with no assertions — so the repair path is exercised deterministically
offline. Watch attempt 1 fail checks and attempt 2 pass.

## Why it's built this way

- **Grounded generation.** The model only sees elements that exist, and
  the checker verifies it only used those. Hallucinated selectors die in
  static analysis, not in a 30-second browser timeout.
- **Specific feedback, not vibes.** "Make it better" produces vague
  repairs. `[grounded-selectors] getByTestId('login-button') does not
  exist in the page snapshot` produces a fix.
- **Repair budget as guardrail.** Without a cap, the loop burns tokens
  polishing a test that should have been pruned. Prune rate is a metric:
  if it climbs, the prompt, fixture, or model changed for the worse.
- **Kept ≠ trusted.** Generated tests still get human review in the PR.
  The loop's job is to make sure reviewers only see tests that run, assert
  something, and follow house rules.

## Roadmap

- Real runner: spawn `npx playwright test` per candidate, feed the actual
  error + trace summary back as repair feedback.
- Mutation check: a kept test must FAIL against a deliberately broken app
  (e.g. error alert suppressed). Tests that pass against broken behavior
  are worse than no tests.
- Coverage accounting: which flows/elements have kept tests, which were
  pruned and why — the prune report is a backlog, not a trash can.
- Snapshot from a live page via Playwright's accessibility tree, so
  fixtures never drift from the real DOM.
- Dedupe against the existing suite before generating (embedding
  similarity on flow descriptions) to avoid near-duplicate tests.
