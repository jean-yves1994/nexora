import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCurrentUser, hasRole } from "@/hooks/useCurrentUser";
import { Wallet, Receipt, TrendingUp, Package } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard" }] }),
  component: DashboardPage,
});

function DashboardPage() {
  const { profile, roles } = useCurrentUser();
  const isOwner = hasRole(roles, "owner");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Welcome, {profile?.full_name || "Owner"}</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Phase 1 is live: authentication, roles, user management, and audit logs.
        </p>
      </div>

      {!isOwner && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            You have cashier access. Use the POS to record sales.
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Sales today", value: "RWF —", icon: Wallet },
          { label: "Transactions", value: "—", icon: Receipt },
          { label: "Profit (est.)", value: "RWF —", icon: TrendingUp },
          { label: "Low stock", value: "—", icon: Package },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <Card key={m.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {m.label}
                </CardTitle>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-semibold">{m.value}</div>
                <p className="text-xs text-muted-foreground mt-1">Available in Phase 2</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Coming next (Phase 2)</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground space-y-1">
          <p>• Point of Sale (cart, payments, receipt printing)</p>
          <p>• Product & category management</p>
          <p>• Inventory tracking and low-stock alerts</p>
          <p>• Expenses and profit reporting</p>
        </CardContent>
      </Card>
    </div>
  );
}
