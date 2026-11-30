import { type ReactNode, useEffect, useState } from "react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Users,
  ScrollText,
  UserCircle,
  LogOut,
  Menu,
  ShoppingCart,
  Beer,
  Boxes,
  PackagePlus,
  Receipt,
  Wallet,
  BarChart3,
  ChefHat,
  Utensils,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser, hasRole } from "@/hooks/useCurrentUser";
import { logClientEvent } from "@/lib/users.functions";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly?: boolean;
};

const NAV: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, ownerOnly: true },
  { to: "/pos", label: "POS", icon: ShoppingCart },
  { to: "/orders", label: "Orders", icon: Receipt },
  { to: "/tables", label: "Tables", icon: Utensils },
  { to: "/kitchen", label: "Kitchen & Bar", icon: ChefHat },
  { to: "/admin/products", label: "Products", icon: Boxes, ownerOnly: true },
  { to: "/admin/inventory", label: "Inventory", icon: PackagePlus, ownerOnly: true },
  { to: "/admin/expenses", label: "Expenses", icon: Wallet, ownerOnly: true },
  { to: "/admin/reports", label: "Reports", icon: BarChart3, ownerOnly: true },
  { to: "/admin/users", label: "Users", icon: Users, ownerOnly: true },
  { to: "/admin/audit-logs", label: "Audit Logs", icon: ScrollText, ownerOnly: true },
  { to: "/account", label: "Account", icon: UserCircle },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { profile, roles, loading } = useCurrentUser();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((error) => {
        console.error("Nexora offline shell registration failed", error);
      });
    }
  }, []);
  const logEvent = useServerFn(logClientEvent);

  const isOwner = hasRole(roles, "owner");
  const items = NAV.filter((i) => !i.ownerOnly || isOwner);

  async function handleSignOut() {
    try {
      await logEvent({ data: { action: "logout" } });
    } catch {}
    await supabase.auth.signOut();
    router.navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-screen bg-background flex">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 bg-card border-r border-border flex flex-col transition-transform md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="h-16 flex items-center gap-2 px-5 border-b border-border">
          <Beer className="h-6 w-6 text-primary" />
          <div className="leading-tight">
            <div className="font-semibold">Nexora</div>
            <div className="text-xs text-muted-foreground">Management System</div>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {items.map((it) => {
            const Icon = it.icon;
            const active = pathname === it.to || pathname.startsWith(it.to + "/");
            return (
              <Link
                key={it.to}
                to={it.to as any}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-accent",
                )}
              >
                <Icon className="h-4 w-4" />
                {it.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-3 border-t border-border space-y-3">
          <div className="px-2 text-sm">
            <div className="font-medium truncate">
              {loading ? "…" : profile?.full_name || "User"}
            </div>
            <div className="text-xs text-muted-foreground capitalize">
              {roles.join(", ") || "no role"}
            </div>
          </div>
          <Button variant="outline" size="sm" className="w-full" onClick={handleSignOut}>
            <LogOut className="h-4 w-4 mr-2" /> Sign out
          </Button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Main */}
      <div className="flex-1 md:ml-64 flex flex-col min-w-0">
        <header className="h-16 border-b border-border bg-card flex items-center px-4 md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <div className="ml-3 font-semibold">Nexora</div>
        </header>
        <main className="flex-1 p-4 md:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
