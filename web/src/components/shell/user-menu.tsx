"use client";

import clsx from "clsx";
import { SignOutIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/(auth)/actions";
import { accountPages, researchPages, type NavItem } from "@/components/shell/sidebar";

/**
 * The account menu (top right): who is signed in, then every page of the app (ADR-082), so any page is one click away
 * from anywhere, then sign out.
 */
export function UserMenu({
  name,
  email,
  isPlatformAdmin = false,
  portfolioLocked = false,
  wealth = false,
}: {
  name: string;
  email: string;
  isPlatformAdmin?: boolean;
  portfolioLocked?: boolean;
  wealth?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isActive = (i: NavItem) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(i.href + "/"));
  const item = (i: NavItem, compact: boolean) => {
    const Icon = i.icon;
    const active = isActive(i);
    return (
      <Link
        key={i.href}
        role="menuitem"
        href={i.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={clsx(
          "flex items-center gap-2 rounded-md px-2.5 text-[13px] transition-colors duration-150",
          compact ? "h-9" : "h-8",
          active ? "bg-foreground/[0.07] font-medium" : "hover:bg-foreground/[0.06]",
        )}
      >
        <Icon size={15} weight={active ? "fill" : "regular"} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="truncate">{i.label}</span>
        {i.locked ? <span className="ml-auto rounded-[3px] bg-foreground/[0.07] px-1 text-[10px] font-semibold uppercase tracking-wider">Pro</span> : null}
      </Link>
    );
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="grid size-9 place-items-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground transition-opacity hover:opacity-90"
      >
        {initials || "QP"}
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Account menu"
          data-testid="user-menu"
          className="absolute right-0 top-11 z-40 max-h-[calc(100dvh-4.5rem)] w-[min(360px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1.5 shadow-pop [scrollbar-width:thin] animate-scale-in"
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-[13px] font-medium">{name}</p>
            <p className="truncate text-[12px] text-muted-foreground">{email}</p>
          </div>
          <div className="my-1 h-px bg-border" />
          <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] text-muted-foreground">Pages</p>
          <div className="grid grid-cols-2 gap-0.5">{researchPages({ portfolio: portfolioLocked }, wealth).map((i) => item(i, true))}</div>
          <div className="my-1 h-px bg-border" />
          <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] text-muted-foreground">Account</p>
          <div className="flex flex-col gap-0.5">{accountPages(isPlatformAdmin).map((i) => item(i, false))}</div>
          <div className="my-1 h-px bg-border" />
          <form action={signOut}>
            <button role="menuitem" type="submit" className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] hover:bg-foreground/[0.06]">
              <SignOutIcon size={15} aria-hidden className="text-muted-foreground" /> Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
