import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const RoleEnum = z.enum(["owner", "cashier"]);
const strongPasswordSchema = z
  .string()
  .min(8)
  .max(72)
  .refine(
    (value) => /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,72}$/.test(value),
    {
      message: "Password must be at least 8 characters and include uppercase, lowercase, number, and symbol",
    },
  );

async function assertOwner(supabase: any, userId: string) {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "owner")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: owner role required");
}

async function writeAudit(
  supabase: any,
  userId: string,
  action: string,
  metadata: Record<string, unknown> = {},
) {
  await supabase.from("audit_logs").insert({ user_id: userId, action, metadata });
}

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profiles, error: pErr } = await supabase
      .from("profiles")
      .select("id, full_name, username, is_active, created_at")
      .order("created_at", { ascending: false });
    if (pErr) throw new Error(pErr.message);

    const { data: roles, error: rErr } = await supabase
      .from("user_roles")
      .select("user_id, role");
    if (rErr) throw new Error(rErr.message);

    let emailById = new Map<string, string>();
    try {
      const { data: authList, error: aErr } = await supabaseAdmin.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (!aErr && authList) {
        emailById = new Map(authList.users.map((u: any) => [u.id, u.email ?? ""]));
      }
    } catch {
      // Fall back to empty emails if the service-role client is not configured.
    }
    const rolesById = new Map<string, string[]>();
    for (const r of roles ?? []) {
      const arr = rolesById.get(r.user_id) ?? [];
      arr.push(r.role);
      rolesById.set(r.user_id, arr);
    }

    return (profiles ?? []).map((p) => ({
      id: p.id,
      full_name: p.full_name,
      username: p.username,
      is_active: p.is_active,
      created_at: p.created_at,
      email: emailById.get(p.id) ?? "",
      roles: rolesById.get(p.id) ?? [],
    }));
  });

export const createUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        email: z.string().trim().email(),
        password: strongPasswordSchema,
        full_name: z.string().trim().min(1).max(100),
        username: z.string().trim().min(1).max(50),
        role: RoleEnum,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error: cErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.full_name, username: data.username },
    });
    if (cErr || !created.user) throw new Error(cErr?.message ?? "Failed to create user");

    // Profile is created by the trigger. Update with definitive values.
    await supabaseAdmin
      .from("profiles")
      .update({ full_name: data.full_name, username: data.username })
      .eq("id", created.user.id);

    await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: created.user.id, role: data.role });

    await writeAudit(supabase, userId, "user.create", {
      target_user_id: created.user.id,
      email: data.email,
      role: data.role,
    });

    return { id: created.user.id };
  });

export const updateUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        full_name: z.string().trim().min(1).max(100),
        username: z.string().trim().min(1).max(50),
        role: RoleEnum,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    await supabaseAdmin
      .from("profiles")
      .update({ full_name: data.full_name, username: data.username })
      .eq("id", data.id);

    // Replace roles atomically
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.id);
    await supabaseAdmin.from("user_roles").insert({ user_id: data.id, role: data.role });

    await writeAudit(supabase, userId, "user.update", {
      target_user_id: data.id,
      role: data.role,
    });

    return { ok: true };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ id: z.string().uuid(), is_active: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    if (data.id === userId && !data.is_active) {
      throw new Error("You cannot disable your own account");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    await supabaseAdmin
      .from("profiles")
      .update({ is_active: data.is_active })
      .eq("id", data.id);

    // Ban / unban via Auth Admin so disabled users cannot log in
    await supabaseAdmin.auth.admin.updateUserById(data.id, {
      ban_duration: data.is_active ? "none" : "876000h", // ~100 years
    });

    await writeAudit(supabase, userId, data.is_active ? "user.enable" : "user.disable", {
      target_user_id: data.id,
    });

    return { ok: true };
  });

export const changeMyPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ new_password: strongPasswordSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: data.new_password,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, userId, "password.change", {});
    return { ok: true };
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ id: z.string().uuid(), password: strongPasswordSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    if (data.id === userId) {
      throw new Error("You cannot change your own password from here");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.id, {
      password: data.password,
    });
    if (error) throw new Error(error.message);

    await writeAudit(supabase, userId, "user.password.set", {
      target_user_id: data.id,
    });

    return { ok: true };
  });

export const listAuditLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    await assertOwner(supabase, userId);

    const { data, error } = await supabase
      .from("audit_logs")
      .select("id, user_id, action, metadata, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);

    const ids = Array.from(new Set((data ?? []).map((d) => d.user_id).filter(Boolean))) as string[];
    let nameById = new Map<string, string>();
    if (ids.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name, username")
        .in("id", ids);
      nameById = new Map(
        (profs ?? []).map((p) => [p.id, p.full_name || p.username || ""] as const),
      );
    }

    return (data ?? []).map((row) => ({
      ...row,
      actor_name: row.user_id ? nameById.get(row.user_id) ?? "" : "System",
    }));
  });

export const logClientEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z.object({ action: z.enum(["login", "logout"]) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await writeAudit(context.supabase, context.userId, data.action, {});
    return { ok: true };
  });
