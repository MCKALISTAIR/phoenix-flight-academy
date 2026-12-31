import { test, expect } from "@playwright/test";

// Server function calls are intercepted, so no booking is read or created.
const SERVER_FN = "**/_serverFn/**";
const BOOKING_URL = "/booking/confirm/11111111-1111-4111-8111-111111111111";
const DEMO_URL = "/booking/confirm/b0000000-0000-0000-0000-000000000001";
const DEMO_CUSTOMER_DETAIL = "PPL Training Lesson";

test("a slow lookup stays in the loading state", async ({ page }) => {
  await page.route(SERVER_FN, () => {
    // Never answered: the lookup stays pending.
  });
  await page.goto(BOOKING_URL, { waitUntil: "domcontentloaded" });
  // Longer than the 1.5 seconds after which the page used to show sample details.
  await page.waitForTimeout(3000);
  await expect(page.getByRole("heading", { name: "Loading your booking…" })).toBeVisible();
  await expect(page.getByText(DEMO_CUSTOMER_DETAIL)).toHaveCount(0);
});

test("a failed lookup shows an error, not a booking", async ({ page }) => {
  await page.route(SERVER_FN, (route) => route.abort());
  await page.goto(BOOKING_URL, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "We couldn't load your booking" })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText(DEMO_CUSTOMER_DETAIL)).toHaveCount(0);
});

test("the demo booking still works in development", async ({ page }) => {
  await page.goto(DEMO_URL, { waitUntil: "domcontentloaded" });
  await expect(page.getByText(DEMO_CUSTOMER_DETAIL)).toBeVisible();
});
