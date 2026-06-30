import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { FileDown, FileSpreadsheet, Printer, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatRWF } from "@/lib/format";
import {
  getSalesReport, getExpenseReport, getProfitReport, getInventoryReport,
} from "@/lib/reports.functions";
import { exportToExcel, printHtmlReport } from "@/lib/export";

export const Route = createFileRoute("/_authenticated/admin/reports")({
  ssr: false,
  head: () => ({ meta: [{ title: "Reports" }] }),
  beforeLoad: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) throw redirect({ to: "/auth" });
    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", u.user.id);
    if (!(roles ?? []).some((r) => r.role === "owner")) throw redirect({ to: "/account" });
  },
  component: ReportsPage,
});

const BUSINESS_NAME = "Velvet Lounge Bar & Grill";

function todayISO() { return new Date().toISOString().slice(0, 10); }
function firstOfMonthISO() {
  const d = new Date(); d.setDate(1);
  return d.toISOString().slice(0, 10);
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function ReportsPage() {
  const [from, setFrom] = useState(firstOfMonthISO());
  const [to, setTo] = useState(todayISO());
  const [busy, setBusy] = useState<string | null>(null);
  const [sales, setSales] = useState<any | null>(null);
  const [expenses, setExpenses] = useState<any | null>(null);
  const [profit, setProfit] = useState<any | null>(null);
  const [inventory, setInventory] = useState<any[] | null>(null);

  const salesFn = useServerFn(getSalesReport);
  const expensesFn = useServerFn(getExpenseReport);
  const profitFn = useServerFn(getProfitReport);
  const inventoryFn = useServerFn(getInventoryReport);

  async function runSales() {
    setBusy("sales");
    try { setSales(await salesFn({ data: { from, to } })); }
    catch (e: any) { toast.error(e?.message); }
    finally { setBusy(null); }
  }
  async function runExpenses() {
    setBusy("expenses");
    try { setExpenses(await expensesFn({ data: { from, to } })); }
    catch (e: any) { toast.error(e?.message); }
    finally { setBusy(null); }
  }
  async function runProfit() {
    setBusy("profit");
    try { setProfit(await profitFn({ data: { from, to } })); }
    catch (e: any) { toast.error(e?.message); }
    finally { setBusy(null); }
  }
  async function runInventory() {
    setBusy("inventory");
    try { setInventory(await inventoryFn({ data: undefined as any })); }
    catch (e: any) { toast.error(e?.message); }
    finally { setBusy(null); }
  }

  function header(title: string, sub: string) {
    return `<div><strong>${escapeHtml(BUSINESS_NAME)}</strong></div><h1>${escapeHtml(title)}</h1><div class="muted">${escapeHtml(sub)}</div>`;
  }

  function printSales() {
    if (!sales) return;
    const rows = sales.orders.map((o: any) => `<tr>
      <td>${o.order_number}</td><td>${o.customer_name ?? "—"}</td>
      <td>${o.payment_method ?? "—"}</td>
      <td>${new Date(o.paid_at).toLocaleString("en-GB")}</td>
      <td class="right">${formatRWF(o.total_amount)}</td></tr>`).join("");
    const byMethod = Object.entries(sales.byMethod as Record<string, number>)
      .map(([k, v]) => `<tr><td>${k}</td><td class="right">${formatRWF(v)}</td></tr>`).join("");
    printHtmlReport("Sales Report", `
      ${header("Sales Report", `${from} → ${to}`)}
      <table><thead><tr><th>Order</th><th>Customer</th><th>Method</th><th>Paid at</th><th class="right">Total</th></tr></thead><tbody>${rows}</tbody></table>
      <h3 style="margin-top:24px;">By payment method</h3>
      <table><tbody>${byMethod}</tbody></table>
      <div class="totals">Total: ${formatRWF(sales.total)}</div>
    `);
  }
  function excelSales() {
    if (!sales) return;
    exportToExcel(`sales_${from}_${to}.xlsx`, {
      Orders: sales.orders.map((o: any) => ({
        Order: o.order_number, Customer: o.customer_name ?? "",
        Method: o.payment_method ?? "", "Paid At": o.paid_at, Total: Number(o.total_amount),
      })),
      "By Method": Object.entries(sales.byMethod).map(([k, v]) => ({ Method: k, Total: v })),
    });
  }

  function printExpenses() {
    if (!expenses) return;
    const rows = expenses.expenses.map((e: any) => `<tr>
      <td>${e.spent_on}</td><td>${e.category}</td><td>${escapeHtml(e.description ?? "")}</td>
      <td class="right">${formatRWF(e.amount)}</td></tr>`).join("");
    const byCat = Object.entries(expenses.byCategory as Record<string, number>)
      .map(([k, v]) => `<tr><td>${k}</td><td class="right">${formatRWF(v)}</td></tr>`).join("");
    printHtmlReport("Expense Report", `
      ${header("Expense Report", `${from} → ${to}`)}
      <table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th class="right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
      <h3 style="margin-top:24px;">By category</h3>
      <table><tbody>${byCat}</tbody></table>
      <div class="totals">Total: ${formatRWF(expenses.total)}</div>
    `);
  }
  function excelExpenses() {
    if (!expenses) return;
    exportToExcel(`expenses_${from}_${to}.xlsx`, {
      Expenses: expenses.expenses.map((e: any) => ({
        Date: e.spent_on, Category: e.category, Description: e.description ?? "", Amount: Number(e.amount),
      })),
      "By Category": Object.entries(expenses.byCategory).map(([k, v]) => ({ Category: k, Amount: v })),
    });
  }

  function printProfit() {
    if (!profit) return;
    printHtmlReport("Profit Report", `
      ${header("Profit Report", `${from} → ${to}`)}
      <table><tbody>
        <tr><td>Revenue</td><td class="right">${formatRWF(profit.revenue)}</td></tr>
        <tr><td>Cost of goods sold</td><td class="right">${formatRWF(profit.cost)}</td></tr>
        <tr><td><strong>Gross profit</strong></td><td class="right"><strong>${formatRWF(profit.grossProfit)}</strong></td></tr>
        <tr><td>Operating expenses</td><td class="right">${formatRWF(profit.expenses)}</td></tr>
        <tr><td><strong>Net profit</strong></td><td class="right"><strong>${formatRWF(profit.netProfit)}</strong></td></tr>
      </tbody></table>
    `);
  }
  function excelProfit() {
    if (!profit) return;
    exportToExcel(`profit_${from}_${to}.xlsx`, {
      Profit: [{
        From: from, To: to,
        Revenue: profit.revenue, COGS: profit.cost,
        "Gross Profit": profit.grossProfit, Expenses: profit.expenses,
        "Net Profit": profit.netProfit,
      }],
    });
  }

  function printInventory() {
    if (!inventory) return;
    const rows = inventory.map((p) => `<tr>
      <td>${escapeHtml(p.name)}</td><td>${escapeHtml(p.category)}</td>
      <td class="right">${p.stock_quantity}</td>
      <td class="right">${formatRWF(p.unit_price)}</td>
      <td class="right">${formatRWF(p.stock_value)}</td>
      <td>${p.is_low ? "LOW" : ""}</td></tr>`).join("");
    const totalValue = inventory.reduce((s, p) => s + Number(p.stock_value), 0);
    printHtmlReport("Inventory Report", `
      ${header("Inventory Report", new Date().toLocaleString("en-GB"))}
      <table><thead><tr><th>Product</th><th>Category</th><th class="right">Stock</th><th class="right">Price</th><th class="right">Value</th><th></th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">Total stock value: ${formatRWF(totalValue)}</div>
    `);
  }
  function excelInventory() {
    if (!inventory) return;
    exportToExcel(`inventory_${todayISO()}.xlsx`, {
      Inventory: inventory.map((p) => ({
        Product: p.name, SKU: p.sku ?? "", Category: p.category,
        Stock: p.stock_quantity, Threshold: p.low_stock_threshold,
        "Unit Price": p.unit_price, "Cost Price": p.cost_price,
        "Stock Value": p.stock_value, Low: p.is_low ? "Yes" : "No",
      })),
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="text-sm text-muted-foreground">Generate, print, and export business reports.</p>
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Date range</CardTitle></CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3 items-end">
            <div><Label htmlFor="from">From</Label><Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div><Label htmlFor="to">To</Label><Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="sales">
        <TabsList>
          <TabsTrigger value="sales">Sales</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
          <TabsTrigger value="profit">Profit</TabsTrigger>
          <TabsTrigger value="inventory">Inventory</TabsTrigger>
        </TabsList>

        <TabsContent value="sales">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Sales report</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" onClick={runSales} disabled={busy === "sales"}>
                  {busy === "sales" && <Loader2 className="h-3 w-3 mr-1 animate-spin" />} Generate
                </Button>
                <Button size="sm" variant="outline" onClick={printSales} disabled={!sales}><Printer className="h-3 w-3 mr-1" /> Print / PDF</Button>
                <Button size="sm" variant="outline" onClick={excelSales} disabled={!sales}><FileSpreadsheet className="h-3 w-3 mr-1" /> Excel</Button>
              </div>
            </CardHeader>
            <CardContent>
              {sales ? (
                <div className="space-y-2">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <Stat label="Total revenue" value={formatRWF(sales.total)} />
                    <Stat label="Orders" value={String(sales.orders.length)} />
                    <Stat label="Methods" value={String(Object.keys(sales.byMethod).length)} />
                  </div>
                  <div className="text-sm text-muted-foreground mt-2">
                    {Object.entries(sales.byMethod).map(([k, v]) => `${k}: ${formatRWF(v as number)}`).join(" · ")}
                  </div>
                </div>
              ) : <Empty />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="expenses">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Expense report</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" onClick={runExpenses} disabled={busy === "expenses"}>
                  {busy === "expenses" && <Loader2 className="h-3 w-3 mr-1 animate-spin" />} Generate
                </Button>
                <Button size="sm" variant="outline" onClick={printExpenses} disabled={!expenses}><Printer className="h-3 w-3 mr-1" /> Print / PDF</Button>
                <Button size="sm" variant="outline" onClick={excelExpenses} disabled={!expenses}><FileSpreadsheet className="h-3 w-3 mr-1" /> Excel</Button>
              </div>
            </CardHeader>
            <CardContent>
              {expenses ? (
                <div className="space-y-2">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Stat label="Total expenses" value={formatRWF(expenses.total)} />
                    <Stat label="Records" value={String(expenses.expenses.length)} />
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {Object.entries(expenses.byCategory).map(([k, v]) => `${k}: ${formatRWF(v as number)}`).join(" · ")}
                  </div>
                </div>
              ) : <Empty />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="profit">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Profit report</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" onClick={runProfit} disabled={busy === "profit"}>
                  {busy === "profit" && <Loader2 className="h-3 w-3 mr-1 animate-spin" />} Generate
                </Button>
                <Button size="sm" variant="outline" onClick={printProfit} disabled={!profit}><Printer className="h-3 w-3 mr-1" /> Print / PDF</Button>
                <Button size="sm" variant="outline" onClick={excelProfit} disabled={!profit}><FileSpreadsheet className="h-3 w-3 mr-1" /> Excel</Button>
              </div>
            </CardHeader>
            <CardContent>
              {profit ? (
                <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <Stat label="Revenue" value={formatRWF(profit.revenue)} />
                  <Stat label="COGS" value={formatRWF(profit.cost)} />
                  <Stat label="Gross profit" value={formatRWF(profit.grossProfit)} />
                  <Stat label="Expenses" value={formatRWF(profit.expenses)} />
                  <Stat label="Net profit" value={formatRWF(profit.netProfit)} highlight />
                </div>
              ) : <Empty />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="inventory">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Inventory report</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" onClick={runInventory} disabled={busy === "inventory"}>
                  {busy === "inventory" && <Loader2 className="h-3 w-3 mr-1 animate-spin" />} Generate
                </Button>
                <Button size="sm" variant="outline" onClick={printInventory} disabled={!inventory}><Printer className="h-3 w-3 mr-1" /> Print / PDF</Button>
                <Button size="sm" variant="outline" onClick={excelInventory} disabled={!inventory}><FileSpreadsheet className="h-3 w-3 mr-1" /> Excel</Button>
              </div>
            </CardHeader>
            <CardContent>
              {inventory ? (
                <div className="grid sm:grid-cols-3 gap-3">
                  <Stat label="Products" value={String(inventory.length)} />
                  <Stat label="Low stock" value={String(inventory.filter((p) => p.is_low).length)} />
                  <Stat label="Stock value" value={formatRWF(inventory.reduce((s, p) => s + Number(p.stock_value), 0))} />
                </div>
              ) : <Empty />}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-md border p-3 ${highlight ? "bg-primary/5 border-primary/30" : ""}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}
function Empty() {
  return <div className="text-sm text-muted-foreground py-6 text-center">Click <strong>Generate</strong> to run this report.</div>;
}
