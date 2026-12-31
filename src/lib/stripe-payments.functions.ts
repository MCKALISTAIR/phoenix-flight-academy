import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const initiateSchema = z.object({
  bookingId: z.string().uuid(),
  origin: z.string().url().optional(),
});

export type CheckoutInitResponse =
  | { success: true; url: string; sessionId?: string }
  | { success: false; message: string };

/**
 * Initiates a Stripe Checkout Session via the Supabase Edge Function 'create-checkout'.
 * Any failure comes back as an error. It never falls back to a mock payment.
 */
export const initiateStripeCheckout = createServerFn({ method: "POST" })
  .inputValidator((input) => initiateSchema.parse(input))
  .handler(async ({ data }): Promise<CheckoutInitResponse> => {
    try {
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke(
        "create-checkout",
        {
          body: {
            bookingId: data.bookingId,
            origin: data.origin,
          },
        },
      );

      if (edgeErr) {
        console.warn("[Stripe Edge Function] create-checkout error:", edgeErr.message);
        return {
          success: false,
          message: edgeErr.message || "Stripe Edge Function unavailable.",
        };
      }

      if (edgeData?.url) {
        return {
          success: true,
          url: edgeData.url,
          sessionId: edgeData.sessionId,
        };
      }

      if (edgeData?.error) {
        return {
          success: false,
          message: edgeData.error,
        };
      }

      return {
        success: false,
        message: "No checkout URL returned from Stripe.",
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn("[Stripe Checkout] Exception during checkout initiation:", message);
      return {
        success: false,
        message,
      };
    }
  });

const verifySchema = z.object({
  bookingId: z.string().uuid(),
});

/**
 * Reads the booking's payment state after the customer returns from Stripe.
 * Read-only: only the signature-verified webhook may mark a booking paid.
 */
export const verifyStripeSession = createServerFn({ method: "POST" })
  .inputValidator((input) => verifySchema.parse(input))
  .handler(async ({ data }) => {
    const { data: row, error } = await supabase
      .from("bookings")
      .select("id, status, payment_status")
      .eq("id", data.bookingId)
      .maybeSingle();

    if (error || !row) {
      throw new Error(error?.message ?? "Booking not found");
    }

    return {
      confirmed: row.status === "confirmed",
      paymentStatus: row.payment_status,
      status: row.status,
    };
  });
