# AI-in-Testing Projects

Personal / open-source projects by Damien White, a QA/SDET engineer with 10+ years in test automation (Playwright, Cypress, Selenium, Postman; JavaScript/TypeScript). These explore where AI-assisted testing genuinely pays off — and where it adds noise or false confidence. Each project runs offline with zero dependencies (Node ≥ 22.6) and can optionally call a real model via API key.

## 1. LLM Evaluation Harness — `llm-eval-harness/`

Evaluation harness for LLM-powered features: a golden dataset with per-case rationale, deterministic grounding checks (required facts / hallucination tripwires), LLM-as-judge rubric scoring with reasoning, and multi-run stability statistics (pass rate, mean score, σ). A CI regression gate fails the build on any deterministic grounding/refusal failure — zero tolerance for hallucinated policy claims.

```bash
cd llm-eval-harness && node src/run.ts          # clean run, passes the gate
EVAL_BREAK=1 node src/run.ts --ci               # injects a hallucination; gate fails, exit 1
```

## 2. Self-Healing Playwright Locator Wrapper — `playwright-self-healing/`

Intent-based locators ("Sign in button in the header") with heuristic and LLM proposers that repair broken selectors from accessibility-tree snapshots. Guardrails separate harmless UI drift (auto-heal + log) from regression masking (refuse the heal, fail loudly for human review) using proposer confidence and element-identity similarity thresholds.

```bash
cd playwright-self-healing && node src/demo.ts   # renamed button heals; removed button refuses
```

## 3. LLM Test-Generation Loop — `llm-test-generation/`

Generate → static quality checks → execute → repair/prune pipeline for LLM-generated Playwright tests. Static checks reject invented selectors (grounded against the page snapshot), hard waits, assertion-free tests, and brittle CSS before execution; specific mechanical feedback drives repair rounds within a hard attempt budget. Only tests that pass and actually assert something survive.

```bash
cd llm-test-generation && node src/run.ts        # 4/4 flows kept, three after one repair round
```

## The judgment behind these

AI-assisted testing earns its keep in triage, generation *with validation*, and absorbing harmless UI drift. It disappoints when it masks regressions, invents selectors or facts, or produces tests that assert nothing while looking green. Every project here is built around that line: the model proposes, deterministic checks and guardrails dispose.
