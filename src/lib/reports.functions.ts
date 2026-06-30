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

const Range = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

function dayBounds(from: string, to: string) {
  const fromIso = new Date(`${from}T00:00:00`).toISOString();
  const toIso = new Date(`${to}T23:59:59.999`).toISOString();
  return { fromIso, toIso };
}

export const getDashboardMetrics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfWeek.getDate() - ((startOfWeek.getDay() + 6) % 7)); // Monday
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    async function paidSum(since: Date) {
      const { data } = await supabase
        .from("orders")
        .select("total_amount")
        .eq("status", "paid")
        .gte("paid_at", since.toISOString());
      return (data ?? []).reduce((s: number, r: any) => s + Number(r.total_amount), 0);
    }
    async function expenseSum(since: Date) {
      const dateStr = since.toISOString().slice(0, 10);
      const { data } = await supabase
        .from("expenses")
        .select("amount")
        .gte("spent_on", dateStr);
      return (data ?? []).reduce((s: number, r: any) => s + Number(r.amount), 0);
    }

    const [salesToday, salesWeek, salesMonth, expensesMonth] = await Promise.all([
      paidSum(startOfDay),
      paidSum(startOfWeek),
      paidSum(startOfMonth),
      expenseSum(startOfMonth),
    ]);

    // Total revenue (all time, paid)
    const { data: revRows } = await supabase
      .from("orders")
      .select("total_amount")
      .eq("status", "paid");
    const totalRevenue = (revRows ?? []).reduce((s: number, r: any) => s + Number(r.total_amount), 0);

    // COGS-based profit estimation for current month
    const { data: monthItems } = await supabase
      .from("order_items")
      .select("quantity, unit_price, line_total, product:product_id(cost_price), order:order_id(status, paid_at)")
      .gte("created_at", startOfMonth.toISOString());
    let revenueMonth = 0,
      costMonth = 0;
    for (const it of (monthItems ?? []) as any[]) {
      if (it.order?.status !== "paid") continue;
      revenueMonth += Number(it.line_total);
      costMonth += Number(it.product?.cost_price ?? 0) * Number(it.quantity);
    }
    const grossProfitMonth = revenueMonth - costMonth;
    const netProfitMonth = grossProfitMonth - expensesMonth;

    // Top selling products (last 30 days)
    const last30 = new Date(now);
    last30.setDate(last30.getDate() - 30);
    const { data: topItems } = await supabase
      .from("order_items")
      .select("product_id, product_name, quantity, line_total, order:order_id(status, paid_at)")
      .gte("created_at", last30.toISOString());
    const byProduct = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const it of (topItems ?? []) as any[]) {
      if (it.order?.status !== "paid") continue;
      const cur = byProduct.get(it.product_id) ?? { name: it.product_name, qty: 0, revenue: 0 };
      cur.qty += Number(it.quantity);
      cur.revenue += Number(it.line_total);
      byProduct.set(it.product_id, cur);
    }
    const topProducts = [...byProduct.entries()]
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    // Low stock and inventory summary
    const { data: products } = await supabase
      .from("products")
      .select("id, name, stock_quantity, low_stock_threshold, is_active, category:category_id(name)")
      .eq("is_active", true)
      .order("name");
    const activeProducts = (products ?? []) as any[];
    const lowStockList = activeProducts
      .filter((p) => Number(p.stock_quantity) <= Number(p.low_stock_threshold))
      .slice(0, 20);
    const inventorySummary = {
      totalProducts: activeProducts.length,
      totalStock: activeProducts.reduce((s, p) => s + Number(p.stock_quantity), 0),
      lowStockCount: lowStockList.length,
    };
    const inventoryList = activeProducts
      .map((p) => ({
        id: p.id,
        name: p.name,
        stock_quantity: Number(p.stock_quantity),
        low_stock_threshold: Number(p.low_stock_threshold),
        category: p.category?.name ?? "",
        is_low: Number(p.stock_quantity) <= Number(p.low_stock_threshold),
      }))
      .sort((a, b) => b.stock_quantity - a.stock_quantity)
      .slice(0, 10);

    return {
      salesToday,
      salesWeek,
      salesMonth,
      totalRevenue,
      expensesMonth,
      grossProfitMonth,
      netProfitMonth,
      topProducts,
      lowStock: lowStockList,
      inventorySummary,
      inventoryList,
    };
  });

export const getSalesReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => Range.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { fromIso, toIso } = dayBounds(data.from, data.to);

    const { data: orders, error } = await supabase
      .from("orders")
      .select("id, order_number, status, total_amount, payment_method, paid_at, created_at, customer_name")
      .eq("status", "paid")
      .gte("paid_at", fromIso)
      .lte("paid_at", toIso)
      .order("paid_at", { ascending: false });
    if (error) throw new Error(error.message);

    const total = (orders ?? []).reduce((s: number, r: any) => s + Number(r.total_amount), 0);
    const byMethod: Record<string, number> = {};
    for (const o of orders ?? []) {
      const k = (o as any).payment_method ?? "unknown";
      byMethod[k] = (byMethod[k] ?? 0) + Number((o as any).total_amount);
    }
    return { orders: orders ?? [], total, byMethod };
  });

export const getExpenseReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => Range.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data: rows, error } = await supabase
      .from("expenses")
      .select("id, category, amount, description, spent_on, created_at")
      .gte("spent_on", data.from)
      .lte("spent_on", data.to)
      .order("spent_on", { ascending: false });
    if (error) throw new Error(error.message);
    const total = (rows ?? []).reduce((s: number, r: any) => s + Number(r.amount), 0);
    const byCategory: Record<string, number> = {};
    for (const r of rows ?? []) {
      byCategory[(r as any).category] = (byCategory[(r as any).category] ?? 0) + Number((r as any).amount);
    }
    return { expenses: rows ?? [], total, byCategory };
  });

export const getProfitReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => Range.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { fromIso, toIso } = dayBounds(data.from, data.to);

    const { data: items } = await supabase
      .from("order_items")
      .select("quantity, line_total, product:product_id(cost_price), order:order_id(status, paid_at)")
      .gte("created_at", fromIso)
      .lte("created_at", toIso);

    let revenue = 0,
      cost = 0;
    for (const it of (items ?? []) as any[]) {
      if (it.order?.status !== "paid") continue;
      revenue += Number(it.line_total);
      cost += Number(it.product?.cost_price ?? 0) * Number(it.quantity);
    }
    const { data: exp } = await supabase
      .from("expenses")
      .select("amount")
      .gte("spent_on", data.from)
      .lte("spent_on", data.to);
    const expenses = (exp ?? []).reduce((s: number, r: any) => s + Number(r.amount), 0);
    const grossProfit = revenue - cost;
    const netProfit = grossProfit - expenses;
    return { revenue, cost, grossProfit, expenses, netProfit };
  });

export const getInventoryReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data, error } = await supabase
      .from("products")
      .select("id, name, sku, stock_quantity, low_stock_threshold, unit_price, cost_price, is_active, category:category_id(name)")
      .order("name");
    if (error) throw new Error(error.message);
    return (data ?? []).map((p: any) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category?.name ?? "",
      stock_quantity: Number(p.stock_quantity),
      low_stock_threshold: Number(p.low_stock_threshold),
      unit_price: Number(p.unit_price),
      cost_price: Number(p.cost_price),
      stock_value: Number(p.stock_quantity) * Number(p.cost_price),
      is_active: p.is_active,
      is_low: Number(p.stock_quantity) <= Number(p.low_stock_threshold),
    }));
  });

export const listExpenses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);
    const { data, error } = await supabase
      .from("expenses")
      .select("id, category, amount, description, spent_on, created_at")
      .order("spent_on", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });
