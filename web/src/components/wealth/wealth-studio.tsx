"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bone } from "@/components/ui/skeleton";
import type { WealthFile, WealthInputs, WealthView } from "@/lib/wealth-report";
import { Answer } from "./answer";
import { PlanForm, firstPlan, planInputs, type PlanDraft } from "./plan-form";
import { ResultTabs } from "./result-tabs";
import { ResultsContext, saveFile, type ChartPick, type WealthMeta } from "./shared";
import { SignalChart } from "./signal-chart";

const FAILED = "The run didn't finish. Try again.";

async function post(body: unknown, signal?: AbortSignal): Promise<Response> {
  const res = await fetch("/api/wealth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  if (!res.ok) {
    const said = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(said?.error ?? FAILED);
  }
  return res;
}
const message = (e: unknown) => (e instanceof Error && !(e instanceof TypeError) ? e.message : FAILED);

export function WealthStudio({ meta }: { meta: WealthMeta }) {
  const [draft, setDraft] = useState<PlanDraft>(() => firstPlan(meta));
  const [result, setResult] = useState<{ view: WealthView; key: string } | null>(null);
  const [running, setRunning] = useState(() => draft.symbols.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<WealthFile | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const [pick, setPick] = useState<ChartPick | null>(null);
  const choose = useCallback((symbol: string, signalDate: string | null, fromList = false) => {
    setPick((p) => ({ symbol, signalDate, seq: (p?.seq ?? 0) + 1, jump: (p?.jump ?? 0) + (fromList ? 1 : 0) }));
  }, []);

  /** Sends one plan; a newer one cancels it. Nothing is set before the first await. */
  const send = useCallback(async (inputs: WealthInputs) => {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    try {
      const view = (await (await post(inputs, mine.signal)).json()) as WealthView;
      if (mine.signal.aborted) return;
      setResult({ view, key: JSON.stringify(inputs) });
      setPick(null);
      setError(null);
      setDownloadError(null);
    } catch (e) {
      if (mine.signal.aborted) return;
      setError(message(e));
    }
    setRunning(false);
  }, []);

  // Once on load, so the page isn't empty.
  const initial = useRef(draft);
  useEffect(() => {
    if (initial.current.symbols.length) void send(planInputs(initial.current));
    return () => request.current?.abort();
  }, [send]);

  const run = () => {
    setRunning(true);
    setError(null);
    void send(planInputs(draft));
  };

  const view = result?.view;
  const download = useCallback(
    async (file: WealthFile) => {
      if (!view) return;
      setDownloading(file);
      setDownloadError(null);
      try {
        saveFile(await (await post({ ...view.inputs, file })).blob(), `quantgrowth-${file}.csv`);
      } catch (e) {
        setDownloadError(message(e));
      }
      setDownloading(null);
    },
    [view],
  );

  const results = useMemo(() => (view ? { view, meta, download, downloading, downloadError, pick, choose } : null), [view, meta, download, downloading, downloadError, pick, choose]);
  const stale = result !== null && result.key !== JSON.stringify(planInputs(draft));

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PlanForm meta={meta} draft={draft} onChange={setDraft} onRun={run} running={running} error={error} />
      <p role="status" className="sr-only">{running ? "Running your plan." : view ? "Results are ready." : ""}</p>
      {results ? (
        <ResultsContext.Provider value={results}>
          {stale ? (
            <p data-testid="wealth-stale" className="rounded-md border border-dashed border-foreground/50 px-3 py-2 text-[13px] text-foreground">
              {running ? "Updating. The results below are from your last run." : "Not updated yet. The results below are from your last run; press Run to update them."}
            </p>
          ) : null}
          <Answer />
          <SignalChart />
          <ResultTabs />
        </ResultsContext.Provider>
      ) : running ? (
        <div className="panel p-4" aria-hidden>
          <Bone className="h-5 w-full max-w-xl bg-foreground/[0.08]" />
          <Bone className="mt-4 h-[280px] w-full bg-foreground/[0.04]" />
        </div>
      ) : null}
    </div>
  );
}
