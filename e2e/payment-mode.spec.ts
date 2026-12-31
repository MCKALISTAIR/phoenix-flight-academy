import { createHmac } from "node:crypto";
import { test, expect } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import { resolvePaymentMode } from "../src/lib/payment-mode";

/**
 * Runs the real checkout and webhook code as each kind of build. Both sets of
 * keys are configured, and every outbound request is answered here, so nothing
 * reaches Supabase or the payment provider.
 */
const BOOKING_ID = "3f2b8c1e-5d4a-4c6b-9e7f-1a2b3c4d5e6f";
const SUPABASE_URL = "http://supabase.invalid";
const TEST_ENV: Record<string, string> = {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
  LOVABLE_API_KEY: "gateway-placeholder",
  STRIPE_SANDBOX_API_KEY: "sandbox-key-placeholder",
  STRIPE_LIVE_API_KEY: "live-key-placeholder",
  PAYMENTS_SANDBOX_WEBHOOK_SECRET: "sandbox-secret-placeholder",
  PAYMENTS_LIVE_WEBHOOK_SECRET: "live-secret-placeholder",
};
const BOOKING = {
  id: BOOKING_ID,
  status: "pending",
  payment_status: "unpaid",
  price_total_cents: 12000,
  deposit_due_cents: 0,
  customer_email: "participant_001@example.com",
  customer_name: "Participant 001",
  starts_at: "2027-01-15T10:00:00Z",
  booking_products: { name: "Trial lesson", payment_mode: "full", requires_approval: false },
};

type PaymentEnv = "sandbox" | "live";

interface WebhookModule {
  Route: {
    options: {
      server: { handlers: { POST: (ctx: { request: Request }) => Promise<Response> } };
    };
  };
}

interface PaymentsModule {
  createBookingCheckout: (opts: {
    data: Record<string, string>;
  }) => Promise<{ clientSecret: string } | { error: string }>;
}

interface StartContextModule {
  runWithStartContext: <T>(context: object, fn: () => Promise<T>) => Promise<T>;
}

function signedEvent(env: PaymentEnv): Request {
  const body = JSON.stringify({
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_placeholder",
        payment_status: "paid",
        payment_intent: "pi_placeholder",
        amount_total: 12000,
        metadata: { bookingId: BOOKING_ID },
      },
    },
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const secret = TEST_ENV[`PAYMENTS_${env.toUpperCase()}_WEBHOOK_SECRET`];
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return new Request(`http://localhost/api/public/payments/webhook?env=${env}`, {
    method: "POST",
    headers: { "stripe-signature": `t=${timestamp},v1=${signature}` },
    body,
  });
}

test("only a development build is in test mode", () => {
  expect(resolvePaymentMode("development")).toBe("sandbox");
  for (const mode of ["production", "staging", "", undefined]) {
    expect(resolvePaymentMode(mode)).toBe("live");
  }
});

for (const { buildMode, accepted, refused } of [
  { buildMode: "production", accepted: "live", refused: "sandbox" },
  { buildMode: "development", accepted: "sandbox", refused: "live" },
] as const) {
  test.describe(`${buildMode} build`, () => {
    let vite: ViteDevServer;
    let bookingUpdates: Record<string, unknown>[];
    let providerKeys: (string | null)[];
    const originalFetch = globalThis.fetch;
    const originalEnv = { ...process.env };

    test.beforeAll(async () => {
      vite = await createServer({
        mode: buildMode,
        logLevel: "error",
        server: { middlewareMode: true, hmr: false, ws: false },
        optimizeDeps: { noDiscovery: true },
      });
      Object.assign(process.env, TEST_ENV);
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        if (url.origin === SUPABASE_URL) {
          if (url.pathname.endsWith("/bookings") && request.method === "PATCH") {
            bookingUpdates.push(await request.json());
            return new Response(null, { status: 204 });
          }
          if (url.pathname.endsWith("/bookings")) return Response.json([BOOKING]);
          return Response.json([]);
        }
        if (url.pathname === "/stripe/v1/checkout/sessions") {
          providerKeys.push(request.headers.get("X-Connection-Api-Key"));
          return Response.json({ id: "cs_placeholder", client_secret: "cs_secret_placeholder" });
        }
        throw new Error(`Unexpected request to ${url.host}`);
      };
    });

    test.beforeEach(() => {
      bookingUpdates = [];
      providerKeys = [];
    });

    test.afterAll(async () => {
      globalThis.fetch = originalFetch;
      process.env = originalEnv;
      await vite.close();
    });

    async function sendWebhook(env: PaymentEnv): Promise<Response> {
      const { Route } = (await vite.ssrLoadModule(
        "/src/routes/api/public/payments/webhook.ts",
      )) as WebhookModule;
      return Route.options.server.handlers.POST({ request: signedEvent(env) });
    }

    test(`refuses a correctly signed ${refused} webhook event`, async () => {
      const response = await sendWebhook(refused);
      expect(response.status).toBe(403);
      expect(bookingUpdates).toEqual([]);
    });

    test(`marks a booking paid from a ${accepted} webhook event`, async () => {
      const response = await sendWebhook(accepted);
      expect(response.status).toBe(200);
      expect(bookingUpdates).toContainEqual(expect.objectContaining({ payment_status: "paid" }));
    });

    test(`checkout uses the ${accepted} account whatever the browser asks for`, async () => {
      const { createBookingCheckout } = (await vite.ssrLoadModule(
        "/src/lib/payments.functions.ts",
      )) as PaymentsModule;
      const { runWithStartContext } = (await vite.ssrLoadModule(
        "@tanstack/start-storage-context",
      )) as StartContextModule;
      const context = {
        request: new Request("http://localhost/"),
        startOptions: {},
        contextAfterGlobalMiddlewares: {},
        executedRequestMiddlewares: new Set(),
      };
      const data = { bookingId: BOOKING_ID, returnUrl: "http://localhost/booking/confirm" };

      for (const environment of [refused, accepted]) {
        const result = await runWithStartContext(context, () =>
          createBookingCheckout({ data: { ...data, environment } }),
        );
        expect(result).toEqual({ clientSecret: "cs_secret_placeholder" });
      }
      const expectedKey = TEST_ENV[`STRIPE_${accepted.toUpperCase()}_API_KEY`];
      expect(providerKeys).toEqual([expectedKey, expectedKey]);
    });
  });
}
