import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Search, Plus, Minus, Trash2, ShoppingCart, X, Utensils } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { formatRWF } from "@/lib/format";
import { cacheCatalogue, listOfflineOrders, readCatalogue, removeOfflineOrder, saveOfflineOrder, type OfflineOrder } from "@/lib/offline-store";

export const Route = createFileRoute("/_authenticated/pos")({
  head: () => ({ meta: [{ title: "Point of Sale" }] }),
  component: PosPage,
});

type Product = {
  id: string;
  name: string;
  sku: string | null;
  unit_price: number;
  stock_quantity: number;
  category_id: string;
  is_active: boolean;
  categories?: { name: string } | null;
};

type DiningTable = { id: string; table_number: string; status: string; current_order_id: string | null };

type CartLine = {
  product_id: string;
  name: string;
  unit_price: number;
  quantity: number;
};

function PosPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [activeCat, setActiveCat] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [isOnline, setIsOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(0);

  async function loadData() {
    try {
      const [{ data: prods, error: productsError }, { data: cats, error: categoriesError }, { data: tableRows, error: tablesError }] = await Promise.all([
        supabase
          .from("products")
          .select("id, name, sku, unit_price, stock_quantity, category_id, is_active, categories(name)")
          .eq("is_active", true)
          .order("name"),
        supabase.from("categories").select("id, name").order("name"),
        (supabase.from("restaurant_tables" as any) as any).select("id, table_number, status, current_order_id").in("status", ["available", "occupied", "billing_requested"]).order("table_number"),
      ]);
      if (productsError) throw productsError;
      if (categoriesError) throw categoriesError;
      if (tablesError) throw tablesError;
      setProducts((prods ?? []) as any);
      setCategories(cats ?? []);
      setTables((tableRows ?? []) as DiningTable[]);
      await cacheCatalogue((prods ?? []) as Product[], cats ?? []);
    } catch (error) {
      const cached = await readCatalogue<Product>().catch(() => null);
      if (cached) {
        setProducts(cached.products);
        setCategories(cached.categories);
        const { data: tableRows } = await (supabase.from("restaurant_tables" as any) as any).select("id, table_number, status, current_order_id").in("status", ["available", "occupied", "billing_requested"]).order("table_number");
        setTables((tableRows ?? []) as DiningTable[]);
        toast.warning("Using the last saved catalogue. Stock and prices may have changed.");
      } else {
        toast.error("Catalogue unavailable. Connect once to load products for offline use.");
      }
    }
    setQueuedCount(await listOfflineOrders().then((orders) => orders.length).catch(() => 0));
  }

  async function syncOfflineOrders() {
    if (!navigator.onLine) return;
    const pending = await listOfflineOrders().catch(() => []);
    setQueuedCount(pending.length);
    for (const order of pending) {
      try {
        await saveOfflineOrder({ ...order, syncStatus: "syncing" });
        const { error } = await (supabase as any).rpc("create_order_with_items", {
          p_client_request_id: order.requestId,
          p_customer_name: order.customerName,
          p_notes: order.notes,
          p_service_type: order.serviceType,
          p_table_id: order.tableId,
          p_items: order.items.map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
        });
        if (error) throw error;
        await removeOfflineOrder(order.requestId);
        toast.success(`Offline order ${order.requestId.slice(0, 8)} synchronized`);
      } catch (error: any) {
        await saveOfflineOrder({ ...order, syncStatus: "failed", lastError: error?.message ?? "Sync failed" });
        if (!navigator.onLine) break;
      }
    }
    setQueuedCount(await listOfflineOrders().then((orders) => orders.length).catch(() => 0));
  }

  useEffect(() => {
    loadData();
    const online = () => { setIsOnline(true); void loadData().then(syncOfflineOrders); };
    const offline = () => setIsOnline(false);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCat !== "all" && p.category_id !== activeCat) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, activeCat, search]);

  const total = cart.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);

  function addToCart(p: Product) {
    setCart((cur) => {
      const idx = cur.findIndex((l) => l.product_id === p.id);
      if (idx >= 0) {
        const copy = [...cur];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...cur,
        { product_id: p.id, name: p.name, unit_price: Number(p.unit_price), quantity: 1 },
      ];
    });
  }

  function changeQty(id: string, delta: number) {
    setCart((cur) =>
      cur
        .map((l) =>
          l.product_id === id ? { ...l, quantity: Math.max(0, l.quantity + delta) } : l,
        )
        .filter((l) => l.quantity > 0),
    );
  }

  function setQty(id: string, qty: number) {
    setCart((cur) =>
      cur
        .map((l) => (l.product_id === id ? { ...l, quantity: Math.max(0, qty) } : l))
        .filter((l) => l.quantity > 0),
    );
  }

  function removeLine(id: string) {
    setCart((cur) => cur.filter((l) => l.product_id !== id));
  }

  function clearAll() {
    setCart([]);
    setCustomerName("");
    setNotes("");
  }

  async function submit() {
    if (cart.length === 0) {
      toast.error("Cart is empty");
      return;
    }
    if (!selectedTableId) {
      toast.error("Select a table before sending this dine-in order.");
      return;
    }
    setSubmitting(true);
    const requestId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const offlineOrder: OfflineOrder = {
      requestId,
      createdAt,
      customerName: customerName || null,
      notes: notes || null,
      serviceType: "dine_in",
      tableId: selectedTableId,
      items: cart.map((line) => ({ product_id: line.product_id, quantity: line.quantity, name: line.name, unit_price: line.unit_price })),
      total,
      syncStatus: "pending",
    };
    try {
      let orderNumber = `LOCAL-${requestId.slice(0, 8).toUpperCase()}`;
      let savedOffline = false;
      if (navigator.onLine) {
        const { data, error } = await supabase.rpc("create_order_with_items", {
          p_client_request_id: requestId,
          p_customer_name: offlineOrder.customerName,
          p_notes: offlineOrder.notes,
          p_service_type: offlineOrder.serviceType,
          p_table_id: offlineOrder.tableId,
          p_items: offlineOrder.items.map((item) => ({ product_id: item.product_id, quantity: item.quantity })),
        });
        if (error) throw error;
        orderNumber = (data as any)?.order_number ?? orderNumber;
      } else {
        await saveOfflineOrder(offlineOrder);
        savedOffline = true;
      }

      toast.success(savedOffline ? "Order saved locally and will sync when online." : `Order ${orderNumber} sent to preparation`);
      clearAll();
      setQueuedCount(await listOfflineOrders().then((orders) => orders.length).catch(() => 0));
    } catch (e: any) {
      // Queue only transport failures. Validation/business errors must be shown to staff.
      const transportFailure = !navigator.onLine || e instanceof TypeError || /failed to fetch|network|fetch failed/i.test(e?.message ?? "");
      if (!transportFailure) {
        toast.error(e?.message ?? "Failed to create order");
        return;
      }
      // A network failure may occur after the server accepted the request. The same UUID
      // makes replay idempotent, so retaining it locally cannot create a second order.
      try {
        await saveOfflineOrder(offlineOrder);
        toast.warning("Connection interrupted. Order saved locally and will synchronize when online.");
        setQueuedCount(await listOfflineOrders().then((orders) => orders.length).catch(() => 0));
        clearAll();
      } catch {
        toast.error(e?.message ?? "Could not save the order. Keep this screen open and retry.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold">Point of Sale</h1>
          <p className="text-sm text-muted-foreground">Take the customer’s order, send it to preparation, and collect payment after service.</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Badge variant={isOnline ? "secondary" : "destructive"}>{isOnline ? "Online" : "Offline mode"}</Badge>
          {queuedCount > 0 && <Badge variant="outline">{queuedCount} awaiting sync</Badge>}
          {isOnline && queuedCount > 0 && <Button size="sm" variant="outline" onClick={syncOfflineOrders}>Sync now</Button>}
        </div>
      </div>
      {!isOnline && <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">Internet is unavailable. New orders are saved on this device and will synchronize automatically when connection returns. Mobile-money/card confirmation is unavailable offline.</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Products */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search products or SKU…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={activeCat === "all" ? "default" : "outline"}
              onClick={() => setActiveCat("all")}
            >
              All
            </Button>
            {categories.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant={activeCat === c.id ? "default" : "outline"}
                onClick={() => setActiveCat(c.id)}
              >
                {c.name}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {filtered.map((p) => (
              <button
                key={p.id}
                onClick={() => addToCart(p)}
                className="text-left border border-border rounded-md p-3 hover:bg-accent transition-colors"
              >
                <div className="font-medium text-sm leading-tight">{p.name}</div>
                <div className="text-xs text-muted-foreground mt-1">
                  {p.categories?.name ?? ""}
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">{formatRWF(p.unit_price)}</span>
                  <Badge variant={p.stock_quantity > 0 ? "secondary" : "destructive"}>
                    {p.stock_quantity}
                  </Badge>
                </div>
              </button>
            ))}
            {filtered.length === 0 && (
              <div className="col-span-full text-sm text-muted-foreground py-8 text-center">
                No products found.
              </div>
            )}
          </div>
        </div>

        {/* Cart */}
        <Card className="h-fit lg:sticky lg:top-4">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="h-4 w-4" /> Current Order
              {cart.length > 0 && (
                <Badge variant="secondary" className="ml-auto">
                  {cart.reduce((s, l) => s + l.quantity, 0)} items
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {cart.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                Tap products to add them.
              </p>
            ) : (
              <div className="space-y-2 max-h-[40vh] overflow-auto pr-1">
                {cart.map((l) => (
                  <div key={l.product_id} className="border border-border rounded-md p-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium leading-tight">{l.name}</div>
                      <button
                        onClick={() => removeLine(l.product_id)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Remove"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-7 w-7"
                          onClick={() => changeQty(l.product_id, -1)}
                        >
                          <Minus className="h-3 w-3" />
                        </Button>
                        <Input
                          value={l.quantity}
                          onChange={(e) =>
                            setQty(l.product_id, parseInt(e.target.value) || 0)
                          }
                          className="h-7 w-14 text-center"
                        />
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-7 w-7"
                          onClick={() => changeQty(l.product_id, 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </Button>
                      </div>
                      <div className="text-sm font-semibold">
                        {formatRWF(l.unit_price * l.quantity)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-2 border-t border-border">
              <div>
                <Label htmlFor="table">Dining table</Label>
                <select id="table" value={selectedTableId} onChange={(e) => setSelectedTableId(e.target.value)} className="w-full rounded-md border bg-background p-2 text-sm">
                  <option value="">Select a table</option>
                  {tables.map((table) => <option key={table.id} value={table.id}>{table.table_number}{table.status === "occupied" ? " · Open bill" : ""}</option>)}
                </select>
                <p className="text-xs text-muted-foreground">Choose an occupied table to add items to its open bill.</p>
              </div>
              <div>
                <Label htmlFor="customer">Customer name (optional)</Label>
                <Input
                  id="customer"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name"
                />
              </div>
              <div>
                <Label htmlFor="notes">Notes (optional)</Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="text-xl font-bold">{formatRWF(total)}</span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <Button onClick={() => submit()} disabled={submitting || cart.length === 0 || !selectedTableId}>
                <Utensils className="h-4 w-4 mr-2" />
                {submitting ? "Sending order…" : "Send order to kitchen & bar"}
              </Button>
              <p className="text-xs text-center text-muted-foreground">No payment is collected now. The customer pays after the meal; the bill remains open.</p>
              {cart.length > 0 && (
                <Button variant="ghost" onClick={clearAll} disabled={submitting}>
                  <X className="h-4 w-4 mr-2" /> Clear
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
