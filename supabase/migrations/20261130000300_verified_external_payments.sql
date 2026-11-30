-- Verified external payments: Nexora records a manager's confirmation;
-- it does not initiate or verify a customer payment with a provider.
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS request_id uuid,
  ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS payments_request_id_uidx
  ON public.payments(request_id)
  WHERE request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_verified_external_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(_role => 'owner'::public.app_role, _user_id => auth.uid()) THEN
    RAISE EXCEPTION 'Only the owner/manager may confirm externally received payments'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero'
      USING ERRCODE = '22023';
  END IF;

  NEW.confirmed_by := auth.uid();
  NEW.confirmed_at := COALESCE(NEW.confirmed_at, now());
  NEW.received_by := auth.uid();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS payments_verified_external_guard ON public.payments;
CREATE TRIGGER payments_verified_external_guard
BEFORE INSERT ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.guard_verified_external_payment();

COMMENT ON COLUMN public.payments.request_id IS
  'Client-generated idempotency key for online/offline payment confirmation retries.';
COMMENT ON COLUMN public.payments.confirmed_by IS
  'Owner/manager user who independently verified receipt outside Nexora.';
COMMENT ON COLUMN public.payments.confirmed_at IS
  'Server timestamp when Nexora accepted the manager confirmation.';


-- Idempotent, atomic confirmation endpoint used by both connected and offline
-- terminals when they submit a locally queued manager confirmation.
CREATE OR REPLACE FUNCTION public.record_verified_external_payment(
  p_order_id uuid,
  p_method public.payment_method,
  p_amount numeric,
  p_reference text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing public.payments%ROWTYPE;
  v_paid numeric(12,2);
  v_balance numeric(12,2);
  v_status public.order_status;
  v_payment_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(_role => 'owner'::public.app_role, _user_id => auth.uid()) THEN
    RAISE EXCEPTION 'Only the owner/manager may confirm externally received payments'
      USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_request_id IS NULL THEN
    RAISE EXCEPTION 'A positive amount and request ID are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.payments WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.order_id <> p_order_id OR v_existing.amount <> p_amount OR v_existing.method <> p_method THEN
      RAISE EXCEPTION 'Payment request ID was already used with different details'
        USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.payments WHERE order_id = p_order_id;
    v_balance := GREATEST(v_order.total_amount - v_paid, 0);
    RETURN jsonb_build_object('status', v_order.status, 'paid_amount', v_paid, 'balance_due', v_balance, 'duplicate', true);
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot record payment for a cancelled order' USING ERRCODE = '22023'; END IF;

  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.payments WHERE order_id = p_order_id;
  v_balance := v_order.total_amount - v_paid;
  IF p_amount > v_balance THEN
    RAISE EXCEPTION 'Payment exceeds outstanding balance of %', v_balance USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.payments(order_id, method, amount, reference, request_id)
  VALUES (p_order_id, p_method, p_amount, NULLIF(btrim(p_reference), ''), p_request_id)
  RETURNING id INTO v_payment_id;

  INSERT INTO public.audit_logs(action, user_id, metadata)
  VALUES ('payment_confirmed', auth.uid(), jsonb_build_object(
    'order_id', p_order_id, 'payment_id', v_payment_id, 'amount', p_amount,
    'method', p_method, 'reference', NULLIF(btrim(p_reference), ''), 'request_id', p_request_id
  ));

  v_paid := v_paid + p_amount;
  v_balance := GREATEST(v_order.total_amount - v_paid, 0);
  v_status := CASE WHEN v_balance = 0 THEN 'paid'::public.order_status ELSE 'pending_payment'::public.order_status END;

  UPDATE public.orders
  SET status = v_status,
      paid_at = CASE WHEN v_status = 'paid' THEN now() ELSE NULL END,
      payment_method = CASE WHEN v_status = 'paid' THEN p_method ELSE payment_method END,
      updated_at = now()
  WHERE id = p_order_id;

  RETURN jsonb_build_object('status', v_status, 'paid_amount', v_paid, 'balance_due', v_balance, 'duplicate', false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.record_verified_external_payment(uuid, public.payment_method, numeric, text, uuid) TO authenticated;


-- Payment rows are a ledger. Corrections must be represented by a separate
-- authorized reversal record, never by editing or deleting the original receipt.
CREATE OR REPLACE FUNCTION public.prevent_payment_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Payment ledger entries are immutable; use an authorized reversal workflow'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS payments_immutable_ledger ON public.payments;
CREATE TRIGGER payments_immutable_ledger
BEFORE UPDATE OR DELETE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.prevent_payment_ledger_mutation();
