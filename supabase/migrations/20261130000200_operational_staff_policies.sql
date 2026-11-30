-- Grant operational permissions to the appropriate staff roles.
CREATE POLICY "Managers manage dining areas"
ON public.dining_areas FOR ALL TO authenticated
USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'))
WITH CHECK (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Managers and waiters manage tables"
ON public.restaurant_tables FOR ALL TO authenticated
USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager') OR public.has_role(auth.uid(),'waiter'))
WITH CHECK (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager') OR public.has_role(auth.uid(),'waiter'));

CREATE POLICY "Kitchen and bar staff update tickets"
ON public.preparation_tickets FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager')
  OR (station='kitchen' AND public.has_role(auth.uid(),'chef'))
  OR (station='bar' AND public.has_role(auth.uid(),'bartender'))
)
WITH CHECK (
  public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager')
  OR (station='kitchen' AND public.has_role(auth.uid(),'chef'))
  OR (station='bar' AND public.has_role(auth.uid(),'bartender'))
);

CREATE POLICY "Kitchen and bar staff update ticket items"
ON public.preparation_ticket_items FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager')
  OR EXISTS (
    SELECT 1 FROM public.preparation_tickets t
    WHERE t.id=ticket_id AND (
      (t.station='kitchen' AND public.has_role(auth.uid(),'chef'))
      OR (t.station='bar' AND public.has_role(auth.uid(),'bartender'))
    )
  )
)
WITH CHECK (
  public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager')
  OR EXISTS (
    SELECT 1 FROM public.preparation_tickets t
    WHERE t.id=ticket_id AND (
      (t.station='kitchen' AND public.has_role(auth.uid(),'chef'))
      OR (t.station='bar' AND public.has_role(auth.uid(),'bartender'))
    )
  )
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ingredients','recipes','recipe_ingredients','ingredient_transactions','suppliers','purchase_orders','purchase_order_items']
  LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.has_role(auth.uid(), ''owner'') OR public.has_role(auth.uid(), ''manager'') OR public.has_role(auth.uid(), ''inventory_manager'')) WITH CHECK (public.has_role(auth.uid(), ''owner'') OR public.has_role(auth.uid(), ''manager'') OR public.has_role(auth.uid(), ''inventory_manager''))',
      t||'_inventory_staff_manage',t
    );
  END LOOP;
END $$;

CREATE POLICY "Managers manage staff shifts"
ON public.staff_shifts FOR ALL TO authenticated
USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'))
WITH CHECK (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Managers manage cash sessions"
ON public.cash_sessions FOR ALL TO authenticated
USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'))
WITH CHECK (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Managers manage cash movements"
ON public.cash_movements FOR ALL TO authenticated
USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'))
WITH CHECK (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'manager'));
