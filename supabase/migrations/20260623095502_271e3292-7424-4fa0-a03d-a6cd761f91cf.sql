
-- Deduct stock on paid
CREATE OR REPLACE FUNCTION public.deduct_stock_on_paid()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'paid' AND (OLD.status IS DISTINCT FROM 'paid') THEN
    INSERT INTO public.inventory_transactions (product_id, type, quantity, reason, user_id, reference_order_id)
    SELECT
      oi.product_id,
      'sale'::public.inventory_txn_type,
      -oi.quantity,
      'Sale ' || NEW.order_number,
      NEW.cashier_id,
      NEW.id
    FROM public.order_items oi
    WHERE oi.order_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.deduct_stock_on_paid() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_deduct_stock_on_paid ON public.orders;
CREATE TRIGGER trg_deduct_stock_on_paid
  AFTER UPDATE OF status ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.deduct_stock_on_paid();

-- Lock paid order items
CREATE OR REPLACE FUNCTION public.prevent_paid_order_item_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_status public.order_status;
  v_order UUID;
BEGIN
  v_order := COALESCE(NEW.order_id, OLD.order_id);
  SELECT status INTO v_status FROM public.orders WHERE id = v_order;
  IF v_status = 'paid' THEN
    RAISE EXCEPTION 'Cannot modify items of a paid order';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_paid_order_items ON public.order_items;
CREATE TRIGGER trg_lock_paid_order_items
  BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_paid_order_item_changes();
