# Playwright Self-Healing Locator Wrapper

Self-healing locators with a guardrail: heals that absorb harmless UI drift
are auto-accepted and logged; heals that would mask a real regression are
refused and fail the test loudly for human review.

That distinction — *is the replacement plausibly the same element, or a
different element standing where the real one used to be?* — is the whole
product. Naive self-healing (click the closest match, always) turns red
suites green by silently testing the wrong thing.

## Run the demo

Zero dependencies, Node ≥ 22.6.

```bash
node src/demo.ts
```

Scenario 1: a Sign in button renamed to Log in with a new test-id heals
automatically. Scenario 2: a Checkout button that was *removed* refuses to
heal onto "Continue shopping" and fails with a review flag.

## How it works

Every locator carries an **intent** — what the test means, in words:

```ts
await healing.click("[data-testid=sign-in-btn]", "Sign in button in the header");
```

When the selector breaks, the wrapper snapshots the page
(accessibility-tree style: role, accessible name, text, test-id, context),
asks a **proposer** for a replacement, then applies **guardrails** before
accepting:

- proposer confidence ≥ 0.6, and
- identity similarity between intent and healed element ≥ 0.34.

Below either bar, the heal is flagged, logged, and the test fails. Every
heal — accepted or flagged — lands in a Markdown report for CI artifacts or
PR comments, so drift is visible instead of silent.

**Proposers** (`src/proposers.ts`):
- `heuristicProposer` — offline baseline: token similarity with synonyms
  (sign in ≈ log in) and context agreement. Any LLM proposer must beat it.
- `llmProposer` — sends the snapshot to OpenAI/Anthropic (env key) for
  semantic renames. Its answer is validated against the snapshot; invented
  selectors are rejected. Proposers propose; guardrails dispose.

**Real Playwright:** `src/playwright-adapter.ts` wraps a Playwright `Page`
into the same interface the demo's fake page implements, so healing logic is
identical in tests and production. See `examples/example.spec.ts`.

## Design trade-offs worth discussing

- *Intent is a tax on test authors.* One short phrase per locator. In
  exchange, failures become diagnosable and heals become auditable. Worth it
  for critical flows; overkill for throwaway tests.
- *Thresholds are policy, not physics.* 0.6/0.34 are starting points. Tune
  them from the heal log: every flagged heal a human approves is a labeled
  example. Track heal precision like any other classifier.
- *Healing assertions is the dangerous case.* Healing a click target that
  drifted is maintenance; healing an assertion target can erase the exact
  regression the test exists to catch. Same guardrails, no exceptions —
  and arguably assertion heals should always require review.
- *A heal is a bug report.* Auto-accepted heals should file/update a
  locator-debt ticket. If the same selector heals every run, the test —
  or the app — needs a real fix, not a permanent crutch.
- *Snapshot cost.* Full-page snapshots on every failure are fine; on every
  action they're not. Heal on failure only, cache per page state.

## Roadmap

- Persist heal history across runs; auto-suggest selector updates as a PR
  when a heal recurs N times with high confidence.
- Visual identity check (screenshot crop similarity) as a second signal.
- Flakiness correlation: elements that heal often are often the flaky ones.
