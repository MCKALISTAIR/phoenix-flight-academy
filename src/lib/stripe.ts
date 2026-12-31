import { loadStripe, Stripe } from "@stripe/stripe-js";

const clientToken = import.meta.env.VITE_PAYMENTS_CLIENT_TOKEN;

// A missing or unknown token is a configuration error. The server alone decides
// between test and live mode (see payment-mode.ts).
function assertPaymentsConfigured(): void {
  if (clientToken?.startsWith("pk_test_") || clientToken?.startsWith("pk_live_")) return;
  throw new Error(
    "Payments are not configured for this build. Complete payments go-live in your Lovable project to enable production checkout.",
  );
}

let stripePromise: Promise<Stripe | null> | null = null;

export function getStripe(): Promise<Stripe | null> {
  if (!stripePromise) {
    assertPaymentsConfigured();
    stripePromise = loadStripe(clientToken as string);
  }
  return stripePromise;
}
