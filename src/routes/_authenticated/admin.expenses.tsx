import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plus, Trash2, Pencil } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { formatRWF } from "@/lib/format";
import {
  createExpense, updateExpense, deleteExpense,
} from "@/lib/expenses.functions";
import { listExpenses } from "@/lib/reports.functions";

export const Route = createFileRoute("/_authenticated/admin/expenses")({
  ssr: false,
  head: () => ({ meta: [{ title: "Expenses" }] }),
  beforeLoad: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) throw redirect({ to: "/auth" });
    const { data: roles } = await supabase
      .from("user_roles").select("role").eq("user_id", u.user.id);
    if (!(roles ?? []).some((r) => r.role === "owner")) {
      throw redirect({ to: "/account" });
    }
  },
  component: ExpensesPage,
});

type Category = "rent" | "salaries" | "utilities" | "stock_purchase" | "transport" | "other";

const CATEGORY_OPTIONS: { value: Category; label: string }[] = [
  { value: "rent", label: "Rent" },
  { value: "salaries", label: "Salaries" },
  { value: "utilities", label: "Utilities" },
  { value: "stock_purchase", label: "Stock Purchase" },
  { value: "transport", label: "Transport" },
  { value: "other", label: "Other" },
];

const CATEGORY_LABEL: Record<Category, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((c) => [c.value, c.label]),
) as any;

type ExpenseRow = {
  id: string;
  category: Category;
  amount: number;
  description: string | null;
  spent_on: string;
  created_at: string;
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function ExpensesPage() {
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // form
  const [category, setCategory] = useState<Category>("other");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [spentOn, setSpentOn] = useState(todayISO());

  const listFn = useServerFn(listExpenses);
  const createFn = useServerFn(createExpense);
  const updateFn = useServerFn(updateExpense);
  const deleteFn = useServerFn(deleteExpense);

  async function load() {
    setLoading(true);
    try {
      const data = await listFn({ data: undefined as any });
      setRows((data ?? []) as any);
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  function openCreate() {
    setEditing(null);
    setCategory("other"); setAmount(""); setDescription(""); setSpentOn(todayISO());
    setOpen(true);
  }

  function openEdit(r: ExpenseRow) {
    setEditing(r);
    setCategory(r.category);
    setAmount(String(r.amount));
    setDescription(r.description ?? "");
    setSpentOn(r.spent_on);
    setOpen(true);
  }

  async function save() {
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt < 0) { toast.error("Enter a valid amount"); return; }
    setBusy(true);
    try {
      const payload = {
        category, amount: amt,
        description: description.trim() || null,
        spent_on: spentOn,
      };
      if (editing) await updateFn({ data: { id: editing.id, ...payload } });
      else await createFn({ data: payload });
      toast.success(editing ? "Expense updated" : "Expense added");
      setOpen(false);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally { setBusy(false); }
  }

  async function remove(r: ExpenseRow) {
    if (!confirm(`Delete expense of ${formatRWF(r.amount)}?`)) return;
    try {
      await deleteFn({ data: { id: r.id } });
      toast.success("Deleted");
      await load();
    } catch (e: any) { toast.error(e?.message ?? "Failed"); }
  }

  const total = rows.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Expenses</h1>
          <p className="text-sm text-muted-foreground">Track business expenses by category.</p>
        </div>
        <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> New expense</Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {rows.length} record(s) · Total {formatRWF(total)}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-sm">{r.spent_on}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{CATEGORY_LABEL[r.category]}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground max-w-md truncate">
                      {r.description ?? "—"}
                    </TableCell>
                    <TableCell className="text-right font-medium">{formatRWF(r.amount)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(r)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(r)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!rows.length && !loading && (
                  <TableRow><TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No expenses yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit expense" : "New expense"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as Category)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="amount">Amount (RWF)</Label>
              <Input id="amount" type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="spent">Date</Label>
              <Input id="spent" type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="desc">Description</Label>
              <Textarea id="desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy}>{editing ? "Save" : "Add expense"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
