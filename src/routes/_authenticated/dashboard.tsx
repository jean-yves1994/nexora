import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useCurrentUser, hasRole } from "@/hooks/useCurrentUser";
import { Wallet, Receipt, TrendingUp, Package, CalendarDays, AlertTriangle, Boxes, ArrowRight } from "lucide-react";
import { getDashboardMetrics } from "@/lib/reports.functions";
import { formatRWF } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  head: () => ({ meta: [{ title: "Dashboard" }] }),
  component: DashboardPage,
});

function DashboardPage() {
  const { profile, roles } = useCurrentUser();
  const isOwner = hasRole(roles, "owner");
  const fn = useServerFn(getDashboardMetrics);

  const { data, isLoading } = useQuery({
    queryKey: ["dashboard-metrics"],
    queryFn: () => fn({ data: undefined as any }),
    enabled: isOwner,
    refetchInterval: 60_000,
  });

  if (!isOwner) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          You have cashier access. Use the POS to record sales.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Welcome, {profile?.full_name || "Owner"}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Live business overview. Metrics refresh every minute.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={Wallet} label="Sales today" value={data ? formatRWF(data.salesToday) : "—"} color="tile-sales" loading={isLoading} />
        <Metric icon={CalendarDays} label="Sales this week" value={data ? formatRWF(data.salesWeek) : "—"} color="tile-week" loading={isLoading} />
        <Metric icon={Receipt} label="Sales this month" value={data ? formatRWF(data.salesMonth) : "—"} color="tile-month" loading={isLoading} />
        <Metric icon={TrendingUp} label="Total revenue" value={data ? formatRWF(data.totalRevenue) : "—"} color="tile-revenue" loading={isLoading} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={Package} label="Total stock items" value={data ? data.inventorySummary.totalStock.toLocaleString() : "—"} color="tile-inventory" loading={isLoading} />
        <Metric icon={Wallet} label="Expenses (month)" value={data ? formatRWF(data.expensesMonth) : "—"} color="tile-expenses" loading={isLoading} />
        <Metric icon={TrendingUp} label="Gross profit (month)" value={data ? formatRWF(data.grossProfitMonth) : "—"} color="tile-gross" loading={isLoading} />
        <Metric icon={TrendingUp} label="Net profit (month)" value={data ? formatRWF(data.netProfitMonth) : "—"} color="tile-net" prominent loading={isLoading} />
      </div>


      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-base">Top selling products (30d)</CardTitle></CardHeader>
          <CardContent>
            {!data?.topProducts.length ? (
              <p className="text-sm text-muted-foreground py-4 text-center">No paid orders yet.</p>
            ) : (
              <div className="space-y-2">
                {data.topProducts.map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                    <div>
                      <div className="font-medium text-sm">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.qty} sold</div>
                    </div>
                    <div className="text-sm font-medium">{formatRWF(p.revenue)}</div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Boxes className="h-4 w-4 text-tile-inventory" /> Stock levels
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!data?.inventoryList.length ? (
              <p className="text-sm text-muted-foreground py-4 text-center">No products in inventory.</p>
            ) : (
              <div className="space-y-2">
                {data.inventoryList.map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                    <div>
                      <div className="font-medium text-sm">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.category}</div>
                    </div>
                    <Badge variant="outline" className={p.is_low ? "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"}>
                      {p.stock_quantity} left
                    </Badge>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 text-right">
              <Link to="/admin/products" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Manage products <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-orange-500" /> Low stock alerts
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!data?.lowStock.length ? (
              <p className="text-sm text-muted-foreground py-4 text-center">All products are above their thresholds.</p>
            ) : (
              <div className="space-y-2">
                {data.lowStock.map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                    <div className="text-sm font-medium">{p.name}</div>
                    <Badge variant="outline" className="bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30">
                      {p.stock_quantity} left · min {p.low_stock_threshold}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Metric({
  icon: Icon, label, value, color, prominent, loading,
}: {
  icon: any; label: string; value: string; color: string; prominent?: boolean; loading?: boolean;
}) {
  const map: Record<string, { wrapper: string; icon: string }> = {
    "tile-sales": { wrapper: "bg-tile-sales/10 border-tile-sales/30", icon: "text-tile-sales" },
    "tile-week": { wrapper: "bg-tile-week/10 border-tile-week/30", icon: "text-tile-week" },
    "tile-month": { wrapper: "bg-tile-month/10 border-tile-month/30", icon: "text-tile-month" },
    "tile-revenue": { wrapper: "bg-tile-revenue/10 border-tile-revenue/30", icon: "text-tile-revenue" },
    "tile-expenses": { wrapper: "bg-tile-expenses/10 border-tile-expenses/30", icon: "text-tile-expenses" },
    "tile-gross": { wrapper: "bg-tile-gross/10 border-tile-gross/30", icon: "text-tile-gross" },
    "tile-net": { wrapper: "bg-tile-net/10 border-tile-net/30", icon: "text-tile-net" },
    "tile-inventory": { wrapper: "bg-tile-inventory/10 border-tile-inventory/30", icon: "text-tile-inventory" },
  };
  const style = map[color] ?? map["tile-sales"];
  return (
    <Card className={`${style.wrapper} ${prominent ? "border-2 border-tile-net/50" : ""}`}>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className={`h-4 w-4 ${style.icon}`} />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold">{loading ? "…" : value}</div>
      </CardContent>
    </Card>
  );
}
