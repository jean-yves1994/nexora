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
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN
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
