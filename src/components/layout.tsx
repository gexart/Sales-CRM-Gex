import { Suspense, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3, Bell, Briefcase, Building2, CheckSquare, ChevronRight, FolderOpen, LayoutDashboard, LogOut, Megaphone, Menu as MenuIcon, Moon, Rocket, Sun,
  Package, Plus, Search, Send, Settings, Users, X, Telescope, Boxes, FileUp, Repeat, ClipboardCheck, ClipboardList, FileMinus2, FileSignature, FileText, FileX2, Landmark, PackageCheck, Receipt, ShieldCheck, ShoppingCart, Truck, WalletCards, type LucideIcon,
  Filter,
  PhoneCall,
} from "lucide-react";
import { api, qs, type Page, type Row } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useBillingAccess } from "../lib/billing";
import { EntityBar } from "./entity";
import { ConfirmCreateHost } from "./confirm-create";
import { CONFIGS, type EntityConfig } from "../lib/entities";
import { dateTime, isOverdue, relative } from "../lib/format";
import { ROLES, labelOf } from "../../shared/enums";
import { markSvg, type MarkVariant } from "../../shared/brand";
import { useTheme } from "../lib/theme";
import { Avatar, Button, Menu, MenuItem, Spinner, cn } from "./ui";
import { EntityForm, useDebounced } from "./forms";

type NavItem = { to: string; label: string; icon: LucideIcon; perm?: string[]; badge?: "approvals"; /** pages that count as this tab being open */ match?: RegExp };
/** Bottom bar inside billing, like a billing app: Home, Bills, Products, Parties. */
const BILLING_TABS: NavItem[] = [
  { to: "/billing", label: "Home", icon: Landmark, perm: ["billing.access"], match: /^\/billing\/?$/ },
  { to: "/billing/invoices", label: "Bills", icon: Receipt, perm: ["invoice.view", "documents.view", "quotation.create", "purchases.view"], match: /^\/billing\/(invoices|purchases|quotations|sales-orders|proforma|challans|packing-lists|purchase-orders|credit-notes|debit-notes|documents|approvals)/ },
  { to: "/billing/items", label: "Products", icon: Package, perm: ["items.view"], match: /^\/billing\/(items|stock)/ },
  { to: "/billing/parties", label: "Parties", icon: Users, perm: ["parties.view"], match: /^\/billing\/parties/ },
];

const TABS: NavItem[] = [
  { to: "/", label: "Home", icon: LayoutDashboard },
  { to: "/accounts", label: "Accounts", icon: Building2 },
  { to: "/opportunities", label: "Deals", icon: Briefcase },
  { to: "/tasks", label: "Tasks", icon: CheckSquare },
];

const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [{ to: "/", label: "Dashboard", icon: LayoutDashboard }, { to: "/calling", label: "Daily calls", icon: PhoneCall }, { to: "/autopilot", label: "Autopilot", icon: Rocket }] },
  {
    group: "Database",
    items: [
      { to: "/campaigns", label: "Campaigns", icon: Megaphone },
      { to: "/sales-assets", label: "Sales Assets", icon: FolderOpen },
      { to: "/products", label: "Products", icon: Package },
      { to: "/accounts", label: "Accounts", icon: Building2 },
      { to: "/contacts", label: "Contacts", icon: Users },
      { to: "/prospecting", label: "Prospecting", icon: Telescope },
      { to: "/outreach", label: "Outreach", icon: Send },
      { to: "/tasks", label: "Tasks", icon: CheckSquare },
      { to: "/opportunities", label: "Opportunities", icon: Briefcase },
    ],
  },
  {
    group: "Sales",
    items: [
      { to: "/billing", label: "Billing home", icon: Landmark, perm: ["billing.access"] },
      { to: "/billing/invoices", label: "Invoices", icon: Receipt, perm: ["invoice.view"] },
      { to: "/billing/credit-notes", label: "Credit notes", icon: FileMinus2, perm: ["invoice.view"] },
      { to: "/billing/subscriptions", label: "Subscriptions", icon: Repeat, perm: ["invoice.create"] },
      { to: "/billing/approvals", label: "Approvals", icon: ClipboardCheck, perm: ["invoice.approve", "invoice.request"], badge: "approvals" },
    ],
  },
  {
    group: "Quotations+",
    items: [
      { to: "/billing/quotations", label: "Quotations", icon: FileSignature, perm: ["documents.view", "quotation.create"] },
      { to: "/billing/sales-orders", label: "Sales orders", icon: ClipboardList, perm: ["documents.view", "sales_order.create"] },
      { to: "/billing/proforma", label: "Pro forma invoices", icon: FileText, perm: ["documents.view", "proforma.create"] },
      { to: "/billing/challans", label: "Delivery challans", icon: Truck, perm: ["documents.view", "challan.create"] },
      { to: "/billing/packing-lists", label: "Packing lists", icon: PackageCheck, perm: ["documents.view", "challan.create"] },
    ],
  },
  {
    group: "Purchases",
    items: [
      { to: "/billing/purchases", label: "Purchases", icon: ShoppingCart, perm: ["purchases.view"] },
      { to: "/billing/purchase-orders", label: "Purchase orders", icon: ClipboardList, perm: ["purchases.view", "purchase_order.create"] },
      { to: "/billing/debit-notes", label: "Debit notes", icon: FileX2, perm: ["purchases.view"] },
      { to: "/billing/expenses", label: "Expenses", icon: Receipt, perm: ["expenses.view"] },
      { to: "/billing/stock", label: "Stock", icon: Boxes, perm: ["inventory.view"] },
    ],
  },
  {
    group: "Billing",
    items: [
      { to: "/billing/parties", label: "Parties", icon: Users, perm: ["parties.view"] },
      { to: "/billing/import", label: "Import", icon: FileUp, perm: ["parties.manage", "items.manage"] },
      { to: "/billing/items", label: "Items & services", icon: Package, perm: ["items.view"] },
      { to: "/billing/reports", label: "Money & reports", icon: WalletCards, perm: ["collections.view", "reports.view", "accounting.view"] },
      { to: "/billing/settings", label: "Billing settings", icon: Settings, perm: ["settings.view", "settings.manage"] },
      { to: "/billing/access", label: "Roles & access", icon: ShieldCheck, perm: ["roles.manage", "audit.view"] },
    ],
  },
  { group: "Insights", items: [{ to: "/lead-report", label: "Lead report", icon: Filter }, { to: "/reports", label: "Reports", icon: BarChart3 }] },
  { group: "System", items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];

/** The Gexart hexagon "G". `variant="dark"` is the version for navy/black backgrounds. */
export function BrandMark({ className, variant = "light" }: { className?: string; variant?: MarkVariant }) {
  const uid = useId();
  const html = useMemo(() => markSvg({ variant, uid: `m${uid}` }), [variant, uid]);
  return <span aria-hidden className={cn("inline-block shrink-0 [&>svg]:block [&>svg]:h-full [&>svg]:w-full", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Mark + "Gexart" wordmark. `onDark` for the navy sidebar and sign-in panel; otherwise it follows the theme. */
export function Logo({ onDark = false, subtitle = true }: { onDark?: boolean; subtitle?: boolean }) {
  const { resolved } = useTheme();
  const dark = onDark || resolved === "dark";
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark variant={dark ? "dark" : "light"} className="h-9 w-[34px]" />
      <span className="leading-none">
        <span className={cn("block font-brand text-[19px] font-semibold tracking-[-0.01em]", onDark ? "text-snow" : "text-ink")}>Gexart</span>
        {subtitle && <span className={cn("mt-1 block text-[9.5px] font-semibold tracking-[0.2em] uppercase", onDark ? "text-snow/45" : "text-muted")}>One</span>}
      </span>
    </span>
  );
}

/** Inside the Android app the bottom tabs are drawn natively; the app tells us which tab was tapped with a "gx:nav" event. */
type NativeTabs = { setTabs(json: string): void };
const nativeApp = (): NativeTabs | null => {
  const b = typeof window === "undefined" ? undefined : (window as unknown as { GexartApp?: NativeTabs }).GexartApp;
  return b && typeof b.setTabs === "function" ? b : null;
};
const NATIVE_ICON: Record<string, string> = { "/": "home", "/accounts": "building", "/billing": "bank", "/opportunities": "briefcase", "/tasks": "check", "/billing/items": "package", "/billing/parties": "users" };
const isActive = (t: NavItem, path: string) => (t.match ? t.match.test(path) : t.to === "/" ? path === "/" : path.startsWith(t.to));

function ThemeToggle() {
  const { resolved, setPref } = useTheme();
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <button
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => setPref(next)}
      className="flex size-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-ink sm:size-9"
    >
      {resolved === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { any } = useBillingAccess();
  const pending = useQuery({ queryKey: ["billing-pending"], queryFn: () => api.get<{ pending: number }>("/billing-access/approvals?status=pending"), enabled: any("invoice.approve"), refetchInterval: 30_000 });
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((it) => !it.perm || any(...it.perm)) })).filter((g) => g.items.length);
  return (
    <nav aria-label="Main" className="gx-sidebar flex h-full flex-col text-snow">
      <div className="flex h-16 shrink-0 items-center border-b border-snow/[0.07] px-4">
        <Link to="/" onClick={onNavigate} className="rounded-md">
          <Logo onDark />
        </Link>
      </div>
      <div className="gx-sidebar-scroll flex-1 overflow-y-auto px-3 pt-2 pb-5">
        {groups.map((g, i) => (
          <div key={i} className={g.group ? "mt-3 border-t border-snow/10 pt-3" : "mt-1"}>
            {g.group && <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-[0.16em] text-snow/35 uppercase">{g.group}</div>}
            {g.items.map((it) => (
              <NavLink
                key={it.to}
                to={it.to}
                end={it.to === "/" || it.to === "/billing"}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    "group relative flex h-[34px] items-center max-lg:h-10 gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
                    isActive ? "bg-linear-to-r from-brand-500/25 to-brand-500/[0.04] font-medium text-snow ring-1 ring-brand-500/25 ring-inset" : "text-snow/60 hover:bg-snow/[0.06] hover:text-snow",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <it.icon className={cn("size-4", isActive ? "text-brand-400" : "text-snow/40 group-hover:text-snow/70")} />
                    {it.label}
                    {it.badge === "approvals" && !!pending.data?.pending && <span className="ml-auto rounded-full bg-brand-500 px-1.5 text-[10px] font-semibold text-snow">{pending.data.pending}</span>}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </div>
    </nav>
  );
}

const KIND_ROUTE: Record<string, (id: string) => string> = {
  account: (id) => `/accounts/${id}`,
  contact: (id) => `/contacts/${id}`,
  prospect: (id) => `/prospecting/${id}`,
  opportunity: (id) => `/opportunities/${id}`,
  campaign: (id) => `/campaigns/${id}`,
  product: (id) => `/products/${id}`,
  task: (id) => `/tasks/${id}`,
};

function CommandSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const term = useDebounced(q, 150);
  const nav = useNavigate();
  const res = useQuery({
    queryKey: ["search", term],
    queryFn: () => api.get<{ data: Row[] }>(`/search${qs({ q: term })}`).then((r) => r.data),
    enabled: open && term.trim().length >= 2,
    placeholderData: (p) => p,
  });
  const rows = term.trim().length >= 2 ? (res.data ?? []) : [];
  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [term]);
  if (!open) return null;
  const go = (r: Row) => {
    nav(KIND_ROUTE[r.kind](r.id));
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 flex justify-center p-3 pt-[6vh] sm:p-4 sm:pt-[10vh]">
      <div className="fixed inset-0 animate-fade-in bg-slate-900/25" onClick={onClose} />
      <div role="dialog" aria-label="Search" className="relative h-fit w-full max-w-xl animate-pop-in overflow-hidden rounded-xl bg-white shadow-[var(--shadow-pop)]">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, rows.length - 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
              if (e.key === "Enter" && rows[active]) go(rows[active]);
            }}
            placeholder="Search accounts, contacts, prospects, deals, campaigns…"
            className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
          />
          <kbd className="rounded border border-line px-1.5 text-[10px] text-slate-500">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-1.5">
          {rows.map((r, i) => (
            <li key={`${r.kind}-${r.id}`}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => go(r)}
                className={cn("flex w-full items-center gap-3 rounded-md px-3 py-2 text-left", i === active && "bg-slate-100")}
              >
                <span className="w-20 shrink-0 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">{r.kind}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                <span className="truncate text-xs text-muted">{r.subtitle}</span>
              </button>
            </li>
          ))}
          {term.trim().length >= 2 && !rows.length && <li className="px-3 py-6 text-center text-xs text-muted">{res.isFetching ? "Searching…" : "No results"}</li>}
          {term.trim().length < 2 && <li className="px-3 py-6 text-center text-xs text-muted">Type at least two characters</li>}
        </ul>
      </div>
    </div>
  );
}

const NOTIFY_PATH: Record<string, (id: string) => string> = {
  task: (id) => `/tasks/${id}`,
  audit_run: (id) => `/audits/${id}`,
  call: () => "/outreach/calls",
  outreach: (id) => `/outreach/${id}`,
  account: (id) => `/accounts/${id}`,
};

function Reminders() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const endOfDay = useMemo(() => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
  }, []);
  const tasks = useQuery({
    queryKey: ["tasks", "reminders", user?.id],
    queryFn: () => api.get<Page<Row>>(`/tasks${qs({ open: 1, mine: 1, due_before: endOfDay, sort: "due_at", dir: "asc", pageSize: 6 })}`),
    refetchInterval: 5 * 60_000,
  });
  const notes = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ data: Row[]; meta: { unread: number } }>("/notifications"),
    refetchInterval: 60_000,
  });
  const readAll = useMutation({ mutationFn: () => api.post("/notifications/read-all"), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const unread = notes.data?.meta.unread ?? 0;
  const due = tasks.data?.meta.total ?? 0;
  const badge = unread + due;
  const items = (notes.data?.data ?? []).filter((n) => !n.type?.startsWith("task_")).slice(0, 8);
  return (
    <Menu
      width="w-96 max-w-[calc(100vw-1rem)]"
      trigger={(p) => (
        <button {...p} aria-label={`Notifications${badge ? ` (${badge})` : ""}`} className="relative inline-flex size-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-ink sm:size-8">
          <Bell className="size-4" />
          {badge > 0 && <span className="absolute top-1 right-1 flex min-w-3.5 items-center justify-center rounded-full bg-red-500 px-0.5 text-[9px] leading-3.5 font-bold text-white">{badge > 9 ? "9+" : badge}</span>}
        </button>
      )}
    >
      {(close) => (
        <div className="max-h-[70vh] overflow-y-auto">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-xs font-semibold text-slate-500">Notifications</span>
            {unread > 0 && <button className="text-xs font-medium text-ink" onClick={() => readAll.mutate()}>Mark all read</button>}
          </div>
          {items.map((n) => (
            <Link
              key={n.id}
              to={NOTIFY_PATH[n.entity_type]?.(n.entity_id) ?? "/"}
              onClick={() => (close(), !n.read_at && read.mutate(n.id))}
              className="flex gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100"
            >
              <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-ink")} />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate", !n.read_at && "font-medium")}>{n.title}</span>
                {n.body && <span className="block truncate text-xs text-muted">{n.body}</span>}
                <span className="text-[11px] text-muted">{relative(n.created_at)}</span>
              </span>
            </Link>
          ))}
          {!items.length && <div className="px-2 py-3 text-center text-xs text-muted">No new notifications</div>}
          <div className="mt-1 border-t border-line px-2 pt-2 pb-1 text-xs font-semibold text-slate-500">Due today & overdue</div>
          {(tasks.data?.data ?? []).map((t) => (
            <Link key={t.id} to={`/tasks/${t.id}`} onClick={close} className="block rounded-md px-2 py-1.5 hover:bg-slate-100">
              <div className="truncate font-medium">{t.title}</div>
              <div className={cn("text-xs", isOverdue(t.due_at) ? "text-red-600" : "text-muted")}>{dateTime(t.due_at)}</div>
            </Link>
          ))}
          {!due && <div className="px-2 py-3 text-center text-xs text-muted">Nothing due. Nice.</div>}
          <Link to="/tasks" onClick={close} className="mt-1 block border-t border-line px-2 pt-2 pb-1 text-xs font-medium text-ink">
            Open tasks →
          </Link>
        </div>
      )}
    </Menu>
  );
}

function QuickCreate() {
  const { user } = useAuth();
  const [cfg, setCfg] = useState<EntityConfig | null>(null);
  const nav = useNavigate();
  const items = [CONFIGS.accounts, CONFIGS.contacts, CONFIGS.prospects, CONFIGS.opportunities, CONFIGS.tasks, CONFIGS.campaigns, CONFIGS.products].filter((c) =>
    c.writeRoles.includes(user!.role),
  );
  return (
    <>
      <Menu
        width="w-48"
        trigger={(p) => (
          <Button {...p} variant="primary" icon={Plus} className="max-sm:px-2">
            <span className="max-sm:hidden">New</span>
          </Button>
        )}
      >
        {(close) =>
          items.map((c) => (
            <MenuItem key={c.key} icon={c.icon} onClick={() => (close(), setCfg(c))}>
              {c.label}
            </MenuItem>
          ))
        }
      </Menu>
      {cfg && <EntityForm cfg={cfg} open onClose={() => setCfg(null)} onSaved={(r) => nav(cfg.path(r.id))} />}
    </>
  );
}

function UserMenu() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  return (
    <Menu
      trigger={(p) => (
        <button {...p} className="flex items-center gap-2 rounded-md py-1 pr-2 pl-1 hover:bg-slate-100">
          <Avatar name={user?.name} />
          <span className="text-[13px] font-medium max-md:hidden">{user?.name}</span>
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="border-b border-line px-2 pt-1 pb-2">
            <div className="font-medium">{user?.name}</div>
            <div className="text-xs text-muted">{user?.email}</div>
            <div className="mt-1 text-[11px] text-ink">{labelOf(ROLES, user?.role)}</div>
          </div>
          <div className="pt-1">
            <MenuItem icon={Settings} onClick={() => (close(), nav("/settings"))}>
              Settings
            </MenuItem>
            <MenuItem
              icon={LogOut}
              onClick={async () => {
                await api.post("/auth/logout");
                await refresh();
              }}
            >
              Sign out
            </MenuItem>
          </div>
        </>
      )}
    </Menu>
  );
}

export function AppShell() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => setMobileNav(false), [loc.pathname]);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const { any, hasBilling, can } = useBillingAccess();
  const inBilling = hasBilling && loc.pathname.startsWith("/billing");
  const tabs: NavItem[] = inBilling
    ? BILLING_TABS.filter((t) => !t.perm || any(...t.perm)).map((t) => (t.label === "Bills" && !can("invoice.view") ? { ...t, to: can("documents.view") || can("quotation.create") ? "/billing/quotations" : "/billing/purchases" } : t))
    : hasBilling
      ? [TABS[0]!, TABS[1]!, { to: "/billing", label: "Billing", icon: Landmark }, TABS[2]!]
      : TABS;
  const native = nativeApp();
  const nav = useNavigate();
  const nativeTabs = JSON.stringify([
    ...tabs.map((t) => ({ label: t.label, path: t.to, icon: t.to.startsWith("/billing/") && t.label !== "Products" && t.label !== "Parties" ? "receipt" : (NATIVE_ICON[t.to] ?? "menu"), active: !mobileNav && isActive(t, loc.pathname) })),
    { label: "More", path: "#more", icon: "menu", active: mobileNav },
  ]);
  useEffect(() => {
    native?.setTabs(nativeTabs);
  }, [native, nativeTabs]);
  useEffect(() => {
    if (!native) return;
    document.documentElement.classList.add("gx-native");
    const onNav = (e: Event) => {
      const to = String((e as CustomEvent).detail);
      if (to === "#more") return setMobileNav((o) => !o);
      setMobileNav(false);
      nav(to);
    };
    window.addEventListener("gx:nav", onNav);
    return () => {
      window.removeEventListener("gx:nav", onNav);
      native.setTabs("[]"); // signed out: no tab bar
    };
  }, [native, nav]);
  return (
    <div className="flex h-dvh overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <aside className="hidden w-[220px] shrink-0 border-r border-line/0 bg-night lg:block dark:border-line">
        <Sidebar />
      </aside>
      {mobileNav && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-900/25" onClick={() => setMobileNav(false)} />
          <aside className="relative h-full w-72 max-w-[85vw] animate-slide-in bg-night shadow-[var(--shadow-pop)]">
            <button aria-label="Close menu" onClick={() => setMobileNav(false)} className="absolute top-4 right-3 rounded p-1 text-snow/60 hover:bg-snow/10">
              <X className="size-4" />
            </button>
            <Sidebar onNavigate={() => setMobileNav(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-white/85 px-2 backdrop-blur sm:h-16 sm:gap-2 sm:px-5">
          <button aria-label="Open menu" onClick={() => setMobileNav(true)} className="flex size-10 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden">
            <MenuIcon className="size-5" />
          </button>
          {/* Phones: a search icon in the toolbar. Tablets and up: the full search bar. */}
          <button
            onClick={() => setSearchOpen(true)}
            className="hidden h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-canvas px-3.5 text-left text-stone-400 transition-colors hover:border-stone-300 hover:bg-white sm:flex sm:max-w-md"
          >
            <Search className="size-3.5 shrink-0" />
            <span className="flex-1 truncate text-[13px]">Search accounts, contacts, campaigns…</span>
            <kbd className="rounded border border-line bg-white px-1 text-[10px] text-slate-500 max-md:hidden">{mac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            <button aria-label="Search" onClick={() => setSearchOpen(true)} className="flex size-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-ink sm:hidden">
              <Search className="size-[18px]" />
            </button>
            <QuickCreate />
            <ThemeToggle />
            <Reminders />
            <UserMenu />
          </div>
        </header>
        <ConfirmCreateHost />
        <main className="flex-1 overflow-y-auto overscroll-contain">
          <Suspense
            fallback={
              <div className="flex h-48 items-center justify-center">
                <Spinner className="size-6" />
              </div>
            }
          >
            <EntityBar visible={inBilling} />
            <Outlet />
          </Suspense>
        </main>
        {/* Phones and small tablets: thumb-reach tab bar for the screens used all day. */}
        <nav aria-label="Quick navigation" className={cn("shrink-0 border-t border-line bg-white lg:hidden", native ? "hidden" : "flex")}>
          {tabs.map((t) => {
            const active = isActive(t, loc.pathname);
            return (
              <NavLink key={t.to} to={t.to} aria-current={active ? "page" : undefined} className={cn("relative flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium", active ? "text-ink" : "text-slate-500")}>
                {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-brand-500" />}
                <t.icon className={cn("size-5", active && "text-brand-600")} />
                {t.label}
              </NavLink>
            );
          })}
          <button onClick={() => setMobileNav(true)} className="flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500">
            <MenuIcon className="size-5" />
            More
          </button>
        </nav>
      </div>
      <CommandSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}

export function PageHeader({ title, crumbs, actions, subtitle, icon: Icon }: { title: ReactNode; crumbs?: { label: string; to?: string }[]; actions?: ReactNode; subtitle?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-wrap items-end gap-3 px-4 pt-5 pb-4 sm:px-6">
      <div className="min-w-0 flex-auto max-sm:basis-full">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1 text-xs text-muted">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {c.to ? (
                  <Link to={c.to} className="hover:text-ink">
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
                {i < crumbs.length - 1 && <ChevronRight className="size-3" />}
              </span>
            ))}
          </nav>
        )}
        <h1 className="flex items-center gap-2.5 text-[21px] leading-7 font-semibold sm:truncate">
          {Icon && <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-brand-200/60 ring-inset"><Icon className="size-4" /></span>}
          {title}
        </h1>
        {subtitle && <div className="mt-0.5 text-xs text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
