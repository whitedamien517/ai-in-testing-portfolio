// Offline demo with a fake page. Two scenarios:
//
//  1. Harmless drift — the Sign in button was renamed and its test-id
//     changed in a redesign. The heal is auto-accepted and logged.
//  2. Masking risk — the Checkout button was REMOVED (a real regression)
//     and only "Continue shopping" remains. The wrapper refuses to heal
//     onto a different element and fails loudly for human review.
//
// Run: node src/demo.ts

import { HealingPage } from "./healing-page.ts";
import type { ElementSnapshot, PageLike } from "./types.ts";

class FakePage implements PageLike {
  actions: string[] = [];
  private elements: ElementSnapshot[];
  constructor(elements: ElementSnapshot[]) { this.elements = elements; }
  async snapshot() {
    return this.elements;
  }
  private find(selector: string) {
    const el = this.elements.find((e) => e.selector === selector);
    if (!el) throw new Error(`locator not found: ${selector}`);
    return el;
  }
  async click(selector: string) {
    this.actions.push(`clicked ${this.find(selector).selector} ("${this.find(selector).name}")`);
  }
  async fill(selector: string, value: string) {
    this.actions.push(`filled ${this.find(selector).selector} with "${value}"`);
  }
  async textContent(selector: string) {
    return this.find(selector).text;
  }
}

console.log("Scenario 1: harmless UI drift (button renamed in a redesign)\n");
const drifted = new FakePage([
  { role: "button", name: "Log in", text: "Log in", testId: "auth-login-btn", selector: "[data-testid=auth-login-btn]", context: "header nav" },
  { role: "button", name: "Cart", text: "Cart (2)", testId: "cart-btn", selector: "[data-testid=cart-btn]", context: "header nav" },
  { role: "textbox", name: "Search products", text: "", selector: "input[name=q]", context: "header" },
]);
const page1 = new HealingPage(drifted);
await page1.click("[data-testid=sign-in-btn]", "Sign in button in the header");
console.log("  actions:", drifted.actions.join("; "));
console.log("  heal log:\n" + page1.report().replace(/^/gm, "    "));

console.log("\nScenario 2: masking risk (Checkout button removed — real regression)\n");
const regressed = new FakePage([
  { role: "button", name: "Continue shopping", text: "Continue shopping", selector: "[data-testid=continue-shopping]", context: "cart footer" },
  { role: "button", name: "Apply coupon", text: "Apply coupon", selector: "[data-testid=apply-coupon]", context: "cart footer" },
]);
const page2 = new HealingPage(regressed);
try {
  await page2.click("[data-testid=checkout-btn]", "Checkout button in the cart footer");
  console.log("  UNEXPECTED: heal was auto-accepted");
} catch (err) {
  console.log("  test failed loudly, as designed:");
  console.log("   ", (err as Error).message);
}
console.log("  heal log:\n" + page2.report().replace(/^/gm, "    "));
console.log("\nDone. Same wrapper, opposite outcomes — that distinction is the product.");
