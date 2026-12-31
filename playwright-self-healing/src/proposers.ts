// Locator proposers: given the test's intent and a snapshot of what's
// actually on the page, propose a replacement selector.
//
// - heuristic: offline, deterministic. Scores candidates by role/name/text
//   similarity to the intent. This is the baseline any LLM proposer must beat.
// - llm: sends the accessibility snapshot to a model (OpenAI/Anthropic via
//   env key) and asks for a selector + confidence. Better at semantic
//   renames ("Sign in" -> "Log in to your account"), worse at being free.
//
// Either way, the wrapper — not the proposer — decides whether a heal is
// safe to auto-accept. Proposers propose; guardrails dispose.

import type { ElementSnapshot, HealProposal, LocatorProposer } from "./types.ts";

const STOPWORDS = new Set(["the", "a", "an", "in", "on", "of", "button", "link", "field", "input"]);
const SYNONYMS: Record<string, string> = {
  sign: "log", login: "log", signin: "log", logout: "log",
  checkout: "checkout", buy: "checkout", purchase: "checkout",
  search: "search", find: "search",
  cart: "cart", basket: "cart", bag: "cart",
};

function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((t) => t && !STOPWORDS.has(t))
      .map((t) => SYNONYMS[t] ?? t),
  );
}

export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  const overlap = [...ta].filter((t) => tb.has(t)).length;
  return overlap / Math.max(ta.size, tb.size);
}

export const heuristicProposer: LocatorProposer = {
  name: "heuristic",
  async propose(intent, _originalSelector, snapshot) {
    let best: { el: ElementSnapshot; score: number } | null = null;
    for (const el of snapshot) {
      const nameScore = Math.max(
        similarity(intent, el.name),
        similarity(intent, el.text),
        el.testId ? similarity(intent, el.testId.replace(/[-_]/g, " ")) : 0,
      );
      // Context agreement (header/nav/footer/form) is weak evidence alone
      // but breaks ties between same-named elements in different regions.
      const contextBonus = similarity(intent, el.context) > 0 ? 0.15 : 0;
      const score = Math.min(1, nameScore + contextBonus);
      if (!best || score > best.score) best = { el, score };
    }
    if (!best || best.score === 0) return null;
    return {
      selector: best.el.selector,
      confidence: best.score,
      reasoning: `Best name/text match: role=${best.el.role} name="${best.el.name}" (similarity ${best.score.toFixed(2)})`,
    };
  },
};

const LLM_SYSTEM = `You repair broken Playwright locators. Given the test's intent,
the original selector, and a snapshot of elements currently on the page, pick
the element that is most plausibly THE SAME element the test meant.
Respond with JSON only:
{"selector": "<selector from the snapshot>", "confidence": <0-1>, "reasoning": "<one sentence>"}
If no element plausibly matches, respond {"selector": null, "confidence": 0, "reasoning": "..."}.`;

async function chat(system: string, user: string): Promise<string> {
  if (process.env.OPENAI_API_KEY) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
    return ((await res.json()) as any).choices[0].message.content;
  }
  if (process.env.ANTHROPIC_API_KEY) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5",
        max_tokens: 512,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
    return ((await res.json()) as any).content[0].text;
  }
  throw new Error("Set OPENAI_API_KEY or ANTHROPIC_API_KEY for the LLM proposer");
}

export const llmProposer: LocatorProposer = {
  name: "llm",
  async propose(intent, originalSelector, snapshot) {
    const user = [
      `Test intent: ${intent}`,
      `Original (broken) selector: ${originalSelector}`,
      `Elements on page:`,
      ...snapshot.map(
        (el) =>
          `- selector=${el.selector} role=${el.role} name="${el.name}" text="${el.text}" context="${el.context}"`,
      ),
    ].join("\n");
    const text = await chat(LLM_SYSTEM, user);
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as HealProposal & { selector: string | null };
    if (!parsed.selector) return null;
    // Never trust a selector the model invented — it must exist in the snapshot.
    if (!snapshot.some((el) => el.selector === parsed.selector)) return null;
    return {
      selector: parsed.selector,
      confidence: Math.min(1, Math.max(0, parsed.confidence)),
      reasoning: parsed.reasoning,
    };
  },
};
