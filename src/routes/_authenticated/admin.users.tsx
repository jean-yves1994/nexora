import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  listUsers,
  createUser,
  updateUser,
  setUserActive,
} from "@/lib/users.functions";
import { supabase } from "@/integrations/supabase/client";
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
import { Plus, Pencil } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/admin/users")({
  ssr: false,
  head: () => ({ meta: [{ title: "Users" }] }),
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
  component: UsersPage,
});

type Row = {
  id: string;
  full_name: string;
  username: string | null;
  is_active: boolean;
  email: string;
  roles: string[];
  created_at: string;
};

function UsersPage() {
  const list = useServerFn(listUsers);
  const create = useServerFn(createUser);
  const update = useServerFn(updateUser);
  const toggle = useServerFn(setUserActive);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => list({ data: undefined as any }),
  });

  const createMut = useMutation({
    mutationFn: (input: any) => create({ data: input }),
    onSuccess: () => {
      toast.success("User created");
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const updateMut = useMutation({
    mutationFn: (input: any) => update({ data: input }),
    onSuccess: () => {
      toast.success("User updated");
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const toggleMut = useMutation({
    mutationFn: (input: any) => toggle({ data: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed"),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [editRow, setEditRow] = useState<Row | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Users</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage Owner and Cashier accounts.
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" /> New user
            </Button>
          </DialogTrigger>
          <CreateUserDialog
            onClose={() => setCreateOpen(false)}
            onSubmit={async (v) => {
              await createMut.mutateAsync(v);
              setCreateOpen(false);
            }}
            pending={createMut.isPending}
          />
        </Dialog>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All users</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data as Row[] | undefined)?.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.full_name || "—"}</TableCell>
                      <TableCell>{u.username || "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{u.email}</TableCell>
                      <TableCell className="capitalize">{u.roles.join(", ") || "—"}</TableCell>
                      <TableCell>
                        {u.is_active ? (
                          <Badge>Active</Badge>
                        ) : (
                          <Badge variant="secondary">Disabled</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditRow(u)}
                        >
                          <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                        </Button>
                        <Button
                          variant={u.is_active ? "destructive" : "secondary"}
                          size="sm"
                          onClick={() =>
                            toggleMut.mutate({ id: u.id, is_active: !u.is_active })
                          }
                          disabled={toggleMut.isPending}
                        >
                          {u.is_active ? "Disable" : "Enable"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!data?.length && (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                        No users yet.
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
          <EditUserDialog
            row={editRow}
            pending={updateMut.isPending}
            onClose={() => setEditRow(null)}
            onSubmit={async (v) => {
              await updateMut.mutateAsync({ id: editRow.id, ...v });
              setEditRow(null);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function CreateUserDialog({
  onClose,
  onSubmit,
  pending,
}: {
  onClose: () => void;
  onSubmit: (v: any) => Promise<void>;
  pending: boolean;
}) {
  const [role, setRole] = useState<"owner" | "cashier">("cashier");
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Create user</DialogTitle>
        <DialogDescription>The new user can sign in immediately.</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await onSubmit({
            full_name: String(f.get("full_name") || "").trim(),
            username: String(f.get("username") || "").trim(),
            email: String(f.get("email") || "").trim(),
            password: String(f.get("password") || ""),
            role,
          });
        }}
      >
        <div className="space-y-1.5">
          <Label>Full name</Label>
          <Input name="full_name" required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Username</Label>
            <Input name="username" required />
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as any)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cashier">Cashier</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Email</Label>
          <Input name="email" type="email" required />
        </div>
        <div className="space-y-1.5">
          <Label>Temporary password</Label>
          <Input name="password" type="text" minLength={8} required />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function EditUserDialog({
  row,
  onClose,
  onSubmit,
  pending,
}: {
  row: Row;
  onClose: () => void;
  onSubmit: (v: any) => Promise<void>;
  pending: boolean;
}) {
  const [role, setRole] = useState<"owner" | "cashier">(
    (row.roles[0] as any) || "cashier",
  );
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Edit user</DialogTitle>
        <DialogDescription>{row.email}</DialogDescription>
      </DialogHeader>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await onSubmit({
            full_name: String(f.get("full_name") || "").trim(),
            username: String(f.get("username") || "").trim(),
            role,
          });
        }}
      >
        <div className="space-y-1.5">
          <Label>Full name</Label>
          <Input name="full_name" defaultValue={row.full_name} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Username</Label>
            <Input name="username" defaultValue={row.username ?? ""} required />
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as any)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cashier">Cashier</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
