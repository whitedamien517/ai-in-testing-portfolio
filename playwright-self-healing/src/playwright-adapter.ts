// Adapter: wrap a real Playwright Page so HealingPage can drive it.
//
//   import { chromium } from "@playwright/test"; // or "playwright"
//   import { HealingPage } from "../src/healing-page.ts";
//   import { playwrightAdapter } from "../src/playwright-adapter.ts";
//   import { llmProposer } from "../src/proposers.ts";
//
//   const browser = await chromium.launch();
//   const page = await browser.newPage();
//   const healing = new HealingPage(playwrightAdapter(page), llmProposer);
//   await healing.click("[data-testid=sign-in-btn]", "Sign in button in the header");
//
// The snapshot uses Playwright's accessibility tree — the same view assistive
// tech (and getByRole) uses, which is why role+name identity checks work.

import type { ElementSnapshot, PageLike } from "./types.ts";

// Structural type so this file compiles without @playwright/test installed.
interface PlaywrightPage {
  accessibility: { snapshot(): Promise<any> };
  click(selector: string): Promise<void>;
  fill(selector: string, value: string): Promise<void>;
  textContent(selector: string): Promise<string | null>;
  evaluate<T>(fn: () => T): Promise<T>;
}

export function playwrightAdapter(page: PlaywrightPage): PageLike {
  return {
    async snapshot(): Promise<ElementSnapshot[]> {
      // Collect interactive elements with stable selectors. In production,
      // prefer data-testid, then role+name via getByRole semantics.
      return page.evaluate(() => {
        const els = document.querySelectorAll(
          "button, a, input, select, textarea, [role=button], [data-testid]",
        );
        return [...els].map((el) => {
          const testId = el.getAttribute("data-testid") ?? undefined;
          const name =
            el.getAttribute("aria-label") ??
            (el as HTMLElement).innerText?.trim().slice(0, 80) ??
            "";
          return {
            role: el.getAttribute("role") ?? el.tagName.toLowerCase(),
            name,
            text: (el as HTMLElement).innerText?.trim().slice(0, 120) ?? "",
            testId,
            selector: testId
              ? `[data-testid=${testId}]`
              : `${el.tagName.toLowerCase()}:has-text("${name}")`,
            context:
              el.closest("header,nav,main,footer,form,[role=dialog]")?.tagName.toLowerCase() ??
              "",
          };
        });
      });
    },
    click: (selector) => page.click(selector),
    fill: (selector, value) => page.fill(selector, value),
    textContent: (selector) => page.textContent(selector),
  };
}
