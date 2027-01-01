import { createMiddleware, createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { assertMockPaymentsAllowed } from "@/lib/mock-payments-guard";
import { bookingAcceptsPaymentMode } from "@/lib/payment-mode";

const REAL_BOOKING_MESSAGE =
  "This is a real booking. Mock payments only work on bookings made in development or preview.";

/**
 * MOCK PAYMENT LAYER
 * ------------------
 * Lets an admin simulate a payment result from /cms/mock-payments while
 * developing. Real payments go through payments.functions.ts and the webhook at
 * /api/public/payments/webhook. Every function here must keep both checks:
 * development only, then a signed-in admin.
 */

const requireMockPaymentsAllowed = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    assertMockPaymentsAllowed({
      isDevBuild: import.meta.env.DEV,
      nodeEnv: process.env.NODE_ENV,
    });
    return next();
  },
);

async function assertAdmin(client: SupabaseClient<Database>, userId: string) {
  const { data, error } = await client.from("user_roles").select("role").eq("user_id", userId);
  if (error) throw new Error(error.message);
  if (!data.some(({ role }) => role === "admin" || role === "super_admin")) {
    throw new Error("Forbidden: admin role required");
  }
}

export const getCheckoutSession = createServerFn({ method: "GET" })
  .middleware([requireMockPaymentsAllowed, requireSupabaseAuth])
  .inputValidator((input) => z.object({ bookingId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { data: row, error } = await context.supabase
      .from("bookings")
      .select(
        "id, price_total_cents, deposit_due_cents, amount_paid_cents, payment_status, status, customer_email, customer_name, starts_at, booking_products(name, payment_mode, requires_approval)",
      )
      .eq("id", data.bookingId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Booking not found");

    const blockCount = 0;

    const product = (
      row as {
        booking_products: {
          name: string;
          payment_mode: "full" | "deposit" | "invoice";
          requires_approval: boolean;
        } | null;
      }
    ).booking_products;
    const amountDueCents =
      product?.payment_mode === "deposit"
        ? (row.deposit_due_cents ?? 0)
        : (row.price_total_cents ?? 0);
    return {
      bookingId: row.id,
      productName: product?.name ?? "Booking",
      paymentMode: product?.payment_mode ?? "full",
      requiresApproval: product?.requires_approval ?? false,
      amountDueCents,
      priceTotalCents: row.price_total_cents,
      amountPaidCents: row.amount_paid_cents ?? 0,
      paymentStatus: row.payment_status,
      status: row.status,
      customerEmail: row.customer_email,
      customerName: row.customer_name,
      startsAt: row.starts_at,
      provider: "mock" as const,
      blockCount,
    };
  });

export const completeMockPayment = createServerFn({ method: "POST" })
  .middleware([requireMockPaymentsAllowed, requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        bookingId: z.string().uuid(),
        outcome: z.enum(["paid", "failed"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    // Writes with the service role, as the real payment webhook does.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: row, error: loadErr } = await supabaseAdmin
      .from("bookings")
      .select(
        "id, is_test, price_total_cents, deposit_due_cents, status, payment_status, booking_products(payment_mode, requires_approval)",
      )
      .eq("id", data.bookingId)
      .maybeSingle();
    if (loadErr) throw new Error(loadErr.message);
    if (!row) throw new Error("Booking not found");
    if (!bookingAcceptsPaymentMode(row, "sandbox")) throw new Error(REAL_BOOKING_MESSAGE);
    const product = (
      row as {
        booking_products: {
          payment_mode: "full" | "deposit" | "invoice";
          requires_approval: boolean;
        } | null;
      }
    ).booking_products;
    const mode = product?.payment_mode ?? "full";
    const requiresApproval = product?.requires_approval ?? false;

    if (data.outcome === "failed") {
      // Leave booking unpaid; surface failure via UI. No enum value for "failed".
      return { ok: true, status: row.status, paymentStatus: "unpaid" as const };
    }

    // Paid path
    const amountPaid =
      mode === "deposit" ? (row.deposit_due_cents ?? 0) : (row.price_total_cents ?? 0);
    const paymentStatus = (mode === "deposit" ? "deposit_paid" : "paid") as "deposit_paid" | "paid";
    const status = (requiresApproval ? "pending" : "confirmed") as "pending" | "confirmed";

    const patch = {
      payment_status: paymentStatus,
      amount_paid_cents: amountPaid,
      status,
      ...(status === "confirmed" ? { approved_at: new Date().toISOString() } : {}),
    };
    const { error } = await supabaseAdmin.from("bookings").update(patch).eq("id", data.bookingId);
    if (error) throw new Error(error.message);

    const { notifyBookingPaid } = await import("@/lib/email/booking-emails.server");
    await notifyBookingPaid(data.bookingId);

    return { ok: true, status, paymentStatus };
  });
