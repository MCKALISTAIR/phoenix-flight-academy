export const MOCK_PAYMENTS_DISABLED_MESSAGE = "Mock payments are only available in development.";

export interface MockPaymentRuntime {
  /** `import.meta.env.DEV`, which Vite fixes at build time. */
  isDevBuild: boolean;
  /** `process.env.NODE_ENV` on the server. */
  nodeEnv: string | undefined;
}

/**
 * Both signals must say "development", so a missing or wrong value on the host
 * refuses the mock. There is deliberately no environment variable to override it.
 */
export function assertMockPaymentsAllowed({ isDevBuild, nodeEnv }: MockPaymentRuntime): void {
  if (!isDevBuild || nodeEnv !== "development") {
    throw new Error(MOCK_PAYMENTS_DISABLED_MESSAGE);
  }
}
