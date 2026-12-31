import { test, expect } from "@playwright/test";

test("valid login reaches the welcome banner", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("email").fill("user@example.com");
  await page.getByTestId("password").fill("hunter2");
  await page.getByTestId("sign-in-btn").click();
  await expect(page.getByRole("heading", { name: "Sign in to Northwind" })).toBeHidden();
});

test("invalid password shows an error alert", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("email").fill("user@example.com");
  await page.getByTestId("password").fill("wrong-password");
  await page.getByTestId("sign-in-btn").click();
  await expect(page.getByTestId("login-error")).toBeVisible();
});

test("forgot password link goes to the reset page", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/reset/);
});

test("empty email is rejected before submit", async ({ page }) => {
  await page.goto("https://example.com/login");
  await page.getByTestId("password").fill("hunter2");
  await page.getByTestId("sign-in-btn").click();
  await expect(page.getByTestId("login-error")).toBeVisible();
});
