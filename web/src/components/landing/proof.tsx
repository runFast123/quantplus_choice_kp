import { EyeSlashIcon, ListChecksIcon, PlugsConnectedIcon, ScalesIcon } from "@phosphor-icons/react/ssr";
import "./landing.css";

/**
 * Proof without borrowed numbers (landing.md): where the extension works (the brokers it supports, as names) and four
 * things that are true of the product by design. No ratings, user counts or logos we don't have.
 */
const BROKERS = ["Zerodha Kite", "Groww", "Upstox", "Angel One", "Dhan", "Fyers", "Kotak Neo", "Choice FinX", "TradingView"];

export function WorksWith() {
  return (
    <section aria-label="Works on your broker's chart" className="overflow-hidden border-y border-border bg-card/70 py-4">
      <p className="sr-only">The Chrome extension works on {BROKERS.join(", ")} and more.</p>
      <div className="flex items-center gap-6" aria-hidden>
        <p className="eyebrow shrink-0 pl-5 md:pl-8">Works on your broker&apos;s chart</p>
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <div className="ww-track flex w-max">
            {[0, 1].map((copy) => (
              <p key={copy} className="flex shrink-0 items-center gap-10 pr-10 text-[15px] font-medium text-foreground/70">
                {BROKERS.map((b) => (
                  <span key={b}>{b}</span>
                ))}
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const POINTS = [
  { icon: ListChecksIcon, title: "Losing trades included", line: "Every tested trade counts, good and bad." },
  { icon: EyeSlashIcon, title: "Your holdings stay yours", line: "Not even your workspace admin or our team can see them." },
  { icon: PlugsConnectedIcon, title: "No broker login", line: "We never connect to your account or place an order." },
  { icon: ScalesIcon, title: "Research, not advice", line: "Rules and numbers, so you decide with the facts." },
] as const;

export function TrustPoints() {
  return (
    <ul className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4" data-testid="trust-points">
      {POINTS.map(({ icon: Icon, title, line }, i) => (
        <li key={title} className="fg-rise panel flex min-w-0 flex-col gap-2 p-3 sm:gap-3 sm:p-5" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="grid size-8 place-items-center sm:size-10 rounded-full bg-foreground text-background">
            <Icon size={18} aria-hidden />
          </span>
          <p className="text-[13.5px] font-semibold leading-snug sm:text-[15px]">{title}</p>
          <p className="text-[12.5px] leading-5 text-muted-foreground sm:text-[13.5px] sm:leading-6">{line}</p>
        </li>
      ))}
    </ul>
  );
}
