import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";
import {
  CheckCircle2,
  Calendar,
  Plane,
  User,
  CreditCard,
  ArrowRight,
  ShieldCheck,
  Clock,
  Check,
  Loader2,
} from "lucide-react";
import { getBookingById } from "@/lib/bookings.functions";

export const Route = createFileRoute("/booking/confirm/$id")({
  component: ConfirmPage,
  validateSearch: (search: Record<string, unknown>): { session_id?: string } => ({
    // session_id comes from the payment provider's server-side substitution
    // of {CHECKOUT_SESSION_ID} in the return URL.
    session_id: typeof search.session_id === "string" ? search.session_id : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Booking Confirmation | Phoenix Flight Training" },
      {
        name: "description",
        content: "Your Phoenix Flight Training booking confirmation and payment status.",
      },
    ],
  }),
});

const DEMO_BOOKING_ID = "b0000000-0000-0000-0000-000000000001";

/** Sample details for the demo booking. Development only: never shown for a real lookup. */
function demoBooking() {
  const startsAt = Date.now() + 86400000;
  return {
    id: DEMO_BOOKING_ID,
    starts_at: new Date(startsAt).toISOString(),
    status: "pending",
    payment_status: "unpaid",
    price_total_cents: 21000,
    booking_products: { name: "PPL Training Lesson" },
    aircraft: { registration: "G-EGPG", model: "Piper PA-28-181 Archer III" },
    instructors: { name: "Capt. Alistair McKay" },
  };
}

function ConfirmPage() {
  const { id } = Route.useParams();
  const { session_id: sessionId } = Route.useSearch();
  const fetchBooking = useServerFn(getBookingById);

  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["booking", id],
    queryFn: async () => {
      if (import.meta.env.DEV && id === DEMO_BOOKING_ID) return demoBooking();
      return fetchBooking({ data: { id } });
    },
    // Returning from payment: the webhook can lag a moment behind the
    // redirect, so poll until the paid state lands.
    refetchInterval: (query) => {
      if (!sessionId || query.state.data === null) return false;
      const status = query.state.data?.payment_status;
      return status === "paid" || status === "deposit_paid" ? false : 2000;
    },
  });

  if (isPending) {
    return (
      <StatusPanel role="status" title="Loading your booking…">
        This can take a few seconds.
      </StatusPanel>
    );
  }
  if (isError && !data) {
    return (
      <StatusPanel role="alert" title="We couldn't load your booking">
        <p>
          This doesn't change your booking or any payment you have made. If you have just paid,
          please don't pay again.
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {isFetching ? "Trying again…" : "Try again"}
        </button>
      </StatusPanel>
    );
  }
  if (!data) {
    return (
      <StatusPanel role="alert" title="Booking not found">
        <p>Check the link you followed, or contact us if you think this is a mistake.</p>
        <Link to="/booking" className="mt-6 inline-block text-primary underline">
          Back to booking
        </Link>
      </StatusPanel>
    );
  }

  const product = (data as { booking_products: { name: string } | null }).booking_products;
  const aircraft = (data as { aircraft: { registration: string; model: string } | null }).aircraft;
  const instructor = (data as { instructors: { name: string } | null }).instructors;
  const isPaidOrDeposit = data.payment_status === "paid" || data.payment_status === "deposit_paid";
  const awaitingPayment = !!sessionId && !isPaidOrDeposit;

  return (
    <div className="min-h-screen bg-[oklch(0.12_0.04_250)] text-white">
      <div className="container mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-inner">
            {awaitingPayment ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : (
              <CheckCircle2 className="h-9 w-9" />
            )}
          </div>
          <h1 className="mt-6 text-2xl md:text-3xl font-extrabold tracking-tight text-white">
            {awaitingPayment
              ? "Confirming your payment…"
              : data.status === "confirmed"
                ? "Flight Booking Confirmed"
                : "Booking received"}
          </h1>
          <p className="mt-2 text-sm text-white/70 max-w-md mx-auto leading-relaxed">
            {awaitingPayment
              ? "We're waiting for our payment provider to confirm your payment. This usually takes a few seconds. Please don't pay again."
              : data.status === "confirmed"
                ? "Your aircraft slot and reservation are locked into our dispatch calendar. We look forward to seeing you at Cumbernauld (EGPG)."
                : "Our ops dispatch team is reviewing your flight details. We will confirm your slot shortly."}
          </p>

          {isPaidOrDeposit && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-500/10 px-3.5 py-1 text-xs font-mono font-semibold text-emerald-400 border border-emerald-500/30">
              <Check className="h-3.5 w-3.5" />
              {data.payment_status === "paid"
                ? "Payment confirmed"
                : "Deposit confirmed — remainder due at dispatch"}
            </div>
          )}
        </div>

        <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-6 md:p-8">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white/50 font-mono">
              Flight Reservation Summary
            </h2>
            <span className="text-xs font-mono text-primary font-semibold">
              REF #{data.id.slice(0, 8).toUpperCase()}
            </span>
          </div>

          <dl className="mt-5 space-y-3.5 text-sm">
            <Row
              icon={Calendar}
              label="Departure Time"
              value={new Date(data.starts_at).toLocaleString("en-GB", {
                weekday: "short",
                year: "numeric",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
              isMono
            />
            <Row icon={Plane} label="Product" value={product?.name ?? "—"} />
            <Row
              icon={Plane}
              label="Aircraft"
              value={aircraft ? `${aircraft.registration} (${aircraft.model})` : "Standard Fleet"}
            />
            {instructor && <Row icon={User} label="Instructor" value={instructor.name} />}
            <Row
              icon={CreditCard}
              label="Flight Total"
              value={`£${(data.price_total_cents / 100).toFixed(2)}`}
              isMono
            />
            <Row
              icon={ShieldCheck}
              label="Payment Status"
              value={data.payment_status.replace("_", " ")}
              highlight={data.payment_status !== "unpaid"}
              isMono
            />
            <Row
              icon={Clock}
              label="Booking Status"
              value={data.status}
              highlight={data.status === "confirmed"}
              isMono
            />
          </dl>
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link
            to="/booking/dashboard"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 active:scale-[0.98]"
          >
            Go to Student Portal
          </Link>
          <Link
            to="/booking"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors"
          >
            Book Another Flight <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function StatusPanel({
  title,
  role,
  children,
}: {
  title: string;
  role: "status" | "alert";
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[oklch(0.12_0.04_250)] text-white">
      <div className="container mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div
          role={role}
          className="rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-sm text-white/70"
        >
          <h1 className="mb-2 text-2xl font-extrabold tracking-tight text-white">{title}</h1>
          {children}
        </div>
      </div>
    </div>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  isMono,
  highlight,
}: {
  icon: typeof CheckCircle2;
  label: string;
  value: string;
  isMono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-white/50 text-xs">
        <Icon className="h-4 w-4 text-white/40" />
        {label}
      </span>
      <span
        className={`capitalize text-xs font-semibold ${
          highlight ? "text-emerald-400" : "text-white/90"
        } ${isMono ? "font-mono tabular-nums" : ""}`}
      >
        {value}
      </span>
    </div>
  );
}
