import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/kitchen")({
  head: () => ({ meta: [{ title: "Kitchen & Bar Display" }] }),
  component: KitchenPage,
});

type Ticket = {
  id: string;
  station: "kitchen" | "bar";
  status: "new" | "accepted" | "preparing" | "ready" | "served" | "cancelled";
  notes: string | null;
  created_at: string;
  orders: { order_number: string; customer_name: string | null; order_items: { product_name: string; quantity: number }[] } | null;
};

const NEXT: Record<Ticket["status"], Ticket["status"] | null> = {
  new: "accepted", accepted: "preparing", preparing: "ready", ready: "served", served: null, cancelled: null,
};

function KitchenPage() {
  const [station, setStation] = useState<"kitchen" | "bar">("kitchen");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase.from("preparation_tickets" as any) as any)
      .select("id, station, status, notes, created_at, orders(order_number, customer_name, order_items(product_name, quantity))")
      .eq("station", station)
      .in("status", ["new", "accepted", "preparing", "ready"])
      .order("created_at", { ascending: true });
    if (error) toast.error(error.message);
    setTickets((data ?? []) as Ticket[]);
    setLoading(false);
  }, [station]);

  useEffect(() => {
    void load();
    const channel = supabase.channel("nexora-preparation-tickets")
      .on("postgres_changes", { event: "*", schema: "public", table: "preparation_tickets" }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  async function advance(ticket: Ticket) {
    const next = NEXT[ticket.status];
    if (!next) return;
    const now = new Date().toISOString();
    const timestamps: Record<string, string> = {};
    if (next === "accepted") timestamps.accepted_at = now;
    if (next === "preparing") timestamps.started_at = now;
    if (next === "ready") timestamps.ready_at = now;
    if (next === "served") timestamps.served_at = now;
    const { error } = await (supabase.from("preparation_tickets" as any) as any)
      .update({ status: next, updated_at: now, ...timestamps })
      .eq("id", ticket.id);
    if (error) toast.error(error.message);
    else { toast.success(`Ticket moved to ${next}`); void load(); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Kitchen & Bar Display</h1><p className="text-sm text-muted-foreground">Live preparation queue. Move each ticket through its preparation stages.</p></div>
        <div className="flex gap-2">
          <Button variant={station === "kitchen" ? "default" : "outline"} onClick={() => setStation("kitchen")}>Kitchen</Button>
          <Button variant={station === "bar" ? "default" : "outline"} onClick={() => setStation("bar")}>Bar</Button>
          <Button variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {tickets.map((ticket) => {
          const next = NEXT[ticket.status];
          return <Card key={ticket.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2"><CardTitle className="text-base">{ticket.orders?.order_number ?? "Order"}</CardTitle><Badge variant="outline">{ticket.status.replace("_"," ")}</Badge></div>
              <p className="text-xs text-muted-foreground">{ticket.orders?.customer_name || "Walk-in"} · {new Date(ticket.created_at).toLocaleTimeString()}</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <ul className="space-y-1 text-sm">{(ticket.orders?.order_items ?? []).map((item, index) => <li key={index} className="flex justify-between"><span>{item.product_name}</span><strong>× {item.quantity}</strong></li>)}</ul>
              {ticket.notes && <p className="text-sm text-muted-foreground">Note: {ticket.notes}</p>}
              {next && <Button className="w-full" onClick={() => void advance(ticket)}>Mark {next}</Button>}
            </CardContent>
          </Card>;
        })}
        {!loading && tickets.length === 0 && <div className="col-span-full rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">No active {station} tickets.</div>}
      </div>
    </div>
  );
}
