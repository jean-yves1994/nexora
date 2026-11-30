-- Nexora restaurant operations foundation.
-- Existing retail-style data is preserved; new workflow tables are additive.

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'manager';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'waiter';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'chef';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'bartender';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'inventory_manager';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS client_request_id uuid,
  ADD COLUMN IF NOT EXISTS table_id uuid,
  ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT 'counter'
    CHECK (service_type IN ('dine_in','takeaway','delivery','counter')),
  ADD COLUMN IF NOT EXISTS opened_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS orders_client_request_id_uidx
  ON public.orders(client_request_id) WHERE client_request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.dining_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id uuid REFERENCES public.dining_areas(id) ON DELETE SET NULL,
  table_number text NOT NULL UNIQUE,
  capacity integer NOT NULL DEFAULT 4 CHECK (capacity > 0),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available','occupied','reserved','billing_requested','out_of_service')),
  current_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  waiter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_table_id_fkey;
ALTER TABLE public.orders ADD CONSTRAINT orders_table_id_fkey
  FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS restaurant_tables_area_idx ON public.restaurant_tables(area_id,status);

CREATE TABLE IF NOT EXISTS public.preparation_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  station text NOT NULL CHECK (station IN ('kitchen','bar')),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','accepted','preparing','ready','served','cancelled')),
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  accepted_at timestamptz,
  started_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_id,station)
);
CREATE TABLE IF NOT EXISTS public.preparation_ticket_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.preparation_tickets(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  item_status text NOT NULL DEFAULT 'new'
    CHECK (item_status IN ('new','preparing','ready','served','cancelled')),
  special_instructions text,
  UNIQUE(ticket_id,order_item_id)
);
CREATE INDEX IF NOT EXISTS preparation_tickets_station_status_idx
  ON public.preparation_tickets(station,status,created_at);

CREATE OR REPLACE FUNCTION public.route_order_item_to_station()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_station text;
DECLARE v_ticket uuid;
BEGIN
  SELECT CASE
    WHEN lower(coalesce(c.name,'')) IN ('beer','wine','spirits','soft drinks','beverages','cocktails','drinks')
      THEN 'bar'
    ELSE 'kitchen'
  END INTO v_station
  FROM public.products p LEFT JOIN public.categories c ON c.id=p.category_id
  WHERE p.id=NEW.product_id;

  INSERT INTO public.preparation_tickets(order_id,station)
  VALUES(NEW.order_id,coalesce(v_station,'kitchen'))
  ON CONFLICT(order_id,station) DO UPDATE SET updated_at=now()
  RETURNING id INTO v_ticket;

  INSERT INTO public.preparation_ticket_items(ticket_id,order_item_id,quantity)
  VALUES(v_ticket,NEW.id,NEW.quantity)
  ON CONFLICT(ticket_id,order_item_id) DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_route_order_item_to_station ON public.order_items;
CREATE TRIGGER trg_route_order_item_to_station
  AFTER INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.route_order_item_to_station();

CREATE TABLE IF NOT EXISTS public.ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  unit text NOT NULL,
  stock_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reorder_level numeric(14,4) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  average_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (average_cost >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
  instructions text,
  yield_quantity numeric(12,4) NOT NULL DEFAULT 1 CHECK (yield_quantity > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  UNIQUE(recipe_id,ingredient_id)
);
CREATE TABLE IF NOT EXISTS public.ingredient_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  quantity_change numeric(14,4) NOT NULL CHECK (quantity_change <> 0),
  transaction_type text NOT NULL CHECK (transaction_type IN ('purchase','consumption','waste','adjustment','return')),
  reference text,
  unit_cost numeric(14,2),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ingredient_txn_ingredient_date_idx
  ON public.ingredient_transactions(ingredient_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_name text,
  phone text,
  email text,
  address text,
  tax_number text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','partially_received','received','cancelled')),
  expected_on date,
  notes text,
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE IF NOT EXISTS public.purchase_number_seq START 1;
CREATE OR REPLACE FUNCTION public.assign_purchase_number()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.purchase_number IS NULL OR NEW.purchase_number='' THEN
    NEW.purchase_number := 'PO-' || lpad(nextval('public.purchase_number_seq')::text,6,'0');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_purchase_number ON public.purchase_orders;
CREATE TRIGGER trg_purchase_number BEFORE INSERT ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.assign_purchase_number();

CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  ingredient_id uuid REFERENCES public.ingredients(id) ON DELETE RESTRICT,
  product_id uuid REFERENCES public.products(id) ON DELETE RESTRICT,
  description text NOT NULL,
  quantity_ordered numeric(14,4) NOT NULL CHECK (quantity_ordered > 0),
  quantity_received numeric(14,4) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  unit_cost numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  line_total numeric(14,2) GENERATED ALWAYS AS (quantity_ordered * unit_cost) STORED,
  CHECK ((ingredient_id IS NOT NULL)::integer + (product_id IS NOT NULL)::integer = 1)
);

CREATE TABLE IF NOT EXISTS public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  opening_note text,
  closing_note text,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK ((status='open' AND ended_at IS NULL) OR (status='closed' AND ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_shift_per_staff
  ON public.staff_shifts(user_id) WHERE status='open';

CREATE TABLE IF NOT EXISTS public.cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opened_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  closed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  opening_float numeric(14,2) NOT NULL DEFAULT 0 CHECK(opening_float >= 0),
  expected_cash numeric(14,2),
  counted_cash numeric(14,2),
  variance numeric(14,2),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  notes text
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_cash_session
  ON public.cash_sessions(opened_by) WHERE status='open';

CREATE TABLE IF NOT EXISTS public.cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_session_id uuid NOT NULL REFERENCES public.cash_sessions(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK(movement_type IN ('cash_in','cash_out','cash_drop','refund')),
  amount numeric(14,2) NOT NULL CHECK(amount > 0),
  reason text NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Atomic, idempotent order creation used by online POS and offline replay.
CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_client_request_id uuid,
  p_customer_name text,
  p_notes text,
  p_service_type text,
  p_table_id uuid,
  p_items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user uuid := auth.uid();
DECLARE v_order public.orders%ROWTYPE;
DECLARE v_item jsonb;
DECLARE v_product public.products%ROWTYPE;
DECLARE v_quantity integer;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_client_request_id IS NULL THEN RAISE EXCEPTION 'Request ID is required'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items)=0 THEN
    RAISE EXCEPTION 'Add at least one item';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE client_request_id=p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'total_amount',v_order.total_amount,'duplicate',true);
  END IF;

  INSERT INTO public.orders(order_number,cashier_id,opened_by,customer_name,notes,status,client_request_id,service_type,table_id)
  VALUES('',v_user,v_user,nullif(trim(p_customer_name),''),nullif(trim(p_notes),''),'unpaid',p_client_request_id,
    coalesce(p_service_type,'counter'),p_table_id)
  RETURNING * INTO v_order;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_quantity := (v_item->>'quantity')::integer;
    IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > 10000 THEN RAISE EXCEPTION 'Invalid item quantity'; END IF;
    SELECT * INTO v_product FROM public.products
      WHERE id=(v_item->>'product_id')::uuid AND is_active=true;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product is unavailable'; END IF;
    INSERT INTO public.order_items(order_id,product_id,product_name,unit_price,quantity,line_total)
    VALUES(v_order.id,v_product.id,v_product.name,v_product.unit_price,v_quantity,v_product.unit_price*v_quantity);
  END LOOP;

  SELECT * INTO v_order FROM public.orders WHERE id=v_order.id;
  RETURN jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'total_amount',v_order.total_amount,'duplicate',false);
EXCEPTION WHEN unique_violation THEN
  SELECT * INTO v_order FROM public.orders WHERE client_request_id=p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'total_amount',v_order.total_amount,'duplicate',true);
  END IF;
  RAISE;
END $$;

-- Atomic partial-payment recording. The order is only marked paid when fully settled.
CREATE OR REPLACE FUNCTION public.record_order_payment(
  p_order_id uuid,
  p_method public.payment_method,
  p_amount numeric,
  p_reference text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_order public.orders%ROWTYPE;
DECLARE v_paid numeric(14,2);
DECLARE v_due numeric(14,2);
DECLARE v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Payment must be greater than zero'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status='cancelled' THEN RAISE EXCEPTION 'Order is cancelled'; END IF;
  IF v_order.status='paid' THEN RAISE EXCEPTION 'Order is already fully paid'; END IF;
  IF v_order.cashier_id IS DISTINCT FROM v_user
    AND NOT public.has_role(v_user,'owner') THEN
    RAISE EXCEPTION 'You cannot record payment for this order';
  END IF;

  SELECT coalesce(sum(amount),0) INTO v_paid FROM public.payments WHERE order_id=p_order_id;
  v_due := v_order.total_amount-v_paid;
  IF p_amount > v_due THEN RAISE EXCEPTION 'Payment exceeds outstanding balance'; END IF;

  INSERT INTO public.payments(order_id,method,amount,reference,received_by)
  VALUES(p_order_id,p_method,p_amount,nullif(trim(p_reference),''),v_user);
  v_paid := v_paid+p_amount;

  IF v_paid >= v_order.total_amount THEN
    UPDATE public.orders SET status='paid',paid_at=now(),payment_method=p_method,closed_at=now()
    WHERE id=p_order_id;
  END IF;

  RETURN jsonb_build_object('order_id',p_order_id,'paid_amount',v_paid,
    'outstanding_amount',greatest(v_order.total_amount-v_paid,0),
    'status',CASE WHEN v_paid>=v_order.total_amount THEN 'paid' ELSE 'pending_payment' END);
END $$;

-- Secure access defaults for new operational tables.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'dining_areas','restaurant_tables','preparation_tickets','preparation_ticket_items',
    'ingredients','recipes','recipe_ingredients','ingredient_transactions','suppliers',
    'purchase_orders','purchase_order_items','staff_shifts','cash_sessions','cash_movements'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',t||'_authenticated_read',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.has_role(auth.uid(), ''owner'')) WITH CHECK (public.has_role(auth.uid(), ''owner''))',t||'_owner_manage',t);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.create_order_with_items(uuid,text,text,text,uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_order_payment(uuid,public.payment_method,numeric,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.create_order_with_items(uuid,text,text,text,uuid,jsonb) FROM PUBLIC,anon;
REVOKE EXECUTE ON FUNCTION public.record_order_payment(uuid,public.payment_method,numeric,text) FROM PUBLIC,anon;

-- Only the database functions may perform these privileged workflows.
REVOKE INSERT, UPDATE, DELETE ON public.payments FROM authenticated;
