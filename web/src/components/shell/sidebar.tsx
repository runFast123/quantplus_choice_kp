"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BinocularsIcon,
  BriefcaseIcon,
  ChartLineUpIcon,
  CreditCardIcon,
  FlaskIcon,
  GearSixIcon,
  PiggyBankIcon,
  ListIcon,
  LightningIcon,
  NewspaperIcon,
  PlugsIcon,
  ScalesIcon,
  ShieldCheckIcon,
  SquaresFourIcon,
  UsersThreeIcon,
  type Icon,
} from "@phosphor-icons/react";
import { Logo } from "@/components/brand/logo";

export type NavItem = { href: string; label: string; icon: Icon; locked?: boolean; exact?: boolean };
type Item = NavItem;

/**
 * Every page of the app, shared by the sidebar, the phone menu and the account menu. Alerts is hidden for now and its
 * data kept (ADR-082); Research and the Value check are one page, QuantsPulse Value. Wealth Creation is listed only for
 * those who may open it (ADR-096).
 */
export function researchPages(locked: { portfolio: boolean } = { portfolio: false }, wealth = false): NavItem[] {
  return [
    { href: "/app", label: "Overview", icon: SquaresFourIcon, exact: true },
    { href: "/app/markets", label: "Markets", icon: ChartLineUpIcon },
    { href: "/app/watchlist", label: "Market Radar", icon: BinocularsIcon },
    { href: "/app/portfolio", label: "Portfolio", icon: BriefcaseIcon, locked: locked.portfolio },
    { href: "/app/signals", label: "Signals", icon: LightningIcon },
    { href: "/app/dry-run", label: "Dry Run", icon: FlaskIcon },
    ...(wealth ? [{ href: "/app/wealth", label: "Wealth Creation", icon: PiggyBankIcon }] : []),
    { href: "/app/research", label: "QuantsPulse Value", icon: ScalesIcon },
    { href: "/app/news", label: "News", icon: NewspaperIcon },
  ];
}

export function accountPages(isPlatformAdmin: boolean): NavItem[] {
  return [
    { href: "/app/workspace", label: "Workspace", icon: UsersThreeIcon },
    { href: "/app/integrations", label: "Integrations", icon: PlugsIcon },
    { href: "/app/billing", label: "Plan & billing", icon: CreditCardIcon },
    { href: "/app/settings", label: "Settings", icon: GearSixIcon },
    ...(isPlatformAdmin ? [{ href: "/admin", label: "Platform admin", icon: ShieldCheckIcon }] : []),
  ];
}

/**
 * Menu links prefetch on intent (pointer over, keyboard focus, touch), not on sight: prefetching every menu page on each
 * page load set off a burst of server renders that the click the user actually made then waited behind.
 */
function useIntentPrefetch() {
  const router = useRouter();
  return (href: string) => {
    const go = () => router.prefetch(href);
    return { prefetch: false as const, onPointerEnter: go, onFocus: go, onTouchStart: go };
  };
}

export function Sidebar({
  locked,
  isPlatformAdmin,
  wealth,
  planLabel,
}: {
  locked: { portfolio: boolean };
  /** Wealth Creation is in the menu only for those who may open it. */
  wealth: boolean;
  isPlatformAdmin: boolean;
  planLabel: string;
}) {
  const pathname = usePathname();
  const intent = useIntentPrefetch();
  const research = researchPages(locked, wealth);
  const account = accountPages(isPlatformAdmin);

  const isActive = (i: Item) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"));

  const renderItem = (i: Item) => {
    const active = isActive(i);
    const Icon = i.icon;
    return (
      <li key={i.href}>
        <Link
          href={i.href}
          {...intent(i.href)}
          aria-current={active ? "page" : undefined}
          className={clsx(
            "group relative z-[1] flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-[color,background-color,transform] duration-200 ease-out active:scale-[0.985] motion-reduce:transition-none",
            // the active background is the group's sliding highlight (renderGroup), so the link itself stays clear
            active
              ? "font-medium text-sidebar-primary-foreground"
              : "text-sidebar-foreground/80 hover:bg-foreground/[0.06] hover:text-sidebar-foreground hover:translate-x-0.5",
          )}
        >
          <Icon size={17} weight={active ? "fill" : "regular"} aria-hidden />
          <span className="flex-1 truncate">{i.label}</span>
          {i.locked ? (
            <span
              className={clsx(
                "rounded-[3px] px-1 text-[10px] font-semibold uppercase tracking-wider",
                active ? "bg-sidebar-primary-foreground/15" : "bg-foreground/[0.07] text-foreground",
              )}
            >
              Pro
            </span>
          ) : null}
        </Link>
      </li>
    );
  };

  // One highlight per group that slides to the page you are on (app-motion.css .side-pill): each row is 36 px tall
  // with a 2 px gap, so row i sits 38 * i px down. The sidebar lives in the layout, so it stays mounted and the move
  // animates; within one group only (between groups it simply appears).
  const renderGroup = (items: Item[]) => {
    const at = items.findIndex(isActive);
    return (
      <ul className="relative isolate flex flex-col gap-0.5">
        {at >= 0 ? (
          <span
            aria-hidden
            className="side-pill pointer-events-none absolute inset-x-0 top-0 h-9 rounded-md bg-sidebar-primary shadow-sm"
            style={{ transform: `translateY(${at * 38}px)` }}
          />
        ) : null}
        {items.map(renderItem)}
      </ul>
    );
  };

  return (
    <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col overflow-y-auto overscroll-contain scroll-pt-14 border-r border-sidebar-border bg-sidebar [scrollbar-width:thin] md:flex">
      <div className="sticky top-0 z-10 flex h-[52px] shrink-0 items-center bg-sidebar px-4">
        <Logo href="/app" />
      </div>
      <nav aria-label="Primary" className="flex flex-1 flex-col gap-6 px-3 pb-4 pt-3">
        <div>
          <p className="eyebrow mb-1.5 px-2.5">Research</p>
          {renderGroup(research)}
        </div>
        <div>
          <p className="eyebrow mb-1.5 px-2.5">Account</p>
          {renderGroup(account)}
        </div>
      </nav>
      <div className="m-3 mt-auto shrink-0 rounded-md border border-sidebar-border px-3 py-2.5">
        <p className="eyebrow">Plan</p>
        <p className="mt-0.5 text-[13px] text-sidebar-foreground">{planLabel}</p>
      </div>
    </aside>
  );
}

export function MobileNav({ isPlatformAdmin = false, wealth = false }: { isPlatformAdmin?: boolean; wealth?: boolean }) {
  const pathname = usePathname();
  const intent = useIntentPrefetch();
  const [open, setOpen] = useState(false);
  const items: Item[] = [
    { href: "/app", label: "Overview", icon: SquaresFourIcon, exact: true },
    { href: "/app/markets", label: "Markets", icon: ChartLineUpIcon },
    { href: "/app/watchlist", label: "Radar", icon: BinocularsIcon },
    { href: "/app/portfolio", label: "Portfolio", icon: BriefcaseIcon },
  ];
  // Everything else lives in a sheet so phones can reach every page.
  const more: Item[] = [...researchPages(undefined, wealth).filter((p) => !items.some((i) => i.href === p.href)), ...accountPages(isPlatformAdmin)];
  const moreActive = more.some((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  const isActive = (i: Item) => (i.exact ? pathname === i.href : pathname.startsWith(i.href));
  const routeIndex = items.findIndex(isActive);
  // The highlight moves on the tap (pending), not when the next page has rendered; the route takes over once it lands.
  const [pending, setPending] = useState<{ index: number; from: string } | null>(null);
  const tapped = pending && pending.from === pathname ? pending.index : null;
  const index = open ? items.length : tapped ?? (routeIndex >= 0 ? routeIndex : moreActive ? items.length : -1);
  // Which way the highlight travels: the leading edge moves first and the trailing edge follows, so it stretches.
  const [last, setLast] = useState(index);
  const [dir, setDir] = useState<"left" | "right">("right");
  if (index !== last) {
    if (index >= 0 && last >= 0) setDir(index > last ? "right" : "left");
    setLast(index);
  }
  // A 52 px pill behind the icon, centred in the tab's column.
  const cols = items.length + 1;
  const pill =
    index >= 0
      ? {
          left: `calc(${((index + 0.5) * 100) / cols}% - 26px)`,
          right: `calc(${((cols - 1 - index + 0.5) * 100) / cols}% - 26px)`,
        }
      : undefined;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open ? (
        <div className="fixed inset-0 z-40 bg-foreground/30 md:hidden" onClick={() => setOpen(false)} aria-hidden />
      ) : null}
      {open ? (
        <div
          id="mobile-more"
          role="dialog"
          aria-label="More pages"
          className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-50 max-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-t-xl border-t border-sidebar-border bg-sidebar p-3 [scrollbar-width:thin] md:hidden animate-slide-up"
        >
          <ul className="grid grid-cols-3 gap-1">
            {more.map((i) => {
              const Icon = i.icon;
              const active = pathname === i.href || pathname.startsWith(i.href + "/");
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    {...intent(i.href)}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "flex h-16 flex-col items-center justify-center gap-1 rounded-md px-1 text-center text-[12px] leading-tight",
                      active ? "bg-sidebar-primary text-sidebar-primary-foreground" : "text-foreground hover:bg-foreground/[0.06]",
                    )}
                  >
                    <Icon size={20} weight={active ? "fill" : "regular"} aria-hidden />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="relative grid grid-cols-5">
          {/* The highlight: one pill that slides to the chosen tab and stretches on the way (globals.css .nav-pill). */}
          <span
            aria-hidden
            data-dir={dir}
            className={clsx("nav-pill absolute top-2 h-[30px] rounded-full bg-sidebar-primary shadow-sm", !pill && "opacity-0")}
            style={pill}
          />
          {items.map((i, n) => {
            const active = n === index;
            const Icon = i.icon;
            return (
              <Link
                key={i.href}
                href={i.href}
                {...intent(i.href)}
                aria-current={isActive(i) ? "page" : undefined}
                onClick={() => {
                  setOpen(false);
                  setPending({ index: n, from: pathname });
                }}
                className={clsx(
                  "relative flex h-14 flex-col items-center pt-2 text-[11px] transition-colors duration-200",
                  active ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                <span
                  className={clsx(
                    "flex h-[30px] w-[52px] items-center justify-center transition-colors duration-200",
                    active && "text-sidebar-primary-foreground",
                  )}
                >
                  <Icon size={20} weight={active ? "fill" : "regular"} aria-hidden className={active ? "nav-hop" : undefined} />
                </span>
                {i.label}
              </Link>
            );
          })}
          <button
            type="button"
            aria-expanded={open}
            aria-controls="mobile-more"
            onClick={() => setOpen((o) => !o)}
            className={clsx(
              "relative flex h-14 flex-col items-center pt-2 text-[11px] transition-colors duration-200",
              index === items.length ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            <span
              className={clsx(
                "flex h-[30px] w-[52px] items-center justify-center transition-colors duration-200",
                index === items.length && "text-sidebar-primary-foreground",
              )}
            >
              <ListIcon
                size={20}
                weight={index === items.length ? "fill" : "regular"}
                aria-hidden
                className={index === items.length ? "nav-hop" : undefined}
              />
            </span>
            More
          </button>
        </div>
      </nav>
    </>
  );
}
