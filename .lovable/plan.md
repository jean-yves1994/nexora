## Phase 1 — Foundation: Auth, Roles, Users, Audit Logs

Build only the foundation. POS, Inventory, Expenses, Reports come in later phases.

### Stack (adapted from your spec)
- **Frontend:** TanStack Start + React 19 + TypeScript + Tailwind + shadcn/ui (Lovable's equivalent of Next.js).
- **Backend:** Lovable Cloud (PostgreSQL + Auth + server functions). Replaces ASP.NET Core + MySQL — same capabilities, zero setup.
- **Auth:** Lovable Cloud Auth with email/password, session-based (equivalent to JWT, more secure than localStorage tokens).
- **Authorization:** Role-based via a dedicated `user_roles` table + `has_role()` security-definer function (the secure pattern; never store role on the user/profile row).

### Database schema

```text
profiles
  id (uuid, FK -> auth.users.id, PK)
  full_name      text
  username       text unique
  is_active      boolean default true
  created_at     timestamptz

app_role (enum)
  'owner' | 'cashier'

user_roles
  id            uuid pk
  user_id       uuid FK -> auth.users.id
  role          app_role
  unique(user_id, role)

audit_logs
  id          uuid pk
  user_id     uuid FK -> auth.users.id
  action      text     -- e.g. 'login', 'logout', 'user.create', 'user.disable', 'password.change'
  metadata    jsonb    -- optional details
  created_at  timestamptz
```

RLS policies:
- `profiles`: user reads/updates own row; owners read/update all.
- `user_roles`: user reads own; only owners insert/delete.
- `audit_logs`: only owners read; inserts via server functions only.

Trigger: on `auth.users` insert → create `profiles` row.

### Server functions (replace ASP.NET controllers)
- `listUsers` (owner only) — joins profiles + roles.
- `createUser` (owner only) — calls Auth Admin API to create user, inserts profile + role, writes audit log.
- `updateUser` (owner only) — edit full_name/username/role.
- `setUserActive` (owner only) — disable/enable account.
- `changeMyPassword` — calls `supabase.auth.updateUser({ password })`, writes audit log.
- `logAuditEvent` — internal helper used by login/logout flows.

All mutations write to `audit_logs`.

### Frontend pages

```text
/auth                          public — login form
/auth/forgot-password          public — request reset email
/reset-password                public — set new password
/_authenticated/               gate (redirects to /auth if not signed in)
  /                            redirect: owner -> /dashboard, cashier -> /pos-placeholder
  /dashboard                   owner-only placeholder (Phase 2 fills it in)
  /account                     change password, view own profile (both roles)
  /admin/users                 owner-only — list/create/edit/disable users
  /admin/audit-logs            owner-only — paginated audit log viewer
```

Role gating: a nested `_authenticated/_owner/` layout calls `has_role('owner')` in `beforeLoad`; cashiers hitting an owner page are redirected to `/account` with a toast.

### UI
- shadcn/ui components: Card, Table, Dialog, Form, Input, Select, Button, Sonner toasts.
- Clean modern dashboard shell with sidebar (collapsible on mobile).
- Dark mode toggle (next-themes equivalent).
- Currency labeled RWF in placeholders, English copy.

### Seed data
Migration seeds one owner account so you can log in immediately:
- email: `owner@demo.local`, password: `ChangeMe123!`, role: `owner`.
Shown to you once after deploy; change immediately via `/account`.

### Out of scope for Phase 1 (explicitly deferred)
POS, Products, Inventory, Expenses, Dashboard metrics, Reports, Receipt printing. The shell will have nav placeholders for these so Phase 2 slots in cleanly.

### Deliverable
A working app you can log in to as owner, create a cashier, disable users, change your password, and see every action in the audit log. Ready for Phase 2 (POS + Products + Inventory).
