import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { recordStockIn, recordAdjustment } from "@/lib/products.functions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PackagePlus, Wrench, AlertTriangle, Boxes } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/inventory")({
  ssr: false,
  head: () => ({ meta: [{ title: "Inventory" }] }),
  beforeLoad: async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) throw redirect({ to: "/auth" });
    const { data: roles } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", u.user.id);
    if (!(roles ?? []).some((r) => r.role === "owner")) {
      throw redirect({ to: "/account" });
    }
  },
  component: InventoryPage,
});

type Product = {
  id: string;
  name: string;
  stock_quantity: number;
  low_stock_threshold: number;
  is_active: boolean;
};

type Txn = {
  id: string;
  product_id: string;
  type: "stock_in" | "adjustment";
  quantity: number;
  reason: string | null;
  unit_cost: number | null;
  created_at: string;
};

function InventoryPage() {
  const qc = useQueryClient();
  const stockIn = useServerFn(recordStockIn);
  const adjust = useServerFn(recordAdjustment);

  const productsQ = useQuery({
    queryKey: ["products", "inventory"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, stock_quantity, low_stock_threshold, is_active")
        .order("name");
      if (error) throw error;
      return data as Product[];
    },
  });

  const txnsQ = useQuery({
    queryKey: ["inventory_transactions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_transactions")
        .select("id, product_id, type, quantity, reason, unit_cost, created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((t) => ({
        ...t,
        unit_cost: t.unit_cost == null ? null : Number(t.unit_cost),
      })) as Txn[];
    },
  });

  const productName = useMemo(() => {
    const m = new Map<string, string>();
    (productsQ.data ?? []).forEach((p) => m.set(p.id, p.name));
    return m;
  }, [productsQ.data]);

  const lowStock = (productsQ.data ?? []).filter(
    (p) => p.is_active && p.stock_quantity <= p.low_stock_threshold,
  );

  const stockInMut = useMutation({
    mutationFn: (v: any) => stockIn({ data: v }),
    onSuccess: () => {
      toast.success("Stock added");
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["products", "inventory"] });
      qc.invalidateQueries({ queryKey: ["inventory_transactions"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const adjustMut = useMutation({
    mutationFn: (v: any) => adjust({ data: v }),
    onSuccess: () => {
      toast.success("Adjustment recorded");
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["products", "inventory"] });
      qc.invalidateQueries({ queryKey: ["inventory_transactions"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const [stockInOpen, setStockInOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Inventory</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track stock-ins, adjustments, and view stock history.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/admin/products">
              <Boxes className="h-4 w-4 mr-2" /> Products
            </Link>
          </Button>
          <Dialog open={stockInOpen} onOpenChange={setStockInOpen}>
            <DialogTrigger asChild>
              <Button>
                <PackagePlus className="h-4 w-4 mr-2" /> Stock in
              </Button>
            </DialogTrigger>
            {stockInOpen && (
              <StockInDialog
                products={productsQ.data ?? []}
                pending={stockInMut.isPending}
                onClose={() => setStockInOpen(false)}
                onSubmit={async (v) => {
                  await stockInMut.mutateAsync(v);
                  setStockInOpen(false);
                }}
              />
            )}
          </Dialog>
          <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
            <DialogTrigger asChild>
              <Button variant="secondary">
                <Wrench className="h-4 w-4 mr-2" /> Adjust
              </Button>
            </DialogTrigger>
            {adjustOpen && (
              <AdjustDialog
                products={productsQ.data ?? []}
                pending={adjustMut.isPending}
                onClose={() => setAdjustOpen(false)}
                onSubmit={async (v) => {
                  await adjustMut.mutateAsync(v);
                  setAdjustOpen(false);
                }}
              />
            )}
          </Dialog>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            Low stock alerts
          </CardTitle>
        </CardHeader>
        <CardContent>
          {lowStock.length === 0 ? (
            <p className="text-sm text-muted-foreground">All active products are above their threshold.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-right">Current stock</TableHead>
                    <TableHead className="text-right">Threshold</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lowStock.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell className="text-right text-amber-600 dark:text-amber-400 font-medium">
                        {p.stock_quantity}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        {p.low_stock_threshold}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Stock history</CardTitle>
        </CardHeader>
        <CardContent>
          {txnsQ.isLoading ? (
            <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(txnsQ.data ?? []).map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {new Date(t.created_at).toLocaleString()}
                      </TableCell>
                      <TableCell className="font-medium">
                        {productName.get(t.product_id) || "—"}
                      </TableCell>
                      <TableCell>
                        {t.type === "stock_in" ? (
                          <Badge>Stock in</Badge>
                        ) : (
                          <Badge variant="secondary">Adjustment</Badge>
                        )}
                      </TableCell>
                      <TableCell
                        className={`text-right font-medium ${
                          t.quantity >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                        }`}
                      >
                        {t.quantity > 0 ? `+${t.quantity}` : t.quantity}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{t.reason || "—"}</TableCell>
                    </TableRow>
                  ))}
                  {!txnsQ.data?.length && (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                        No stock movements yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StockInDialog({
  products,
  pending,
  onClose,
  onSubmit,
}: {
  products: Product[];
  pending: boolean;
  onClose: () => void;
  onSubmit: (v: any) => Promise<void>;
}) {
  const [productId, setProductId] = useState<string>(products[0]?.id || "");
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Stock in</DialogTitle>
        <DialogDescription>Record stock received from a supplier.</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const unitCostRaw = String(f.get("unit_cost") || "").trim();
          await onSubmit({
            product_id: productId,
            quantity: Number(f.get("quantity") || 0),
            unit_cost: unitCostRaw === "" ? null : Number(unitCostRaw),
            reason: String(f.get("reason") || "").trim() || null,
          });
        }}
      >
        <div className="space-y-1.5">
          <Label>Product</Label>
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger>
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {products.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} (stock: {p.stock_quantity})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Quantity</Label>
            <Input name="quantity" type="number" min={1} step={1} required />
          </div>
          <div className="space-y-1.5">
            <Label>Unit cost (RWF, optional)</Label>
            <Input name="unit_cost" type="number" min={0} step={1} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Note (optional)</Label>
          <Input name="reason" maxLength={300} placeholder="Supplier, invoice number…" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !productId}>
            {pending ? "Saving…" : "Add stock"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function AdjustDialog({
  products,
  pending,
  onClose,
  onSubmit,
}: {
  products: Product[];
  pending: boolean;
  onClose: () => void;
  onSubmit: (v: any) => Promise<void>;
}) {
  const [productId, setProductId] = useState<string>(products[0]?.id || "");
  const [direction, setDirection] = useState<"decrease" | "increase">("decrease");
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Stock adjustment</DialogTitle>
        <DialogDescription>For breakage, loss, count corrections.</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const qtyAbs = Math.abs(Number(f.get("quantity") || 0));
          const signed = direction === "decrease" ? -qtyAbs : qtyAbs;
          await onSubmit({
            product_id: productId,
            quantity: signed,
            reason: String(f.get("reason") || "").trim(),
          });
        }}
      >
        <div className="space-y-1.5">
          <Label>Product</Label>
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger>
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {products.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name} (stock: {p.stock_quantity})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Direction</Label>
            <Select value={direction} onValueChange={(v) => setDirection(v as any)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="decrease">Decrease (−)</SelectItem>
                <SelectItem value="increase">Increase (+)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Quantity</Label>
            <Input name="quantity" type="number" min={1} step={1} required />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Reason</Label>
          <Input name="reason" required maxLength={300} placeholder="Breakage, loss, count fix…" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !productId}>
            {pending ? "Saving…" : "Record adjustment"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
