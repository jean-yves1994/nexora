import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function writeAudit(
  supabase: any,
  userId: string,
  action: string,
  metadata: Record<string, unknown> = {},
) {
  await supabase.from("audit_logs").insert({ user_id: userId, action, metadata });
}

const CartItem = z.object({
  product_id: z.string().uuid(),
  quantity: z.number().int().positive().max(10000),
});

export const createOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        customer_name: z.string().trim().max(120).optional().nullable(),
        notes: z.string().trim().max(500).optional().nullable(),
        items: z.array(CartItem).min(1, "Add at least one item"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Load products to snapshot name + price
    const ids = Array.from(new Set(data.items.map((i) => i.product_id)));
    const { data: products, error: pErr } = await supabase
      .from("products")
      .select("id, name, unit_price, is_active")
      .in("id", ids);
    if (pErr) throw new Error(pErr.message);
    const byId = new Map((products ?? []).map((p: any) => [p.id, p]));
    for (const id of ids) {
      const p = byId.get(id);
      if (!p) throw new Error("Product not found");
      if (!p.is_active) throw new Error(`Product "${p.name}" is inactive`);
    }

    // Create order
    const { data: order, error: oErr } = await supabase
      .from("orders")
      .insert({
        order_number: "", // trigger assigns ORD-XXXXXX
        cashier_id: userId,
        customer_name: data.customer_name?.trim() || null,
        notes: data.notes?.trim() || null,
        status: "unpaid",
      })
      .select("id, order_number")
      .single();
    if (oErr) throw new Error(oErr.message);

    // Insert items
    const rows = data.items.map((it) => {
      const p: any = byId.get(it.product_id)!;
      const unit = Number(p.unit_price);
      return {
        order_id: order.id,
        product_id: it.product_id,
        product_name: p.name,
        unit_price: unit,
        quantity: it.quantity,
        line_total: unit * it.quantity,
      };
    });
    const { error: iErr } = await supabase.from("order_items").insert(rows);
    if (iErr) {
      await supabase.from("orders").delete().eq("id", order.id);
      throw new Error(iErr.message);
    }

    await writeAudit(supabase, userId, "order.create", {
      order_id: order.id,
      order_number: order.order_number,
      item_count: rows.length,
    });

    return { id: order.id, order_number: order.order_number };
  });

export const cancelOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        reason: z.string().trim().min(1).max(300),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: order, error: gErr } = await supabase
      .from("orders")
      .select("status, order_number")
      .eq("id", data.id)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!order) throw new Error("Order not found");
    if (order.status === "paid") throw new Error("Cannot cancel a paid order");
    if (order.status === "cancelled") throw new Error("Order already cancelled");

    const { error } = await supabase
      .from("orders")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancelled_reason: data.reason,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "order.cancel", {
      order_id: data.id,
      order_number: order.order_number,
      reason: data.reason,
    });
    return { ok: true };
  });
