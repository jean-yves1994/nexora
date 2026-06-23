
-- Payment method enum
DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM ('cash', 'mtn_momo', 'airtel_money', 'card');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Add 'sale' to existing inventory_txn_type
ALTER TYPE public.inventory_txn_type ADD VALUE IF NOT EXISTS 'sale';

-- Extend orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_method public.payment_method;

-- Reference column on inventory_transactions
ALTER TABLE public.inventory_transactions
  ADD COLUMN IF NOT EXISTS reference_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL;

-- Payments table
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  method public.payment_method NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  reference TEXT,
  received_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated can read payments" ON public.payments;
CREATE POLICY "Authenticated can read payments"
  ON public.payments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated can insert payments" ON public.payments;
CREATE POLICY "Authenticated can insert payments"
  ON public.payments FOR INSERT TO authenticated
  WITH CHECK (received_by = auth.uid());

CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments(order_id);
