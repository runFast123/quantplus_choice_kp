"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/data";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/layout";
import type { ActionState } from "@/lib/errors";
import { setPageStatusAction } from "./actions";

const PAGE_NAME: Record<string, string> = { wealth: "Wealth Creation" };

/** Optional pages with a Live / Hidden switch that asks first (ADR-096). Platform admins always see the page. */
export function PagesPanel({ rows }: { rows: { key: string; status: "live" | "hidden" }[] }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [state, setState] = useState<ActionState>(undefined);
  const [pending, start] = useTransition();
  if (!rows.length) return null;
  return (
    <Panel title="Pages" info="A hidden page is left out of members' menus and can't be opened by its address. Platform admins still see it.">
      <div data-testid="admin-pages" className="flex flex-col gap-3">
        <FormMessage state={state} />
        <ul className="divide-y divide-border">
          {rows.map((r) => {
            const on = r.status === "live";
            const name = PAGE_NAME[r.key] ?? r.key;
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-3 py-2.5" data-page={r.key} data-status={r.status}>
                <span className="font-medium">{name}</span>
                <Badge tone={on ? "gain" : "neutral"}>{on ? "Live" : "Hidden"}</Badge>
                <span className="ml-auto inline-flex flex-wrap items-center gap-2">
                  {asking === r.key ? (
                    <>
                      <span className="text-[12px] text-muted-foreground">{on ? `Hide ${name} from every member?` : `Show ${name} to every member?`}</span>
                      <Button
                        size="sm"
                        variant={on ? "danger" : "primary"}
                        disabled={pending}
                        aria-busy={pending}
                        onClick={() => start(async () => {
                          setState(await setPageStatusAction({ key: r.key, status: on ? "hidden" : "live" }));
                          setAsking(null);
                        })}
                      >
                        {pending ? "Saving…" : on ? "Yes, hide it" : "Yes, show it"}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(null)}>Cancel</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => { setState(undefined); setAsking(r.key); }}>{on ? "Hide" : "Make live"}</Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Panel>
  );
}
