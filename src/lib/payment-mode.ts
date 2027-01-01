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

/**
 * The preview and the published site share one database, so a payment may only
 * settle a booking made by the same kind of site. A missing marker is refused.
 */
export function bookingAcceptsPaymentMode(
  booking: { is_test: boolean | null | undefined },
  paymentMode: PaymentMode,
): boolean {
  return booking.is_test === (paymentMode === "sandbox");
}
