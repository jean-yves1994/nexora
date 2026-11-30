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
    const { supabase, userId } = context;
    // The current Nexora role model has owner/cashier only. Until a distinct
    // manager role is introduced, the owner is the authorized payment verifier.
    const { data: canConfirm, error: roleError } = await (supabase as any).rpc("has_role", {
      _user_id: userId,
      _role: "owner",
    });
    if (roleError) throw new Error("Unable to verify payment permissions");
    if (!canConfirm) throw new Error("Only the owner/manager can confirm externally received payments");

    const { data: result, error } = await (supabase as any).rpc("record_verified_external_payment", {
      p_order_id: data.order_id,
      p_method: data.method,
      p_amount: data.amount,
      p_reference: data.reference?.trim() || null,
      p_request_id: data.request_id,
    });
    if (error) throw new Error(error.message);
    return { ok: true, ...(result as Record<string, unknown>) };
  });
