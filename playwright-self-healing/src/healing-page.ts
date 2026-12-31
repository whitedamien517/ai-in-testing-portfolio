// The self-healing wrapper.
//
// Usage mirrors Playwright, with one addition: every locator carries an
// `intent` — what the test means, in words. Intent is what makes healing
// possible and auditable. A bare selector that breaks tells you nothing;
// "the Sign in button in the header" tells the proposer what to look for
// and tells the guardrail what identity to preserve.

import { heuristicProposer, similarity } from "./proposers.ts";
import type { HealRecord, LocatorProposer, PageLike } from "./types.ts";

export const GUARDRAILS = {
  /** Minimum proposer confidence to auto-accept a heal. */
  minConfidence: 0.6,
  /**
   * Minimum identity similarity between intent and healed element.
   * Below this, the healed element is probably a DIFFERENT element and
   * auto-healing would mask a regression — flag for human review instead.
   */
  minIdentitySimilarity: 0.34,
};

export class HealFlaggedError extends Error {
  record: HealRecord;
  constructor(record: HealRecord) {
    super(
      `Locator heal flagged for review: "${record.intent}" (${record.originalSelector}) — ` +
        (record.proposal
          ? `best candidate ${record.proposal.selector} at confidence ${record.proposal.confidence.toFixed(2)}, ` +
            `identity similarity ${(record.identitySimilarity ?? 0).toFixed(2)}. ` +
            `Refusing to auto-heal: this may mask a real regression.`
          : `no candidate element found.`),
    );
    this.record = record;
  }
}

export class HealingPage {
  readonly healLog: HealRecord[] = [];
  private page: PageLike;
  private proposer: LocatorProposer;

  constructor(page: PageLike, proposer: LocatorProposer = heuristicProposer) {
    this.page = page;
    this.proposer = proposer;
  }

  private async resolve(
    selector: string,
    intent: string,
    action: HealRecord["action"],
    act: (sel: string) => Promise<void>,
  ): Promise<void> {
    try {
      await act(selector);
      return;
    } catch {
      // Original selector failed — attempt a heal.
    }
    const snapshot = await this.page.snapshot();
    const proposal = await this.proposer.propose(intent, selector, snapshot);
    const record: HealRecord = {
      originalSelector: selector,
      intent,
      action,
      outcome: "no-candidate",
      proposal: proposal ?? undefined,
      at: new Date().toISOString(),
    };

    if (proposal) {
      const healed = snapshot.find((el) => el.selector === proposal.selector);
      const identity = healed
        ? Math.max(similarity(intent, healed.name), similarity(intent, healed.text))
        : 0;
      record.identitySimilarity = identity;
      const safe =
        proposal.confidence >= GUARDRAILS.minConfidence &&
        identity >= GUARDRAILS.minIdentitySimilarity;
      record.outcome = safe ? "healed" : "flagged-for-review";
      this.healLog.push(record);
      if (!safe) throw new HealFlaggedError(record);
      await act(proposal.selector);
      return;
    }

    this.healLog.push(record);
    throw new HealFlaggedError(record);
  }

  click(selector: string, intent: string): Promise<void> {
    return this.resolve(selector, intent, "click", (sel) => this.page.click(sel));
  }

  fill(selector: string, intent: string, value: string): Promise<void> {
    return this.resolve(selector, intent, "fill", (sel) => this.page.fill(sel, value));
  }

  async assertText(selector: string, intent: string, expected: string): Promise<void> {
    // Assertions get the strictest treatment: healing an assertion target
    // is where masking happens, so the same guardrails apply and a flagged
    // heal fails the test rather than quietly asserting on something else.
    let actual: string | null = null;
    await this.resolve(selector, intent, "assertText", async (sel) => {
      actual = await this.page.textContent(sel);
      if (actual === null) throw new Error(`No element for ${sel}`);
    });
    if (!(actual ?? "").includes(expected)) {
      throw new Error(
        `Assertion failed for "${intent}": expected text to include "${expected}", got "${actual}"`,
      );
    }
  }

  /** Markdown heal report — attach to CI artifacts / PR comments. */
  report(): string {
    if (!this.healLog.length) return "No locator heals were needed.";
    const lines = [
      `| Intent | Original selector | Outcome | Healed to | Confidence | Identity |`,
      `|---|---|---|---|---|---|`,
    ];
    for (const r of this.healLog) {
      lines.push(
        `| ${r.intent} | \`${r.originalSelector}\` | ${r.outcome} | ` +
          `${r.proposal ? `\`${r.proposal.selector}\`` : "—"} | ` +
          `${r.proposal ? r.proposal.confidence.toFixed(2) : "—"} | ` +
          `${r.identitySimilarity !== undefined ? r.identitySimilarity.toFixed(2) : "—"} |`,
      );
    }
    return lines.join("\n");
  }
}
