"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useState, useTransition } from "react";
import { Select } from "@/components/ui/field";

type Option = { value: string; label: string };

/**
 * URL-driven filters: every view is linkable and survives refresh. With `primary`, only those filters show at first and
 * the rest wait behind "More filters" (open whenever one of them is in use), so a long list doesn't crowd the page.
 */
export function FilterBar({ filters, primary }: { filters: { name: string; label: string; options: Option[] }[]; primary?: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [more, setMore] = useState(false);

  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete("page");
    next.delete("before"); // a new filter starts from the newest results
    start(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  const shown = primary ? filters.filter((f) => primary.includes(f.name)) : filters;
  const rest = primary ? filters.filter((f) => !primary.includes(f.name)) : [];
  const restActive = rest.filter((f) => params.get(f.name)).length;

  const field = (f: (typeof filters)[number]) => (
    <label key={f.name} className="flex flex-col gap-1">
      <span className="eyebrow">{f.label}</span>
      <Select className="h-9 w-auto min-w-[150px] text-[13px]" value={params.get(f.name) ?? ""} onChange={(e) => set(f.name, e.target.value)}>
        {f.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      {shown.map(field)}
      {rest.length ? (
        <details
          open={more || restActive > 0}
          onToggle={(e) => setMore(e.currentTarget.open)}
          className="group order-last w-full basis-full [&>summary::-webkit-details-marker]:hidden"
        >
          <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground">
            More filters{restActive ? ` (${restActive} in use)` : ""}
            <CaretDownIcon size={12} aria-hidden className="transition-transform duration-150 group-open:rotate-180" />
          </summary>
          <div className="mt-1 flex flex-wrap items-end gap-3">{rest.map(field)}</div>
        </details>
      ) : null}
      {[...params.keys()].some((k) => filters.some((f) => f.name === k)) ? (
        <button
          type="button"
          onClick={() => start(() => router.replace(pathname, { scroll: false }))}
          className="h-9 px-1 text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}
