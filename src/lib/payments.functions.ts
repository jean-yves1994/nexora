import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PaymentMethod = z.enum(["cash", "mtn_momo", "airtel_money", "card"]);

export const markOrderPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        order_id: z.string().uuid(),
        method: PaymentMethod,
        amount: z.number().nonnegative().max(99999999),
        reference: z.string().trim().max(120).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: order, error: oErr } = await supabase
      .from("orders")
      .select("id, order_number, status, total_amount")
      .eq("id", data.order_id)
      .maybeSingle();
    if (oErr) throw new Error(oErr.message);
    if (!order) throw new Error("Order not found");
    if (order.status === "paid") throw new Error("Order already paid");
    if (order.status === "cancelled") throw new Error("Order is cancelled");

    // Record payment
    const { error: pErr } = await supabase.from("payments").insert({
      order_id: data.order_id,
      method: data.method,
      amount: data.amount,
      reference: data.reference?.trim() || null,
      received_by: userId,
    });
    if (pErr) throw new Error(pErr.message);

    // Mark paid (trigger will deduct stock automatically)
    const { error: uErr } = await supabase
      .from("orders")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        payment_method: data.method,
      })
      .eq("id", data.order_id);
    if (uErr) throw new Error(uErr.message);

    await supabase.from("audit_logs").insert({
      user_id: userId,
      action: "order.paid",
      metadata: {
        order_id: data.order_id,
        order_number: order.order_number,
        method: data.method,
        amount: data.amount,
      },
    });

    return { ok: true, order_number: order.order_number };
  });
