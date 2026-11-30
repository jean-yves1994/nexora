import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Printer, X, RefreshCw, CreditCard } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { formatRWF } from "@/lib/format";
import { saveOfflinePayment, listOfflinePayments, removeOfflinePayment, updateOfflinePayment, type OfflinePayment } from "@/lib/offline-store";
import { cancelOrder } from "@/lib/orders.functions";
import { markOrderPaid } from "@/lib/payments.functions";
import {
  printCustomerBill, printBarTicket, printThermalReceipt, printThermalBarTicket,
  type PrintableOrder,
} from "@/lib/printing";

export const Route = createFileRoute("/_authenticated/orders")({
  head: () => ({ meta: [{ title: "Orders" }] }),
  component: OrdersPage,
});

type PaymentMethod = "cash" | "mtn_momo" | "airtel_money" | "card";

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "mtn_momo", label: "MTN MoMo" },
  { value: "airtel_money", label: "Airtel Money" },
  { value: "card", label: "Card" },
];

type OrderRow = {
  id: string;
  order_number: string;
  status: "unpaid" | "pending_payment" | "paid" | "cancelled";
  total_amount: number;
  customer_name: string | null;
  notes: string | null;
  created_at: string;
  paid_at?: string | null;
  payment_method?: PaymentMethod | null;
};

type PaymentHistory = { id: string; amount: number; method: PaymentMethod; reference: string | null; confirmed_at: string | null; confirmed_by: string | null };

type OrderItem = {
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
};

const STATUS_COLORS: Record<OrderRow["status"], string> = {
  unpaid: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30",
  pending_payment: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  paid: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  cancelled: "bg-muted text-muted-foreground border-border",
};

const STATUS_LABEL: Record<OrderRow["status"], string> = {
  unpaid: "Not Paid",
  pending_payment: "Pending",
  paid: "Paid",
  cancelled: "Cancelled",
};

function OrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [cancelTarget, setCancelTarget] = useState<OrderRow | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [payTarget, setPayTarget] = useState<OrderRow | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [payAmount, setPayAmount] = useState<string>("");
  const [payReference, setPayReference] = useState("");
  const [paidAmount, setPaidAmount] = useState(0);
  const [balanceDue, setBalanceDue] = useState(0);
  const [paymentHistory, setPaymentHistory] = useState<PaymentHistory[]>([]);
  const [busy, setBusy] = useState(false);
  const [isPaymentManager, setIsPaymentManager] = useState(false);
  const [roleChecked, setRoleChecked] = useState(false);
  const [pendingPaymentSyncCount, setPendingPaymentSyncCount] = useState(0);

  const cancelOrderFn = useServerFn(cancelOrder);
  const markPaidFn = useServerFn(markOrderPaid);

  async function load() {
    setLoading(true);
    let q = supabase
      .from("orders")
      .select("id, order_number, status, total_amount, customer_name, notes, created_at, paid_at, payment_method")
      .order("created_at", { ascending: false })
      .limit(200);
    if (statusFilter !== "all") q = q.eq("status", statusFilter as any);
    const { data, error } = await q;
    if (error) toast.error(error.message);
    setOrders((data ?? []) as any);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const currentUser = sessionData.session?.user;
      if (!currentUser) { if (active) setRoleChecked(true); return; }
      const roleCacheKey = "nexora-payment-manager:" + currentUser.id;
      const { data, error } = await supabase.from("user_roles").select("role")
        .eq("user_id", currentUser.id).in("role", ["owner", "manager"]).limit(1).maybeSingle();
      const allowed = error && !navigator.onLine
        ? window.localStorage.getItem(roleCacheKey) === "true"
        : !!data;
      if (!error) window.localStorage.setItem(roleCacheKey, String(!!data));
      if (active) {
        setIsPaymentManager(allowed);
        setRoleChecked(true);
        const queued = await listOfflinePayments();
        setPendingPaymentSyncCount(queued.length);
      }
    })();
    return () => { active = false; };
  }, []);

  async function syncOfflinePayments() {
    if (!isPaymentManager) return;
    const queued = await listOfflinePayments();
    setPendingPaymentSyncCount(queued.length);
    if (!navigator.onLine) return;
    for (const payment of queued) {
      try {
        await markPaidFn({ data: {
          order_id: payment.orderId,
          method: payment.method,
          amount: payment.amount,
          reference: payment.reference,
          request_id: payment.requestId,
        } });
        await removeOfflinePayment(payment.requestId);
        toast.success(`Verified payment for ${payment.orderNumber} synced`);
      } catch (error: any) {
        await updateOfflinePayment({ ...payment, syncStatus: "failed", lastError: error?.message ?? "Sync failed" });
      }
    }
    const remaining = await listOfflinePayments();
    setPendingPaymentSyncCount(remaining.length);
    if (queued.length !== remaining.length) await load();
  }

  useEffect(() => {
    if (!isPaymentManager) return;
    void syncOfflinePayments();
    const onOnline = () => { void syncOfflinePayments(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPaymentManager]);

  async function fetchItems(orderId: string): Promise<OrderItem[]> {
    const { data, error } = await supabase
      .from("order_items")
      .select("product_name, unit_price, quantity, line_total")
      .eq("order_id", orderId)
      .order("created_at");
    if (error) {
      toast.error(error.message);
      return [];
    }
    return (data ?? []) as any;
  }

  async function reprint(order: OrderRow, kind: "bill" | "bar" | "thermal" | "thermal-bar") {
    const items = await fetchItems(order.id);
    const printable: PrintableOrder = {
      order_number: order.order_number,
      status: order.status,
      customer_name: order.customer_name,
      notes: order.notes,
      created_at: order.created_at,
      total_amount: Number(order.total_amount),
      items: items.map((i) => ({ ...i, unit_price: Number(i.unit_price), line_total: Number(i.line_total) })),
      payment_method: order.payment_method ?? null,
      paid_at: order.paid_at ?? null,
    };
    if (kind === "bill") printCustomerBill(printable);
    else if (kind === "bar") printBarTicket(printable);
    else if (kind === "thermal") printThermalReceipt(printable);
    else printThermalBarTicket(printable);
  }

  async function openPay(order: OrderRow) {
    setPayTarget(order);
    setPayMethod("cash");
    setPayReference("");
    const { data, error } = await supabase.from("payments").select("id, amount, method, reference, confirmed_at, confirmed_by").eq("order_id", order.id).order("created_at", { ascending: true });
    if (error) { toast.error("Could not load payment history: " + error.message); setPayTarget(null); return; }
    const history = (data ?? []) as PaymentHistory[];
    setPaymentHistory(history);
    const alreadyPaid = history.reduce((sum, payment) => sum + Number(payment.amount), 0);
    const remaining = Math.max(Number(order.total_amount) - alreadyPaid, 0);
    setPaidAmount(alreadyPaid);
    setBalanceDue(remaining);
    setPayAmount(String(remaining));
  }

  async function confirmPay() {
    if (!payTarget) return;
    const amount = parseFloat(payAmount);
    if (!isPaymentManager) { toast.error("Only the owner/manager can confirm payments"); return; }
    if (isNaN(amount) || amount <= 0 || amount > balanceDue) {
      toast.error("Enter an amount greater than zero and no more than the outstanding balance");
      return;
    }
    setBusy(true);
    const requestId = crypto.randomUUID();
    try {
      if (!navigator.onLine) {
        const pending: OfflinePayment = {
          requestId,
          orderId: payTarget.id,
          orderNumber: payTarget.order_number,
          method: payMethod,
          amount,
          reference: payReference.trim() || null,
          createdAt: new Date().toISOString(),
          syncStatus: "pending",
        };
        await saveOfflinePayment(pending);
        const queued = await listOfflinePayments();
        setPendingPaymentSyncCount(queued.length);
        toast.warning("Saved locally — awaiting sync. Nexora has NOT recorded this payment yet.");
        setPayTarget(null);
        return;
      }
      const paymentResult = await markPaidFn({
        data: {
          order_id: payTarget.id,
          method: payMethod,
          amount,
          reference: payReference.trim() || null,
          request_id: requestId,
        },
      });
      const fullyPaid = (paymentResult as any)?.status === "paid";
      toast.success(fullyPaid ? `${payTarget.order_number} fully paid` : `Partial payment recorded for ${payTarget.order_number}`);
      const items = await fetchItems(payTarget.id);
      printThermalReceipt({
        order_number: payTarget.order_number,
        status: fullyPaid ? "paid" : "pending_payment",
        customer_name: payTarget.customer_name,
        notes: payTarget.notes,
        created_at: payTarget.created_at,
        total_amount: Number(payTarget.total_amount),
        items: items.map((i) => ({ ...i, unit_price: Number(i.unit_price), line_total: Number(i.line_total) })),
        payment_method: payMethod,
        paid_at: fullyPaid ? new Date().toISOString() : null,
        payment_reference: payReference.trim() || null,
      });
      setPayTarget(null);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to record payment");
    } finally {
      setBusy(false);
    }
  }


  async function confirmCancel() {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      toast.error("Reason is required");
      return;
    }
    setBusy(true);
    try {
      await cancelOrderFn({ data: { id: cancelTarget.id, reason: cancelReason.trim() } });
      toast.success(`${cancelTarget.order_number} cancelled`);
      setCancelTarget(null);
      setCancelReason("");
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to cancel");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Orders</h1>
          <p className="text-sm text-muted-foreground">
            Recent orders. Payment confirmations are restricted to the owner/manager and are recorded only after external verification.
          </p>
        </div>
        <div className="flex items-center gap-2">
        {pendingPaymentSyncCount > 0 && <Badge variant="outline">{pendingPaymentSyncCount} payment(s) awaiting sync</Badge>}
        <Button variant="outline" size="sm" onClick={() => { void syncOfflinePayments(); void load(); }} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["all", "unpaid", "pending_payment", "paid", "cancelled"] as const).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={statusFilter === s ? "default" : "outline"}
            onClick={() => setStatusFilter(s)}
          >
            {s === "all" ? "All" : STATUS_LABEL[s as OrderRow["status"]]}
          </Button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{orders.length} order(s)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="font-mono text-xs">{o.order_number}</TableCell>
                    <TableCell>{o.customer_name ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_COLORS[o.status]}>
                        {STATUS_LABEL[o.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {formatRWF(o.total_amount)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(o.created_at).toLocaleString("en-GB")}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1 flex-wrap">
                        {isPaymentManager && o.status !== "paid" && o.status !== "cancelled" && (
                          <Button
                            size="sm"
                            onClick={() => openPay(o)}
                            title="Confirm payment"
                          >
                            <CreditCard className="h-4 w-4 mr-1" /> Pay
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => reprint(o, "thermal")}
                          title="Thermal receipt (58mm)"
                        >
                          <Printer className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => reprint(o, "bill")}
                          title="A4 customer bill"
                        >
                          A4
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => reprint(o, "thermal-bar")}
                          title="Bar ticket"
                        >
                          Bar
                        </Button>
                        {o.status !== "paid" && o.status !== "cancelled" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            onClick={() => {
                              setCancelTarget(o);
                              setCancelReason("");
                            }}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {orders.length === 0 && !loading && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      No orders yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel order {cancelTarget?.order_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reason">Reason</Label>
            <Input
              id="reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Customer changed mind"
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelTarget(null)} disabled={busy}>
              Keep order
            </Button>
            <Button variant="destructive" onClick={confirmCancel} disabled={busy}>
              Cancel order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!payTarget} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm payment · {payTarget?.order_number}</DialogTitle>
            <DialogDescription>
              Total order value: <strong>{payTarget ? formatRWF(payTarget.total_amount) : ""}</strong>. Already confirmed: <strong>{formatRWF(paidAmount)}</strong>. Remaining balance: <strong>{formatRWF(balanceDue)}</strong>. Partial payments are allowed.
              <span className="block mt-2 text-sm">Customer payments happen outside Nexora. Confirm only after independently checking that the funds were received. Nexora does not collect or verify the payment.</span>
              <span className="block mt-1 text-sm">Kitchen and bar preparation can continue independently of payment status.</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {paymentHistory.length > 0 && <div className="rounded-md border p-3 space-y-2"><p className="text-sm font-medium">Confirmed payment history</p>{paymentHistory.map((payment) => <div key={payment.id} className="flex justify-between gap-3 text-xs"><span>{payment.method.replace(/_/g, " ")} · {payment.confirmed_at ? new Date(payment.confirmed_at).toLocaleString("en-GB") : "Recorded"}{payment.reference ? ` · Ref: ${payment.reference}` : ""}</span><strong>{formatRWF(payment.amount)}</strong></div>)}</div>}
            <p className="text-xs text-muted-foreground">Only an owner/manager can confirm a payment. Offline entries remain pending until the server accepts them.</p>
            <div>
              <Label>Payment method</Label>
              <Select value={payMethod} onValueChange={(v) => setPayMethod(v as PaymentMethod)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_OPTIONS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="pay-amount">Externally received amount (RWF)</Label>
              <Input
                id="pay-amount"
                type="number"
                inputMode="decimal"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
            </div>
            {payMethod !== "cash" && (
              <div>
                <Label htmlFor="pay-ref">Reference (optional)</Label>
                <Input
                  id="pay-ref"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder={payMethod === "card" ? "Last 4 / approval" : "Transaction ID"}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPayTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={confirmPay} disabled={busy || !isPaymentManager || !roleChecked}>
              <CreditCard className="h-4 w-4 mr-2" /> Confirm verified payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
