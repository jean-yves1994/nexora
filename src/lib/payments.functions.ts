import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const PaymentMethod = z.enum(["cash", "mtn_momo", "airtel_money", "card"]);

export const markOrderPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({
      order_id: z.string().uuid(),
      method: PaymentMethod,
      amount: z.number().positive().max(99999999),
      reference: z.string().trim().max(120).optional().nullable(),
      request_id: z.string().uuid(),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: result, error } = await (supabase as any).rpc("record_order_payment", {
      p_order_id: data.order_id,
      p_method: data.method,
      p_amount: data.amount,
      p_reference: data.reference?.trim() || null,
      p_request_id: data.request_id,
    });
    if (error) throw new Error(error.message);
    return { ok: true, ...(result as Record<string, unknown>) };
  });
