import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Category = z.enum(["rent", "salaries", "utilities", "stock_purchase", "transport", "other"]);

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

async function writeAudit(supabase: any, userId: string, action: string, metadata: any = {}) {
  await supabase.from("audit_logs").insert({ user_id: userId, action, metadata });
}

const ExpenseInput = z.object({
  category: Category,
  amount: z.number().nonnegative().max(99999999),
  description: z.string().trim().max(500).optional().nullable(),
  spent_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const createExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => ExpenseInput.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data: created, error } = await supabase
      .from("expenses")
      .insert({
        category: data.category,
        amount: data.amount,
        description: data.description?.trim() || null,
        spent_on: data.spent_on,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await writeAudit(supabase, userId, "expense.create", {
      expense_id: created.id,
      category: data.category,
      amount: data.amount,
    });
    return { id: created.id };
  });

export const updateExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    ExpenseInput.extend({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { error } = await supabase
      .from("expenses")
      .update({
        category: data.category,
        amount: data.amount,
        description: data.description?.trim() || null,
        spent_on: data.spent_on,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, userId, "expense.update", { expense_id: data.id });
    return { ok: true };
  });

export const deleteExpense = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { error } = await supabase.from("expenses").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, userId, "expense.delete", { expense_id: data.id });
    return { ok: true };
  });
