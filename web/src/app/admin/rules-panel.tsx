"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/data";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date } from "@/lib/format";
import type { ActionState } from "@/lib/errors";
import { setRuleStatusAction } from "./actions";

export interface RuleRow {
  key: string;
  name: string;
  kind: string;
  why: string;
  /** null: the rule has no row in the setting yet, so it is hidden. */
  status: "live" | "hidden" | null;
  lastSignalAt: string | null;
  signals90: number;
  updatedAt: string | null;
}

/** The Strategies panel: the Live / Hidden switch per rule, each asking first (data-testid="admin-rules"). */
export function RulesPanel({ rows }: { rows: RuleRow[] }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [state, setState] = useState<ActionState>(undefined);
  const [pending, start] = useTransition();
  const live = rows.filter((r) => r.status === "live").length;

  const confirm = (r: RuleRow) => {
    const status = r.status === "live" ? "hidden" : "live";
    start(async () => {
      setState(await setRuleStatusAction({ key: r.key, status }));
      setAsking(null);
    });
  };

  return (
    <Panel
      title="Strategies"
      meta={`${live} of ${rows.length} live`}
      info="Live rules are seen by every member: on the stock page, the Signals page, the Markets lists, messages and the Chrome extension. A hidden rule keeps running and its signals keep being stored, and you still see them here; members see nothing of it."
    >
      <div data-testid="admin-rules" className="flex flex-col gap-3">
        <FormMessage state={state} />
        <TableWrap>
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <th className={th}>Rule</th>
                <th className={th}>Key</th>
                <th className={th}>Shown to members</th>
                <th className={th}>Last signal</th>
                <th className={thNum}>Signals, last 90 days</th>
                <th className={th}>
                  <span className="sr-only">Switch</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const on = r.status === "live";
                return (
                  <tr key={r.key} className={tr} data-rule={r.key} data-status={r.status ?? "hidden"}>
                    <td className={td} title={r.why}>
                      <span className="font-medium">{r.name}</span>
                      {r.kind ? <span className="ml-2 text-[11.5px] text-muted-foreground">{r.kind === "trend" ? "Trend" : "Dip"}</span> : null}
                    </td>
                    <td className={td + " num text-muted-foreground"}>{r.key}</td>
                    <td className={td}>
                      <Badge tone={on ? "gain" : "neutral"}>{on ? "Live" : r.status === null ? "Hidden (no setting yet)" : "Hidden"}</Badge>
                    </td>
                    <td className={td + " num"}>{r.lastSignalAt ? date(r.lastSignalAt) : "—"}</td>
                    <td className={tdNum}>{r.signals90.toLocaleString("en-IN")}</td>
                    <td className={td + " text-right"}>
                      {r.status === null ? null : asking === r.key ? (
                        <span className="inline-flex items-center gap-2" role="group" aria-label={`Confirm: ${on ? "hide" : "show"} ${r.name}`}>
                          <span className="whitespace-normal text-[12px] text-muted-foreground">
                            {on ? `Hide ${r.name} from every member?` : `Show ${r.name} to every member?`}
                          </span>
                          <Button size="sm" variant={on ? "danger" : "primary"} disabled={pending} aria-busy={pending} onClick={() => confirm(r)} data-testid={`confirm-${r.key}`}>
                            {pending ? "Saving…" : on ? "Yes, hide it" : "Yes, show it"}
                          </Button>
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(null)}>
                            Cancel
                          </Button>
                        </span>
                      ) : (
                        <Button size="sm" variant="secondary" disabled={pending} onClick={() => { setState(undefined); setAsking(r.key); }} data-testid={`switch-${r.key}`}>
                          {on ? "Hide" : "Make live"}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
        <p className="text-[12px] leading-5 text-muted-foreground">
          Every switch is written to the audit log (the rule and its new state only). A new rule is added with one insert into{" "}
          <code className="num rounded bg-muted px-1">rule_settings</code> and appears here.
        </p>
      </div>
    </Panel>
  );
}
