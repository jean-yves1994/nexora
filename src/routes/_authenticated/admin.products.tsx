import { createFileRoute, redirect, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  createProduct,
  updateProduct,
  deleteProduct,
} from "@/lib/products.functions";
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Pencil, Trash2, AlertTriangle, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { formatRWF } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin/products")({
  ssr: false,
  head: () => ({ meta: [{ title: "Products" }] }),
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
  component: ProductsPage,
});

type Category = { id: string; name: string };
type Product = {
  id: string;
  name: string;
  sku: string | null;
  category_id: string;
  unit_price: number;
  cost_price: number;
  stock_quantity: number;
  low_stock_threshold: number;
  is_active: boolean;
};

function ProductsPage() {
  const qc = useQueryClient();
  const create = useServerFn(createProduct);
  const update = useServerFn(updateProduct);
  const del = useServerFn(deleteProduct);

  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("id, name")
        .order("name");
      if (error) throw error;
      return data as Category[];
    },
  });

  const productsQ = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("products")
        .select(
          "id, name, sku, category_id, unit_price, cost_price, stock_quantity, low_stock_threshold, is_active",
        )
        .order("name");
      if (error) throw error;
      return (data ?? []).map((p) => ({
        ...p,
        unit_price: Number(p.unit_price),
        cost_price: Number(p.cost_price),
      })) as Product[];
    },
  });

  const catName = useMemo(() => {
    const m = new Map<string, string>();
    (categoriesQ.data ?? []).forEach((c) => m.set(c.id, c.name));
    return m;
  }, [categoriesQ.data]);

  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const rows = (productsQ.data ?? []).filter((p) => {
    if (categoryFilter !== "all" && p.category_id !== categoryFilter) return false;
    if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const lowCount = (productsQ.data ?? []).filter(
    (p) => p.is_active && p.stock_quantity <= p.low_stock_threshold,
  ).length;

  const createMut = useMutation({
    mutationFn: (input: any) => create({ data: input }),
    onSuccess: () => {
      toast.success("Product created");
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });
  const updateMut = useMutation({
    mutationFn: (input: any) => update({ data: input }),
    onSuccess: () => {
      toast.success("Product updated");
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });
  const deleteMut = useMutation({
    mutationFn: (input: any) => del({ data: input }),
    onSuccess: () => {
      toast.success("Product deleted");
      qc.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [editRow, setEditRow] = useState<Product | null>(null);
  const [deleteRow, setDeleteRow] = useState<Product | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Products</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your menu items, prices, and stock levels.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/admin/inventory">
              <PackagePlus className="h-4 w-4 mr-2" /> Inventory
            </Link>
          </Button>
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" /> New product
              </Button>
            </DialogTrigger>
            {createOpen && (
              <ProductDialog
                title="New product"
                categories={categoriesQ.data ?? []}
                pending={createMut.isPending}
                onClose={() => setCreateOpen(false)}
                onSubmit={async (v) => {
                  await createMut.mutateAsync(v);
                  setCreateOpen(false);
                }}
              />
            )}
          </Dialog>
        </div>
      </div>

      {lowCount > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3 py-2 text-sm">
          <AlertTriangle className="h-4 w-4" />
          {lowCount} {lowCount === 1 ? "product is" : "products are"} at or below low-stock threshold.
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 flex-wrap">
          <CardTitle className="text-base">All products</CardTitle>
          <div className="flex gap-2">
            <Input
              placeholder="Search…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-48"
            />
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {(categoriesQ.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {productsQ.isLoading ? (
            <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => {
                    const low = p.stock_quantity <= p.low_stock_threshold;
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell className="text-muted-foreground">{p.sku || "—"}</TableCell>
                        <TableCell>{catName.get(p.category_id) || "—"}</TableCell>
                        <TableCell className="text-right">{formatRWF(p.unit_price)}</TableCell>
                        <TableCell className="text-right text-muted-foreground">
                          {formatRWF(p.cost_price)}
                        </TableCell>
                        <TableCell className="text-right">
                          <span className={low ? "text-amber-600 dark:text-amber-400 font-medium" : ""}>
                            {p.stock_quantity}
                          </span>
                        </TableCell>
                        <TableCell>
                          {p.is_active ? (
                            <Badge>Active</Badge>
                          ) : (
                            <Badge variant="secondary">Inactive</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right space-x-2 whitespace-nowrap">
                          <Button variant="outline" size="sm" onClick={() => setEditRow(p)}>
                            <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleteRow(p)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!rows.length && (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                        No products.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!editRow} onOpenChange={(v) => !v && setEditRow(null)}>
        {editRow && (
          <ProductDialog
            title="Edit product"
            categories={categoriesQ.data ?? []}
            initial={editRow}
            pending={updateMut.isPending}
            onClose={() => setEditRow(null)}
            onSubmit={async (v) => {
              await updateMut.mutateAsync({ id: editRow.id, ...v });
              setEditRow(null);
            }}
          />
        )}
      </Dialog>

      <AlertDialog open={!!deleteRow} onOpenChange={(v) => !v && setDeleteRow(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete product?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{deleteRow?.name}</strong> and all its inventory history. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleteRow) return;
                await deleteMut.mutateAsync({ id: deleteRow.id });
                setDeleteRow(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ProductDialog({
  title,
  categories,
  initial,
  pending,
  onClose,
  onSubmit,
}: {
  title: string;
  categories: Category[];
  initial?: Product;
  pending: boolean;
  onClose: () => void;
  onSubmit: (v: any) => Promise<void>;
}) {
  const [categoryId, setCategoryId] = useState<string>(
    initial?.category_id || categories[0]?.id || "",
  );
  const [isActive, setIsActive] = useState<string>(
    initial ? (initial.is_active ? "true" : "false") : "true",
  );

  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Prices are in RWF.</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await onSubmit({
            name: String(f.get("name") || "").trim(),
            sku: String(f.get("sku") || "").trim() || null,
            category_id: categoryId,
            unit_price: Number(f.get("unit_price") || 0),
            cost_price: Number(f.get("cost_price") || 0),
            low_stock_threshold: Number(f.get("low_stock_threshold") || 0),
            is_active: isActive === "true",
          });
        }}
      >
        <div className="space-y-1.5">
          <Label>Name</Label>
          <Input name="name" defaultValue={initial?.name} required maxLength={120} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>SKU (optional)</Label>
            <Input name="sku" defaultValue={initial?.sku ?? ""} maxLength={60} />
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger>
                <SelectValue placeholder="Select…" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Selling price (RWF)</Label>
            <Input
              name="unit_price"
              type="number"
              min={0}
              step={1}
              defaultValue={initial?.unit_price ?? 0}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Cost price (RWF)</Label>
            <Input
              name="cost_price"
              type="number"
              min={0}
              step={1}
              defaultValue={initial?.cost_price ?? 0}
              required
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Low stock threshold</Label>
            <Input
              name="low_stock_threshold"
              type="number"
              min={0}
              step={1}
              defaultValue={initial?.low_stock_threshold ?? 10}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Status</Label>
            <Select value={isActive} onValueChange={setIsActive}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="true">Active</SelectItem>
                <SelectItem value="false">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {initial && (
          <p className="text-xs text-muted-foreground">
            Current stock: <strong>{initial.stock_quantity}</strong>. Change stock via the Inventory page.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !categoryId}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
