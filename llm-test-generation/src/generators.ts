// Generators and runners.
//
// - mockGenerator: offline. Emits first drafts with the classic LLM failure
//   modes baked in (invented test-id, hard wait, missing assertion) so the
//   loop's repair path is exercised deterministically. Repairs fix what the
//   feedback names — like a real model usually does, and sometimes doesn't.
// - llmGenerator: real model via OpenAI/Anthropic env key, prompted with the
//   snapshot and house rules.
// - simulatedRunner: offline stand-in that "executes" by checking the test
//   against known app behavior. In production this is `npx playwright test`
//   in a subprocess; the loop doesn't care which.

import type { Generator, PageFixture, TestRunner } from "./types.ts";

const HEADER = `import { test, expect } from "@playwright/test";\n`;

const MOCK_DRAFTS: Record<string, string> = {
  "valid login reaches the welcome banner": `${HEADER}
test("valid login reaches the welcome banner", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("email").fill("user@example.com");
  await page.getByTestId("password").fill("hunter2");
  await page.getByTestId("login-button").click();
  await expect(page.getByTestId("welcome-banner")).toBeVisible();
});`,
  "invalid password shows an error alert": `${HEADER}
test("invalid password shows an error alert", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("email").fill("user@example.com");
  await page.getByTestId("password").fill("wrong-password");
  await page.getByTestId("sign-in-btn").click();
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("login-error")).toBeVisible();
});`,
  "forgot password link goes to the reset page": `${HEADER}
test("forgot password link goes to the reset page", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
});`,
  "empty email is rejected before submit": `${HEADER}
test("empty email is rejected before submit", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("password").fill("hunter2");
  await page.getByTestId("sign-in-btn").click();
  await expect(page.getByTestId("login-error")).toBeVisible();
});`,
};

export const mockGenerator: Generator = {
  name: "mock",
  async generate(_fixture, flow) {
    return MOCK_DRAFTS[flow] ?? `${HEADER}\ntest("${flow}", async ({ page }) => {});`;
  },
  async repair(_fixture, _flow, code, feedback) {
    let fixed = code;
    if (feedback.includes("login-button")) {
      fixed = fixed.replaceAll("login-button", "sign-in-btn");
    }
    if (feedback.includes("welcome-banner")) {
      // The banner isn't in the snapshot; assert on the heading that is.
      fixed = fixed.replace(
        `await expect(page.getByTestId("welcome-banner")).toBeVisible();`,
        `await expect(page.getByRole("heading", { name: "Sign in to Northwind" })).toBeHidden();`,
      );
    }
    if (feedback.includes("no-hard-waits") || feedback.includes("Hard wait")) {
      fixed = fixed.replace(/\s*await page\.waitForTimeout\(\d+\);/, "");
    }
    if (feedback.includes("has-assertions") || feedback.includes("No expect")) {
      fixed = fixed.replace(
        `});`,
        `  await expect(page).toHaveURL(/\\/reset/);\n});`,
      );
    }
    return fixed;
  },
};

const GEN_SYSTEM = `You write Playwright tests in TypeScript. House rules:
- Use only selectors grounded in the provided page snapshot (getByTestId / getByRole).
- Every test must contain at least one expect() assertion.
- No hard waits (waitForTimeout). Rely on auto-waiting and web-first assertions.
- Visit the provided URL. Output code only, no markdown fences.`;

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
        max_tokens: 1024,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
    return ((await res.json()) as any).content[0].text;
  }
  throw new Error("Set OPENAI_API_KEY or ANTHROPIC_API_KEY for the LLM generator");
}

function fixturePrompt(fixture: PageFixture): string {
  return [
    `Page: ${fixture.page} (${fixture.url})`,
    `Elements:`,
    ...fixture.elements.map(
      (e) => `- role=${e.role} name="${e.name}"${e.testId ? ` testId=${e.testId}` : ""}`,
    ),
  ].join("\n");
}

export const llmGenerator: Generator = {
  name: "llm",
  generate: (fixture, flow) =>
    chat(GEN_SYSTEM, `${fixturePrompt(fixture)}\n\nWrite one test for this flow: ${flow}`),
  repair: (fixture, flow, code, feedback) =>
    chat(
      GEN_SYSTEM,
      `${fixturePrompt(fixture)}\n\nFlow: ${flow}\n\nThis test failed checks:\n${feedback}\n\nTest:\n${code}\n\nReturn the corrected test only.`,
    ),
};

export const simulatedRunner: TestRunner = {
  name: "simulated",
  async run(code) {
    // Stand-in for real execution: encode the app's known behavior.
    if (code.includes("wrong-password") && !code.includes("login-error")) {
      return "Expected error alert to be visible, but test never asserts on it";
    }
    if (code.includes("getByTestId(\"login-button\")")) {
      return "TimeoutError: locator getByTestId('login-button') not found";
    }
    if (code.includes("welcome-banner")) {
      return "TimeoutError: locator getByTestId('welcome-banner') not found";
    }
    return null;
  },
};
