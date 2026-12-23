"use client";

import { CheckIcon, DownloadSimpleIcon, XIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date } from "@/lib/format";
import { WEALTH_FILES, WEALTH_FILE_LABEL, type WealthView } from "@/lib/wealth-report";
import { useResults } from "./shared";

const ISSUE = {
  added: "bonus or split added from a public source",
  unresolved: "price change we could not explain",
  review: "recorded bonus, split or dividend still to be checked",
  demerger: "a part of the company was split off, and the new company's shares are not counted",
  rights: "rights issue, not taken up here",
} as const;

function Issues({ issues }: { issues: WealthView["quality"][number]["issues"] }) {
  if (!issues.length) return <span className="text-muted-foreground">None noted</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {(Object.keys(ISSUE) as (keyof typeof ISSUE)[]).map((what) => {
        const found = issues.filter((i) => i.what === what);
        return found.length ? (
          <li key={what}>
            {ISSUE[what]}: <span className="num">{found.map((i) => date(i.date)).join(", ")}</span>
          </li>
        ) : null;
      })}
    </ul>
  );
}

export function DataTab() {
  const { view, meta, download, downloading, downloadError } = useResults();
  const n = (x: number) => x.toLocaleString("en-IN");
  return (
    <div data-testid="wealth-data" className="flex min-w-0 flex-col gap-4">
      <Panel title="What these figures rest on">
        <ul className="flex max-w-2xl list-disc flex-col gap-1.5 pl-5 text-[13px] leading-5">
          <li>Price history runs from {date(meta.first)} to {date(meta.asOf)}.</li>
          <li>
            Signals run to {date(meta.signalsTo)}. {meta.signalsTo < meta.asOf ? "After that day prices and dividends are counted, but no stock is bought on a new signal." : "There are none after that day."}
          </li>
          <li>The list is today&apos;s 500 largest companies, so past failures are missing and results look better than they would have been.</li>
          <li>Dividends are counted on the ex-date.</li>
          <li>Taxes are not included.</li>
          <li>
            In the whole price history, <span className="num">{n(meta.audit.addedActions)}</span> bonuses or splits were added from a public source,{" "}
            <span className="num">{n(meta.audit.unresolvedChanges)}</span> price changes could not be explained and{" "}
            <span className="num">{n(meta.audit.actionsToReview)}</span> recorded actions are still to be checked.
          </li>
        </ul>
      </Panel>
      <Panel title="Your stocks">
        <TableWrap label="Data for your stocks">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Stock</th>
                <th className={th}>Prices from</th>
                <th className={th}>Prices to</th>
                <th className={thNum}>Days with no price</th>
                <th className={thNum}>Size rank in {view.inputs.start.slice(0, 4)}</th>
                <th className={th}>Issues</th>
              </tr>
            </thead>
            <tbody>
              {view.quality.map((q) => (
                <tr key={q.symbol} className={clsx(tr, "align-top [&>td]:py-2.5")}>
                  <td className={td}>{q.name}</td>
                  <td className={clsx(td, "num")}>{date(q.first)}</td>
                  <td className={clsx(td, "num")}>{date(q.last)}</td>
                  <td className={tdNum}>{n(q.missing)}</td>
                  <td className={tdNum}>{q.rankAtStart ?? "—"}</td>
                  <td className={clsx(td, "min-w-64 whitespace-normal!")}><Issues issues={q.issues} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Panel>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Panel title="Coverage by year">
          <div className="max-h-72 overflow-y-auto" tabIndex={0} role="group" aria-label="Coverage by year, scrolls">
            <table className="w-full">
              <thead>
                <tr>
                  <th className={th}>Year</th>
                  <th className={thNum}>Companies</th>
                  <th className={thNum}>Daily prices</th>
                </tr>
              </thead>
              <tbody>
                {meta.coverage.map((c) => (
                  <tr key={c.year} className={tr}>
                    <td className={clsx(td, "num")}>{c.year}</td>
                    <td className={tdNum}>{n(c.companies)}</td>
                    <td className={tdNum}>{n(c.rows)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Checks on this run">
          <ul className="flex flex-col gap-2">
            {view.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-[13px]">
                {c.ok ? <CheckIcon size={14} className="mt-0.5 shrink-0 text-gain" aria-hidden /> : <XIcon size={14} className="mt-0.5 shrink-0 text-loss" aria-hidden />}
                <span>
                  <span className="sr-only">{c.ok ? "Passed: " : "Failed: "}</span>
                  {c.label}
                  {c.ok ? "" : " (failed)"}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title="Downloads">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {WEALTH_FILES.map((f) => (
              <Button key={f} type="button" variant="secondary" size="sm" disabled={downloading === f} onClick={() => download(f)}>
                <DownloadSimpleIcon size={14} aria-hidden /> {WEALTH_FILE_LABEL[f]}
              </Button>
            ))}
          </div>
          <FormMessage state={{ error: downloadError ?? undefined }} />
          <p className="text-[11px] text-muted-foreground">Data snapshot <span className="num break-all">{view.snapshot}</span></p>
        </div>
      </Panel>
    </div>
  );
}
