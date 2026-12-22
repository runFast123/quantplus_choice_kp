import { cookies } from "next/headers";
import { WarningIcon } from "@phosphor-icons/react/ssr";
import { MobileNav, Sidebar } from "@/components/shell/sidebar";
import { MarketClock } from "@/components/shell/market-clock";
import { Notifications } from "@/components/shell/notifications";
import { SymbolSearch } from "@/components/shell/symbol-search";
import { TenantSwitcher } from "@/components/shell/tenant-switcher";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { TickerTape } from "@/components/shell/ticker-tape";
import { UserMenu } from "@/components/shell/user-menu";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { date } from "@/lib/format";
import { supabaseServer } from "@/lib/supabase/server";
import type { NotificationRow } from "@/lib/types";
import { getTape } from "@/server/market-data";
import { isPlatformAdmin } from "@/server/privileged/admin";
import { wealthAccess } from "@/server/privileged/wealth";
import { can, displayName, requireSession } from "@/server/session";
import { refreshClaimsAction } from "./shell-actions";
import "./app-motion.css";

export default async function AppLayout({ children }: LayoutProps<"/app">) {
  // The ticker and notifications don't need the session's result (RLS reads the caller's JWT): start them now,
  // in parallel with the session check, instead of one round trip after it.
  const db = await supabaseServer();
  const tapeP = getTape(db);
  const notesP = db.from("notifications").select("*").order("created_at", { ascending: false }).limit(20);
  const s = await requireSession();
  const store = await cookies();
  const theme = store.get("qp_theme")?.value === "dark" ? "dark" : "light";

  const [tape, notesRes, admin, wealth] = await Promise.all([tapeP, notesP, isPlatformAdmin(s.userId), wealthAccess(s.userId).then(Boolean)]);

  const ent = s.entitlements;
  const planLabel = ent
    ? `${ent.plan_name}${ent.status === "trialing" ? " · trial" : ""} — until ${date(ent.current_period_end)}`
    : "No active plan";

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-[13px] focus:font-medium focus:text-primary-foreground focus:shadow-pop"
      >
        Skip to main content
      </a>
      <Sidebar
        locked={{ portfolio: !can(s, "portfolio") }}
        isPlatformAdmin={admin}
        wealth={wealth}
        planLabel={planLabel}
      />
      <div className="linen flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-[2px]">
          <div className="flex h-[52px] items-center gap-3 px-4 md:px-6">
            <div className="md:hidden">
              <Logo href="/app" className="[&>span]:hidden" />
            </div>
            <TenantSwitcher memberships={s.memberships} activeTenantId={s.activeTenantId} />
            <div className="hidden flex-1 justify-center sm:flex">
              <SymbolSearch />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <MarketClock />
              <span className="mx-2 hidden h-5 w-px bg-border lg:block" />
              <Notifications userId={s.userId} initial={(notesRes.data ?? []) as NotificationRow[]} />
              <ThemeToggle initial={theme} />
              <span className="ml-1">
                <UserMenu name={displayName(s)} email={s.email} isPlatformAdmin={admin} portfolioLocked={!can(s, "portfolio")} wealth={wealth} />
              </span>
            </div>
          </div>
          <div className="px-4 pb-2 sm:hidden">
            <SymbolSearch />
          </div>
          <TickerTape quotes={tape} />
        </header>

        {s.hookMissing ? (
          <div role="alert" className="mx-4 mt-4 flex flex-col gap-3 rounded-lg border border-coral/50 bg-coral/10 p-4 md:mx-6 md:flex-row md:items-center">
            <WarningIcon size={20} className="shrink-0 text-coral-ink" aria-hidden />
            <p className="flex-1 text-[13px] leading-5">
              <strong className="font-semibold">Workspace claim missing from your session.</strong> Enable the{" "}
              <code className="num rounded bg-foreground/[0.07] px-1">custom_access_token_hook</code> in Supabase → Authentication → Hooks,
              then refresh. Until then, saving watchlists and portfolios will be blocked by row-level security.
            </p>
            <form action={refreshClaimsAction}>
              <Button type="submit" variant="secondary" size="sm">
                Refresh session
              </Button>
            </form>
          </div>
        ) : null}

        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-24 pt-6 md:px-6 md:pb-12">
          {children}
        </main>
      </div>
      <MobileNav isPlatformAdmin={admin} wealth={wealth} />
    </div>
  );
}
