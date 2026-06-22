import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertOwner(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "owner")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: owner role required");
}

async function writeAudit(
  supabase: any,
  userId: string,
  action: string,
  metadata: Record<string, unknown> = {},
) {
  await supabase.from("audit_logs").insert({ user_id: userId, action, metadata });
}

const ProductInput = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(60).optional().nullable(),
  category_id: z.string().uuid(),
  unit_price: z.number().nonnegative().max(99999999),
  cost_price: z.number().nonnegative().max(99999999),
  low_stock_threshold: z.number().int().min(0).max(1000000),
  is_active: z.boolean(),
});

export const createProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ProductInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { data: created, error } = await supabase
      .from("products")
      .insert({
        name: data.name,
        sku: data.sku?.trim() || null,
        category_id: data.category_id,
        unit_price: data.unit_price,
        cost_price: data.cost_price,
        low_stock_threshold: data.low_stock_threshold,
        is_active: data.is_active,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "product.create", {
      product_id: created.id,
      name: data.name,
    });
    return { id: created.id };
  });

export const updateProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    ProductInput.extend({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { error } = await supabase
      .from("products")
      .update({
        name: data.name,
        sku: data.sku?.trim() || null,
        category_id: data.category_id,
        unit_price: data.unit_price,
        cost_price: data.cost_price,
        low_stock_threshold: data.low_stock_threshold,
        is_active: data.is_active,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "product.update", {
      product_id: data.id,
      name: data.name,
    });
    return { ok: true };
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { error } = await supabase.from("products").delete().eq("id", data.id);
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "product.delete", { product_id: data.id });
    return { ok: true };
  });

export const recordStockIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        product_id: z.string().uuid(),
        quantity: z.number().int().positive().max(1000000),
        unit_cost: z.number().nonnegative().max(99999999).optional().nullable(),
        reason: z.string().trim().max(300).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { error } = await supabase.from("inventory_transactions").insert({
      product_id: data.product_id,
      type: "stock_in",
      quantity: data.quantity,
      unit_cost: data.unit_cost ?? null,
      reason: data.reason?.trim() || null,
      user_id: userId,
    });
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "inventory.stock_in", {
      product_id: data.product_id,
      quantity: data.quantity,
    });
    return { ok: true };
  });

export const recordAdjustment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        product_id: z.string().uuid(),
        quantity: z
          .number()
          .int()
          .refine((v) => v !== 0, "Quantity cannot be zero")
          .refine((v) => Math.abs(v) <= 1000000, "Too large"),
        reason: z.string().trim().min(1).max(300),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { error } = await supabase.from("inventory_transactions").insert({
      product_id: data.product_id,
      type: "adjustment",
      quantity: data.quantity,
      reason: data.reason.trim(),
      user_id: userId,
    });
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "inventory.adjustment", {
      product_id: data.product_id,
      quantity: data.quantity,
      reason: data.reason,
    });
    return { ok: true };
  });
