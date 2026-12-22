"use client";

import clsx from "clsx";
import { useState } from "react";
import { Delta } from "@/components/ui/data";
import { FormMessage } from "@/components/ui/field";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date, signedRupees } from "@/lib/format";
import { levelsDrawdown, parseLevels } from "@/lib/wealth-report";
import { sameFlowsBenchmark } from "@/lib/wealth-sim";
import { useResults, whole } from "./shared";

type Loaded = { name: string; levels: Record<string, number> } | { name: string; error: string };
const MAX_BYTES = 5_000_000;

/** The same instalments in a fund or index the member brings. The file is read here and goes nowhere. */
export function CompareTab() {
  const { view } = useResults();
  const [file, setFile] = useState<Loaded | null>(null);

  const read = async (f: File | undefined) => {
    if (!f) return setFile(null);
    if (f.size > MAX_BYTES) return setFile({ name: f.name, error: "That file is too large. It should be under 5 MB." });
    const parsed = parseLevels(await f.text());
    setFile(parsed.ok ? { name: f.name, levels: parsed.levels } : { name: f.name, error: parsed.error });
  };

  const levels = file && "levels" in file ? file.levels : null;
  const dates = levels ? Object.keys(levels).sort() : [];
  const bench = levels ? sameFlowsBenchmark(view.flows, levels, view.to) : null;
  const fall = levels ? levelsDrawdown(levels, view.from, view.to) : null;
  const s = view.summary;
  const yearly = (x: number | null) => (x === null ? "n/a" : <Delta value={x * 100} />);

  return (
    <Panel title="Compare with a fund or index">
      <div data-testid="wealth-compare" className="flex flex-col gap-4">
        <p className="max-w-2xl text-[13px] leading-5 text-muted-foreground">
          Choose a CSV file of a total-return index or a fund, with one “date,level” line per day (for example 2024-01-31,1234.50). We put the same monthly amounts into it on the same days. The file is read in your browser only; it isn&apos;t uploaded.
        </p>
        <div>
          <label htmlFor="compare-file" className="mb-1.5 block text-[13px] font-medium">CSV file</label>
          <input
            id="compare-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(e) => void read(e.target.files?.[0])}
            className="block w-full max-w-md text-[13px] text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-card file:px-3 file:py-1.5 file:text-[13px] file:text-foreground hover:file:border-foreground"
          />
        </div>
        {file && "error" in file ? <FormMessage state={{ error: file.error }} /> : null}
        {levels ? (
          <p className="text-[12.5px] text-muted-foreground">
            The file has <span className="num">{dates.length.toLocaleString("en-IN")}</span> days, from <span className="num">{date(dates[0])}</span> to <span className="num">{date(dates[dates.length - 1])}</span>.
          </p>
        ) : null}
        {bench && !bench.ok ? (
          <FormMessage
            state={{
              error: `No comparison: the file has no level for ${bench.missing.length} ${bench.missing.length === 1 ? "date" : "dates"} that are needed, such as ${bench.missing.slice(0, 4).map((d) => date(d)).join(", ")}.`,
            }}
          />
        ) : null}
        {bench?.ok ? (
          <>
            <TableWrap label="Comparison">
              <table className="w-full max-w-2xl">
                <thead>
                  <tr>
                    <th className={th}><span className="sr-only">Figure</span></th>
                    <th className={clsx(thNum, "max-sm:px-1.5")}>Your plan</th>
                    <th className={clsx(thNum, "max-sm:px-1.5")}>The file</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className={tr}>
                    <th scope="row" className={clsx(td, "whitespace-normal pr-1 text-left font-normal")}>Value on {date(view.to)}</th>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{whole(s.wealth)}</td>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{whole(bench.wealth)}</td>
                  </tr>
                  <tr className={tr}>
                    <th scope="row" className={clsx(td, "whitespace-normal pr-1 text-left font-normal")}>Yearly return</th>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{yearly(s.xirr)}</td>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{yearly(bench.xirr)}</td>
                  </tr>
                  <tr className={tr}>
                    <th scope="row" className={clsx(td, "whitespace-normal pr-1 text-left font-normal")}>Deepest fall</th>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{yearly(s.maxDrawdown)}</td>
                    <td className={clsx(tdNum, "max-sm:px-1.5 max-sm:text-[12px]")}>{yearly(fall)}</td>
                  </tr>
                </tbody>
              </table>
            </TableWrap>
            {s.wealth !== null ? (
              <p className="text-[13px]">
                Difference (your plan less the file): <span className="num whitespace-nowrap">{signedRupees(s.wealth - bench.wealth)}</span>
              </p>
            ) : null}
            <p className="text-[12.5px] text-muted-foreground">Index and fund levels treat fees and tax differently, so check what yours includes.</p>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
