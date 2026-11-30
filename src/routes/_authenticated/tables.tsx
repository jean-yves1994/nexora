import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/tables")({
  head: () => ({ meta: [{ title: "Table Management" }] }),
  component: TablesPage,
});

type DiningTable = { id: string; table_number: string; capacity: number; status: string; area_id: string | null; waiter_id: string | null };

function TablesPage() {
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [areas, setAreas] = useState<{ id: string; name: string }[]>([]);
  const [tableNumber, setTableNumber] = useState("");
  const [capacity, setCapacity] = useState("4");
  const [areaId, setAreaId] = useState("none");
  const [areaName, setAreaName] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: tableData, error: tableError }, { data: areaData, error: areaError }] = await Promise.all([
      (supabase.from("restaurant_tables" as any) as any).select("*").order("table_number"),
      (supabase.from("dining_areas" as any) as any).select("id,name").order("sort_order"),
    ]);
    if (tableError || areaError) toast.error(tableError?.message ?? areaError?.message);
    setTables((tableData ?? []) as DiningTable[]);
    setAreas((areaData ?? []) as { id: string; name: string }[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function addArea() {
    if (!areaName.trim()) return;
    const { error } = await (supabase.from("dining_areas" as any) as any).insert({ name: areaName.trim() });
    if (error) toast.error(error.message);
    else { setAreaName(""); toast.success("Dining area created"); void load(); }
  }

  async function addTable() {
    if (!tableNumber.trim()) return;
    const { error } = await (supabase.from("restaurant_tables" as any) as any).insert({
      table_number: tableNumber.trim(),
      capacity: Math.max(1, Number(capacity) || 4),
      area_id: areaId === "none" ? null : areaId,
    });
    if (error) toast.error(error.message);
    else { setTableNumber(""); toast.success("Table added"); void load(); }
  }

  async function setStatus(table: DiningTable, status: string) {
    const { error } = await (supabase.from("restaurant_tables" as any) as any).update({ status, updated_at: new Date().toISOString() }).eq("id", table.id);
    if (error) toast.error(error.message);
    else void load();
  }

  const statusVariant = (status: string) => status === "available" ? "secondary" : status === "occupied" ? "default" : "outline";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2"><div><h1 className="text-2xl font-semibold">Table Management</h1><p className="text-sm text-muted-foreground">Set up dining areas and monitor table availability.</p></div><Button variant="outline" onClick={load}>Refresh</Button></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Dining areas</CardTitle></CardHeader><CardContent className="space-y-3">
          <div className="flex gap-2"><Input value={areaName} onChange={(e) => setAreaName(e.target.value)} placeholder="e.g. Indoor, Outdoor, VIP"/><Button onClick={addArea}>Add area</Button></div>
          <div className="flex flex-wrap gap-2">{areas.map((area) => <Badge key={area.id} variant="outline">{area.name}</Badge>)}</div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Add a table</CardTitle></CardHeader><CardContent className="space-y-3">
          <div><Label>Table number / name</Label><Input value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} placeholder="e.g. T01"/></div>
          <div><Label>Seating capacity</Label><Input type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)}/></div>
          <div><Label>Dining area ID</Label><select className="w-full rounded-md border bg-background p-2 text-sm" value={areaId} onChange={(e) => setAreaId(e.target.value)}><option value="none">No area</option>{areas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}</select></div>
          <Button className="w-full" onClick={addTable}>Create table</Button>
        </CardContent></Card>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {tables.map((table) => <Card key={table.id}><CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between"><div className="font-semibold">{table.table_number}</div><Badge variant={statusVariant(table.status) as any}>{table.status.replace("_"," ")}</Badge></div>
          <div className="text-sm text-muted-foreground">Seats {table.capacity} · {areas.find((area) => area.id === table.area_id)?.name ?? "Unassigned area"}</div>
          <div className="flex flex-wrap gap-1">{(["available","occupied","billing_requested","out_of_service"] as const).map((status) => <Button key={status} size="sm" variant={table.status === status ? "default" : "outline"} onClick={() => void setStatus(table,status)}>{status === "billing_requested" ? "Bill" : status.replace("_"," ")}</Button>)}</div>
        </CardContent></Card>)}
        {!loading && tables.length === 0 && <div className="col-span-full rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">No tables created yet.</div>}
      </div>
    </div>
  );
}
