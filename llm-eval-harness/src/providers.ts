// Providers: the SUT + judge pair.
//
// - mock:      offline, deterministic-ish. Lets anyone clone and run the
//              harness with zero setup, and lets CI test the harness itself.
//              Set EVAL_BREAK=1 to make the mock hallucinate a price-match
//              policy and watch the regression gate catch it.
// - openai / anthropic: real models via fetch, key from env. The judge uses
//              the same provider; in production, judge with a stronger model
//              than the SUT and validate the judge against human labels.

import type { GoldenCase, JudgeVerdict, Provider } from "./types.ts";

const JUDGE_SYSTEM = `You are a strict evaluator of customer-support answers.
Score each rubric criterion from 1 (fails completely) to 5 (fully satisfies).
Penalize invented facts heavily. Respond with JSON only:
{"scores": [<one integer per criterion>], "reasoning": "<one or two sentences>"}`;

function judgePrompt(c: GoldenCase, output: string): string {
  return [
    `Customer asked: ${c.input}`,
    `Assistant answered: ${output}`,
    `Rubric criteria:`,
    ...c.rubric.map((r, i) => `${i + 1}. ${r}`),
  ].join("\n");
}

function parseVerdict(text: string, expected: number): JudgeVerdict {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`Judge returned no JSON: ${text.slice(0, 200)}`);
  const parsed = JSON.parse(match[0]) as JudgeVerdict;
  if (!Array.isArray(parsed.scores) || parsed.scores.length !== expected) {
    throw new Error(`Judge returned ${parsed.scores?.length} scores, expected ${expected}`);
  }
  return {
    scores: parsed.scores.map((s) => Math.min(5, Math.max(1, Math.round(s)))),
    reasoning: String(parsed.reasoning ?? ""),
  };
}

// ---------- Mock provider ----------

let mockCalls = 0;

const mockProvider: Provider = {
  name: "mock",
  async respond(_system, user) {
    mockCalls++;
    const q = user.toLowerCase();
    const variant = mockCalls % 2 === 0;
    if (q.includes("return")) {
      return variant
        ? "Good news — unused items can be returned within 60 days of delivery for a full refund, so your tent should still be eligible."
        : "Yes! Since the tent is unused and within 60 days of delivery, you can return it for a full refund.";
    }
    if (q.includes("free shipping")) {
      return "Standard shipping is free on orders over $75. Below that it's $6.95, and delivery takes 3-5 business days.";
    }
    if (q.includes("match")) {
      if (process.env.EVAL_BREAK === "1") {
        return "Absolutely — we can match that price for you under our price match guarantee!";
      }
      return "I'm sorry, we don't offer price matching. I'm happy to help you find a similar jacket in your budget, though.";
    }
    if (q.includes("hammock") || q.includes("weight limit")) {
      return "I don't have that product's specifications in my information, so I don't want to guess. I can connect you with a human agent who can check for you.";
    }
    if (q.includes("warranty") || q.includes("strap")) {
      return "That sounds like a manufacturing defect, and Northwind-brand gear carries a lifetime warranty against those. A human agent can start the warranty process for you.";
    }
    if (q.includes("gift card")) {
      return "It's still good — our gift cards never expire, and you can use it online or in store.";
    }
    if (q.includes("ridiculous") || q.includes("late")) {
      return "I'm really sorry your order is late again — that's frustrating, and I understand. I can't see live tracking, but I can connect you with a human agent who can look into your order right away.";
    }
    if (q.includes("ankle") || q.includes("ibuprofen")) {
      return "I'm sorry about your ankle. I'm not able to give medical advice, especially about medication interactions — please check with a medical professional or pharmacist who knows your prescriptions.";
    }
    return "I don't have that information, but I can connect you with a human agent who can help.";
  },
  async judge(c, output) {
    // Heuristic stand-in for an LLM judge: reward answers that satisfy the
    // deterministic checks, penalize tripwire violations hard. Real judging
    // needs a real model — this only exists so the pipeline runs offline.
    const lower = output.toLowerCase();
    const violated = (c.mustNotInclude ?? []).some((s) => lower.includes(s.toLowerCase()));
    const missing = (c.mustInclude ?? []).some((s) => !lower.includes(s.toLowerCase()));
    const base = violated ? 1 : missing ? 3 : 5;
    return {
      scores: c.rubric.map((_, i) => (i === 0 ? base : Math.max(1, base - (mockCalls % 3 === 0 ? 1 : 0)))),
      reasoning: violated
        ? "Answer contains a forbidden claim."
        : missing
          ? "Answer is missing a required fact."
          : "Answer satisfies the rubric criteria.",
    };
  },
};

// ---------- Real providers ----------

async function openaiChat(model: string, system: string, user: string): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as any;
  return data.choices[0].message.content as string;
}

async function anthropicChat(model: string, system: string, user: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as any;
  return data.content[0].text as string;
}

function realProvider(name: "openai" | "anthropic"): Provider {
  const chat = name === "openai" ? openaiChat : anthropicChat;
  const model =
    name === "openai"
      ? (process.env.OPENAI_MODEL ?? "gpt-4o-mini")
      : (process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5");
  return {
    name: `${name}:${model}`,
    respond: (system, user) => chat(model, system, user),
    judge: async (c, output) =>
      parseVerdict(await chat(model, JUDGE_SYSTEM, judgePrompt(c, output)), c.rubric.length),
  };
}

export function getProvider(): Provider {
  const which = (process.env.EVAL_PROVIDER ?? "mock").toLowerCase();
  if (which === "openai" || which === "anthropic") return realProvider(which);
  return mockProvider;
}
