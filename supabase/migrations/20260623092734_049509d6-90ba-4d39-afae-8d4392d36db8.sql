
-- Tighten orders UPDATE policy
DROP POLICY IF EXISTS "Authenticated can update orders" ON public.orders;
CREATE POLICY "Cashiers update own, owners all" ON public.orders
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'owner') OR cashier_id = auth.uid())
  WITH CHECK (public.has_role(auth.uid(), 'owner') OR cashier_id = auth.uid());

-- Tighten order_items policies (split ALL into specific)
DROP POLICY IF EXISTS "Authenticated can manage order items" ON public.order_items;
CREATE POLICY "Manage order items if own order or owner" ON public.order_items
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'owner')
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.cashier_id = auth.uid())
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'owner')
    OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.cashier_id = auth.uid())
  );

-- Revoke EXECUTE on internal trigger-only functions
REVOKE EXECUTE ON FUNCTION public.assign_order_number() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.recalculate_order_total() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.apply_inventory_transaction() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
