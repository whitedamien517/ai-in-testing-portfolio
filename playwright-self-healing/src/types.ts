// Types for the self-healing locator wrapper.
//
// The wrapper talks to a minimal Page/Locator interface shaped like
// Playwright's API, so the same healing logic runs against a real Playwright
// page in production and a fake page in the offline demo/tests.
//
// The core idea, and the guardrail that makes it trustworthy:
//   A heal is only auto-accepted when the replacement element is plausibly
//   THE SAME element the test meant (same role, similar accessible name,
//   similar context). If the best candidate is a different element — the
//   thing the test asserted on is gone and something else took its place —
//   auto-healing would mask a real regression. Those heals are flagged for
//   human review and the test fails loudly instead.

export interface ElementSnapshot {
  role: string;
  name: string;
  text: string;
  testId?: string;
  /** CSS-ish selector that uniquely identifies this element right now. */
  selector: string;
  /** Nearby context: ancestor landmarks / sibling labels. */
  context: string;
}

export interface PageLike {
  /** All interactive/visible elements, accessibility-tree style. */
  snapshot(): Promise<ElementSnapshot[]>;
  click(selector: string): Promise<void>;
  fill(selector: string, value: string): Promise<void>;
  textContent(selector: string): Promise<string | null>;
}

export interface HealProposal {
  selector: string;
  /** 0-1. How confident the proposer is this is the same element. */
  confidence: number;
  reasoning: string;
}

export interface HealRecord {
  originalSelector: string;
  intent: string;
  action: "click" | "fill" | "assertText";
  outcome: "healed" | "flagged-for-review" | "no-candidate";
  proposal?: HealProposal;
  /** Similarity between intended element identity and healed element. */
  identitySimilarity?: number;
  at: string;
}

export interface LocatorProposer {
  name: string;
  propose(
    intent: string,
    originalSelector: string,
    snapshot: ElementSnapshot[],
  ): Promise<HealProposal | null>;
}
