-- Customers may create and cancel their own bookings. Payment, price and
-- approval fields belong to staff and to trusted server code.
--
-- RLS decides which rows a caller may write, but not which columns, and column
-- grants cannot tell staff from customers (both use the authenticated role), so
-- these rules live in triggers. The WHEN clauses limit them to API callers:
-- service_role, migrations and the pg_cron clean-up job are not affected.

-- ============================================================
-- 1. Updates: a customer can only cancel
-- ============================================================
CREATE OR REPLACE FUNCTION public.restrict_customer_booking_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cancel_columns constant text[] :=
    ARRAY['status', 'cancelled_at', 'cancellation_reason', 'updated_at'];
BEGIN
  -- Same test as the "Org staff update bookings" policy. Both the old and new
  -- organisation must pass, because permissive policies are combined with OR.
  IF public.has_role(auth.uid(), 'super_admin')
     OR (public.is_org_member(OLD.organization_id) AND public.is_org_member(NEW.organization_id)) THEN
    RETURN NEW;
  END IF;

  -- Comparing whole rows means columns added later are protected by default.
  IF OLD.status NOT IN ('pending', 'confirmed')
     OR NEW.status <> 'cancelled'
     OR (to_jsonb(NEW) - v_cancel_columns) IS DISTINCT FROM (to_jsonb(OLD) - v_cancel_columns) THEN
    RAISE EXCEPTION 'Customers can only cancel an active booking'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  NEW.cancelled_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restrict_customer_booking_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS restrict_customer_booking_update ON public.bookings;
CREATE TRIGGER restrict_customer_booking_update
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated'))
  EXECUTE FUNCTION public.restrict_customer_booking_update();

-- ============================================================
-- 2. Inserts: a customer's booking starts unpaid, at the catalogue price
-- ============================================================
CREATE OR REPLACE FUNCTION public.restrict_customer_booking_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_product public.booking_products%ROWTYPE;
  v_promo public.booking_promotions%ROWTYPE;
  v_wet_cents numeric := 0;
  v_base_cents integer;
  v_discount_cents integer := 0;
BEGIN
  -- Same test as the "Org staff insert bookings" policy.
  IF public.has_role(auth.uid(), 'super_admin') OR public.is_org_member(NEW.organization_id) THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'pending'
     OR NEW.payment_status <> 'unpaid'
     OR NEW.amount_paid_cents <> 0
     OR NEW.stripe_session_id IS NOT NULL
     OR NEW.stripe_payment_intent_id IS NOT NULL
     OR NEW.approved_at IS NOT NULL
     OR NEW.approved_by IS NOT NULL
     OR NEW.cancelled_at IS NOT NULL
     OR NEW.cancellation_reason IS NOT NULL THEN
    RAISE EXCEPTION 'New bookings must be pending and unpaid'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_product
    FROM public.booking_products
   WHERE id = NEW.product_id AND published;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found' USING ERRCODE = 'check_violation';
  END IF;

  -- Pricing below mirrors computePrice() and the promo checks in
  -- src/lib/bookings.functions.ts. Keep the two in step.
  SELECT round(coalesce(rate_wet, 0) * 100) INTO v_wet_cents
    FROM public.aircraft
   WHERE id = NEW.aircraft_id;
  v_wet_cents := coalesce(v_wet_cents, 0);

  v_base_cents := CASE v_product.kind
    WHEN 'experience' THEN coalesce(v_product.package_price_cents, 0)
    WHEN 'lesson' THEN round(
      (v_wet_cents + coalesce(v_product.instructor_fee_per_hour_cents, 0))
      * v_product.duration_minutes / 60)
    ELSE round(v_wet_cents * v_product.duration_minutes / 60)
  END;

  IF NEW.promo_code IS NOT NULL THEN
    SELECT * INTO v_promo
      FROM public.booking_promotions
     WHERE code = upper(NEW.promo_code)
       AND published
       AND active_from <= now()
       AND (active_until IS NULL OR active_until > now())
       AND (max_uses IS NULL OR uses_count < max_uses)
       AND (cardinality(applies_to_kinds) = 0 OR v_product.kind::text = ANY (applies_to_kinds));
    IF FOUND THEN
      v_discount_cents := CASE v_promo.discount_type
        WHEN 'percentage' THEN round(v_base_cents::numeric * v_promo.discount_value / 100)
        ELSE least(v_promo.discount_value, v_base_cents)
      END;
    END IF;
  END IF;

  NEW.promo_code := v_promo.code;
  NEW.discount_applied_cents := v_discount_cents;
  NEW.price_total_cents := greatest(0, v_base_cents - v_discount_cents);
  NEW.deposit_due_cents := CASE v_product.payment_mode
    WHEN 'deposit' THEN round(NEW.price_total_cents::numeric * v_product.deposit_pct / 100)
    WHEN 'full' THEN NEW.price_total_cents
    ELSE 0
  END;
  -- The price covers the product's own duration, and the unpaid clean-up job
  -- relies on the real creation time.
  NEW.ends_at := NEW.starts_at + make_interval(mins => v_product.duration_minutes);
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.restrict_customer_booking_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS restrict_customer_booking_insert ON public.bookings;
CREATE TRIGGER restrict_customer_booking_insert
  BEFORE INSERT ON public.bookings
  FOR EACH ROW
  WHEN (current_user IN ('anon', 'authenticated'))
  EXECUTE FUNCTION public.restrict_customer_booking_insert();

-- "Public booking form creates pending bookings" already covers signed-in
-- customers, with checks on status, payment status and organisation.
DROP POLICY IF EXISTS "Authenticated users create their own bookings" ON public.bookings;
