// Example: using the wrapper in a real Playwright test.
// Requires @playwright/test installed in your project.
//
//   npm i -D @playwright/test && npx playwright install chromium

import { test, expect } from "@playwright/test";
import { HealingPage } from "../src/healing-page.ts";
import { playwrightAdapter } from "../src/playwright-adapter.ts";
import { llmProposer } from "../src/proposers.ts";

test("user can sign in", async ({ page }, testInfo) => {
  const healing = new HealingPage(playwrightAdapter(page), llmProposer);

  await page.goto("https://example.com/login");
  await healing.fill("[data-testid=email]", "Email field in the login form", "user@example.com");
  await healing.fill("[data-testid=password]", "Password field in the login form", "hunter2");
  await healing.click("[data-testid=sign-in-btn]", "Sign in button in the login form");
  await healing.assertText("[data-testid=welcome]", "Welcome banner in the header", "Welcome");

  // Surface every heal in the test report — drift should be visible.
  await testInfo.attach("heal-log.md", {
    body: healing.report(),
    contentType: "text/markdown",
  });
  expect(healing.healLog.filter((r) => r.outcome === "flagged-for-review")).toHaveLength(0);
});
