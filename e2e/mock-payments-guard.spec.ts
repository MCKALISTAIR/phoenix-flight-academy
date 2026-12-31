import { test, expect } from "@playwright/test";
import {
  assertMockPaymentsAllowed,
  MOCK_PAYMENTS_DISABLED_MESSAGE,
} from "../src/lib/mock-payments-guard";

test("mock payments are allowed on a development server", () => {
  expect(() =>
    assertMockPaymentsAllowed({ isDevBuild: true, nodeEnv: "development" }),
  ).not.toThrow();
});

for (const runtime of [
  { isDevBuild: false, nodeEnv: "production" },
  { isDevBuild: false, nodeEnv: "development" },
  { isDevBuild: true, nodeEnv: "production" },
  { isDevBuild: true, nodeEnv: undefined },
]) {
  test(`mock payments are refused for ${JSON.stringify(runtime)}`, () => {
    expect(() => assertMockPaymentsAllowed(runtime)).toThrow(MOCK_PAYMENTS_DISABLED_MESSAGE);
  });
}
