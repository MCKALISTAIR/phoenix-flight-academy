export type PaymentMode = "sandbox" | "live";

/**
 * Decides whether this deployment takes test or live payments. Server code must
 * pass `import.meta.env.MODE`, which Vite fixes at build time, and never a value
 * from the request. `vite dev` and `build:dev` (local and preview) are
 * "development"; `vite build` (the published site) is "production". Anything
 * other than "development" is live, so an unexpected value refuses test payments.
 */
export function resolvePaymentMode(buildMode: string | undefined): PaymentMode {
  return buildMode === "development" ? "sandbox" : "live";
}
