import { CheckIcon, MinusIcon, XIcon } from "@phosphor-icons/react/ssr";
import clsx from "clsx";
import { Badge } from "@/components/ui/data";
import { InfoTip } from "@/components/ui/info-tip";
import { Empty, Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { price } from "@/lib/format";
import { checkRows, marginSentence, STRENGTH, type FinancialYear, type Valuation } from "@/lib/valuation";

/**
 * The stock page's Value tab (ADR-070): Pulse Value against the price, the seven value checks and the business's
 * strength, then its last few years. Research on Yahoo's yearly figures, never a tested signal.
 */
/** Crores, Indian grouping, no decimals: ₹1,66,417 Cr. */
const cr = (v: number) => `${v < 0 ? "−" : ""}₹${Math.round(Math.abs(v) / 1e7).toLocaleString("en-IN")} Cr`;

export function ValueCheck({ v, years }: { v: Valuation | null; years: FinancialYear[] }) {
  if (!v) {
    return (
      <Panel title="Pulse Value">
        <Empty title="No company figures yet.">We show this for listed companies once their yearly results are loaded.</Empty>
      </Panel>
    );
  }
  const sentence = marginSentence(v.margin_pct);
  const top = Math.max(v.pulse_value ?? 0, v.last_price ?? 0) * 1.1 || 1;
  const strength = STRENGTH[v.strength];
  const rows = checkRows(v);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <Panel
          title="Pulse Value"
          info="What the business is worth from its profit and its assets: √(22.5 × earnings per share × book value per share). A price well below it leaves a margin of safety."
        >
          {v.pulse_value == null || v.margin_pct == null ? (
            <p className="text-[13.5px] text-muted-foreground">No Pulse Value: the company made a loss or has no book value in its latest year.</p>
          ) : (
            <div className="flex flex-col gap-4" data-testid="pulse-value">
              <p className={clsx("display text-[24px] leading-tight", v.margin_pct > 0 ? "text-gain" : "text-foreground")}>{sentence}.</p>
              <div className="flex flex-col gap-2.5">
                {(
                  [
                    ["Price", v.last_price ?? 0, "bg-foreground/35"],
                    ["Pulse Value", v.pulse_value, "bg-foreground"],
                  ] as const
                ).map(([label, val, fill]) => (
                  <div key={label} className="grid grid-cols-[6.5rem_minmax(0,1fr)_6rem] items-center gap-3 text-[13px]">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="h-3 rounded-full bg-foreground/[0.06]">
                      <span className={clsx("block h-3 rounded-full", fill)} style={{ width: `${(100 * val) / top}%` }} />
                    </span>
                    <span className="num text-right">₹{price(val)}</span>
                  </div>
                ))}
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-[12.5px] sm:grid-cols-4">
                {[
                  ["Profit per share", v.eps != null ? `₹${price(v.eps)}` : "—"],
                  ["Book value per share", v.bvps != null ? `₹${price(v.bvps)}` : "—"],
                  ["P/E", v.pe != null ? String(v.pe) : "—"],
                  ["P/B", v.pb != null ? String(v.pb) : "—"],
                ].map(([k, val]) => (
                  <div key={k}>
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="num mt-0.5 text-[14px]">{val}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </Panel>

        <Panel title="Business strength" info={`How strong the business is over the long run. ${strength.info}`}>
          <div className="flex flex-col gap-4" data-testid="business-strength">
            <p className="flex items-center gap-2">
              <Badge tone={strength.tone}>{strength.label}</Badge>
            </p>
            <dl className="grid grid-cols-3 gap-3 text-[12.5px]">
              <div>
                <dt className="text-muted-foreground">Return on equity</dt>
                <dd className="num mt-0.5 text-[14px]">{v.avg_roe_pct != null ? `${v.avg_roe_pct}%` : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Debt to equity</dt>
                <dd className="num mt-0.5 text-[14px]">{v.financial ? "bank" : (v.debt_to_equity ?? "—")}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Years with cash</dt>
                <dd className="num mt-0.5 text-[14px]">
                  {v.fcf_positive_years} of {v.years}
                </dd>
              </div>
            </dl>
          </div>
        </Panel>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
        <Panel title="Value checklist" meta={`${v.checks_met} of ${v.checks_total}`} info="Seven long-term value tests on the company's latest yearly results.">
          <ul className="flex flex-col divide-y divide-border" data-testid="value-checklist">
            {rows.map((r) => (
              <li key={r.key} className="flex items-center gap-3 py-2.5 text-[13.5px]">
                <span
                  className={clsx(
                    "grid size-6 shrink-0 place-items-center rounded-full",
                    r.state === "pass" ? "bg-gain-soft text-gain" : r.state === "fail" ? "bg-loss-soft text-loss" : "bg-foreground/[0.06] text-muted-foreground",
                  )}
                >
                  {r.state === "pass" ? <CheckIcon size={13} weight="bold" aria-hidden /> : r.state === "fail" ? <XIcon size={13} weight="bold" aria-hidden /> : <MinusIcon size={13} aria-hidden />}
                </span>
                <span className="sr-only">{r.state === "pass" ? "Passed:" : r.state === "fail" ? "Not met:" : "Not used:"}</span>
                <span className={clsx("flex-1", r.state === "skip" && "text-muted-foreground")}>{r.label}</span>
                <InfoTip label={`About ${r.label}`}>{r.info}</InfoTip>
              </li>
            ))}
          </ul>
        </Panel>

        {years.length ? (
          <Panel title="The last few years" info="Yearly figures from Yahoo Finance, in ₹. Profit per share is profit divided by shares.">
            <TableWrap label="Yearly figures">
              <table className="w-full min-w-[460px]">
                <thead>
                  <tr>
                    <th className={th}>Year to</th>
                    <th className={thNum}>Revenue</th>
                    <th className={thNum}>Profit</th>
                    <th className={thNum}>Profit / share</th>
                    <th className={thNum}>Free cash</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y.fiscal_year_end} className={tr}>
                      <td className={td + " num"}>{new Date(y.fiscal_year_end).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</td>
                      <td className={tdNum}>{y.revenue != null ? cr(y.revenue) : "—"}</td>
                      <td className={clsx(tdNum, (y.net_income ?? 0) < 0 && "text-loss")}>{y.net_income != null ? cr(y.net_income) : "—"}</td>
                      <td className={tdNum}>{y.eps != null ? `₹${price(y.eps)}` : "—"}</td>
                      <td className={tdNum}>{y.operating_cf != null ? cr(y.operating_cf - (y.capex ?? 0)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Panel>
        ) : null}
        <p className="text-[12px] text-muted-foreground">Yahoo Finance yearly figures. Research, not advice; not a tested signal.</p>
      </div>
    </div>
  );
}
