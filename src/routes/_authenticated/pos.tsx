import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShoppingCart } from "lucide-react";

export const Route = createFileRoute("/_authenticated/pos")({
  head: () => ({ meta: [{ title: "Point of Sale" }] }),
  component: PosPage,
});

function PosPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Point of Sale</h1>
        <p className="text-sm text-muted-foreground mt-1">
          The cashier workspace will live here.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5" /> Phase 2
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          POS, product search, cart, payments (Cash / MoMo / Card), and automatic receipt
          printing will be implemented next.
        </CardContent>
      </Card>
    </div>
  );
}
