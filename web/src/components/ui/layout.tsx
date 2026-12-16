import clsx from "clsx";
import type { ReactNode } from "react";
import { LockIcon } from "@phosphor-icons/react/ssr";
import { ButtonLink } from "./button";
import { InfoTip } from "./info-tip";

/**
 * A page's title and one plain sentence under it saying what the page is for (`description`), so every page opens the same
 * way. `subtitle` is a short extra line (a company name, a slug); `more` is the longer explanation, kept behind an "i"
 * next to the title for whoever wants it.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  more,
  subtitle,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  more?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
        <div className="flex items-center gap-2">
          <h1 className="display min-w-0 text-[30px] leading-[1.1] text-foreground md:text-[36px]">{title}</h1>
          {more ? (
            <InfoTip label="About this page" className="mt-1">
              {more}
            </InfoTip>
          ) : null}
        </div>
        {subtitle ? <p className="mt-1 max-w-2xl text-[14px] leading-6 text-foreground/80">{subtitle}</p> : null}
        {description ? <p className="mt-2 max-w-2xl text-[14px] leading-6 text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  meta,
  info,
  actions,
  children,
  className,
  bodyClassName,
  id,
  interactive = false,
}: {
  title?: ReactNode;
  meta?: ReactNode;
  /** The explanation, behind an "i" next to the title. */
  info?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  interactive?: boolean;
}) {
  return (
    <section id={id} className={clsx(interactive ? "panel-interactive" : "panel", "min-w-0", className)}>
      {title || actions ? (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          {/* Natural width first, so the actions wrap under the title on a narrow screen instead of squeezing it; the meta
              shrinks before the title does. */}
          <div className="flex min-w-0 flex-[1_1_auto] items-center gap-2">
            {title ? <h2 className="max-w-full shrink-0 truncate text-[13px] font-semibold tracking-wide text-foreground">{title}</h2> : null}
            {info ? <InfoTip label={typeof title === "string" ? `About ${title}` : "About this section"} className="-ml-1">{info}</InfoTip> : null}
            {meta ? <span className="min-w-0 truncate text-[12px] text-muted-foreground">{meta}</span> : null}
          </div>
          {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={clsx("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 px-1 py-6">
      <p className="display text-[19px] text-foreground">{title}</p>
      {children ? <p className="max-w-md text-[13px] leading-5 text-muted-foreground">{children}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Shown in place of a feature the current plan doesn't include. */
export function PlanGate({ feature, plan = "Pro" }: { feature: string; plan?: string }) {
  return (
    <div className="@container panel p-5" data-testid="plan-gate">
      <div className="flex flex-col items-start gap-3 @md:flex-row @md:items-center @md:justify-between">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-foreground/[0.06]">
          <LockIcon size={16} weight="regular" aria-hidden />
        </span>
        <div>
          <p className="text-[14px] font-medium">{feature}</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Included with {plan}. Upgrading keeps everything you&apos;ve already set up.
          </p>
        </div>
      </div>
      <ButtonLink href="/app/billing" size="sm" className="shrink-0">
        See plans
      </ButtonLink>
      </div>
    </div>
  );
}

/** Wide tables scroll inside their card, never the page. */
export function TableWrap({ children, label = "Table" }: { children: ReactNode; label?: string }) {
  // relative: keeps absolutely-positioned descendants (sr-only labels) inside the
  // scroller instead of stretching the page. tabIndex: keyboard users can scroll it.
  return (
    <div role="group" aria-label={`${label} — scrolls sideways`} tabIndex={0} className="relative -mx-4 overflow-x-auto px-4 [scrollbar-width:thin]">
      {children}
    </div>
  );
}

export const th = "eyebrow h-9 whitespace-nowrap px-3 text-left font-medium first:pl-0 last:pr-0";
export const thNum = th + " text-right";
export const td = "h-10 whitespace-nowrap px-3 first:pl-0 last:pr-0 text-[13px]";
export const tdNum = td + " num text-right";
export const tr = "border-t border-border/80 transition-colors duration-150 ease-out hover:bg-foreground/[0.035]";
