import { Badge } from "@/components/ui/data";
import { Panel, TableWrap, td, tdNum, th, thNum, tr } from "@/components/ui/layout";
import { date } from "@/lib/format";
import { RULES } from "@/lib/rules";
import { CHECKED_RULE_KEYS, type SignalCheckOverview } from "@/server/privileged/rules";

const nameOf = (key: string) => RULES.find((r) => r.key === key)?.name ?? key;
const n = (v: number) => v.toLocaleString("en-IN");

/**
 * Strategies → Signal check (ADR-087, data-testid="admin-signal-check"). Before a member sees a signal, or a message goes
 * out, a second calculation done separately must agree with it, and the candles behind it must look right. Per rule: how
 * many of the last 30 days' signals are confirmed, disagree, rest on suspect candles or wait for a check; then the
 * withheld ones. Server component: nothing to click.
 */
export function SignalCheckPanel({ overview }: { overview: SignalCheckOverview }) {
  const { rules, withheld, withheldTotal, days } = overview;
  const held = CHECKED_RULE_KEYS.reduce((a, k) => a + (rules[k]?.mismatch ?? 0) + (rules[k]?.dataSuspect ?? 0), 0);
  const waiting = CHECKED_RULE_KEYS.reduce((a, k) => a + (rules[k]?.unchecked ?? 0), 0);
  return (
    <Panel
      title="Signal check"
      meta={`last ${days} days`}
      info="Every night, after the prices are loaded, each new signal is worked out a second time by separate code. Members see a signal, and get a message about it, only when the two agree on the rule, the kind of signal, the day and the price, and the candles behind it look right (no missing days, no impossible prices, no jump without a split). A signal that fails stays hidden from members and is listed here. You see every signal."
    >
      <div data-testid="admin-signal-check" className="flex flex-col gap-4">
        <TableWrap>
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className={th}>Rule</th>
                <th className={thNum}>Confirmed</th>
                <th className={thNum}>Disagree</th>
                <th className={thNum}>Data looks wrong</th>
                <th className={thNum}>Not checked yet</th>
                <th className={th}>State</th>
              </tr>
            </thead>
            <tbody>
              {CHECKED_RULE_KEYS.map((key) => {
                const c = rules[key] ?? { ok: 0, mismatch: 0, dataSuspect: 0, unchecked: 0 };
                const bad = c.mismatch + c.dataSuspect;
                return (
                  <tr key={key} className={tr} data-rule={key}>
                    <td className={td}>
                      <span className="font-medium">{nameOf(key)}</span>
                    </td>
                    <td className={tdNum} data-col="ok">{n(c.ok)}</td>
                    <td className={tdNum} data-col="mismatch">{n(c.mismatch)}</td>
                    <td className={tdNum} data-col="data_suspect">{n(c.dataSuspect)}</td>
                    <td className={tdNum} data-col="unchecked">{n(c.unchecked)}</td>
                    <td className={td}>
                      {bad > 0 ? (
                        <Badge tone="ink">{n(bad)} withheld</Badge>
                      ) : c.unchecked > 0 ? (
                        <Badge tone="neutral">Waiting for a check</Badge>
                      ) : (
                        <Badge tone="gain">All confirmed</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>

        {held === 0 && waiting === 0 ? (
          <p className="text-[13px] text-muted-foreground">Nothing is held back: every signal of the last {days} days has been confirmed.</p>
        ) : null}

        {withheld.length ? (
          <div className="flex flex-col gap-2" data-testid="admin-withheld">
            <h3 className="eyebrow">
              Held back from members{withheldTotal > withheld.length ? ` (newest ${withheld.length} of ${n(withheldTotal)})` : ""}
            </h3>
            <TableWrap>
              <table className="w-full min-w-[720px]">
                <thead>
                  <tr>
                    <th className={th}>Stock</th>
                    <th className={th}>Day</th>
                    <th className={th}>Rule</th>
                    <th className={th}>Signal</th>
                    <th className={th}>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {withheld.map((w, i) => (
                    <tr key={`${w.symbol}-${w.strategy}-${w.type}-${w.at}-${i}`} className={tr} data-status={w.status}>
                      <td className={td + " num font-medium"}>{w.symbol}</td>
                      <td className={td + " num"}>{date(w.at)}</td>
                      <td className={td}>{nameOf(w.strategy)}</td>
                      <td className={td}>{w.type === "buy" ? "Bullish" : "Bearish"}</td>
                      <td className={td + " whitespace-normal text-muted-foreground"}>
                        <span className="mr-2 font-medium text-foreground">{w.status === "mismatch" ? "Disagrees" : "Data looks wrong"}</span>
                        {w.note ?? ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <p className="text-[12px] leading-5 text-muted-foreground">
              Run <code className="num rounded bg-muted px-1">python pipelines/eod/verify_signals.py --gate --recheck --days 30</code> after a fix to judge them again.
            </p>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
