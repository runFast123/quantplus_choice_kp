import type { NextConfig } from "next";

// Browser-side locks on every response (ADR-079). No other site may frame ours (clickjacking); files are never
// sniffed as a different type; links to other sites don't carry our paths; features the app never uses stay off. The
// policy leaves scripts and styles alone: a nonce-based script policy is a separate, larger change (ROADMAP).
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // "How it works" became "Method" (ADR-056) and the research notes were renamed (ADR-085); old addresses keep their links
  async redirects() {
    return [
      { source: "/how-it-works", destination: "/method", permanent: true },
      // Research notes renamed so their addresses name no rule (ADR-085); old links keep working.
      { source: "/blog/sma-20-50-crossover-vs-sma-trend-rule", destination: "/blog/20-50-day-average-crossover-tested-on-nse", permanent: true },
      { source: "/blog/rsi-oversold-vs-rsi-dip-rule", destination: "/blog/rsi-below-30-tested-on-nse", permanent: true },
      { source: "/blog/buy-the-dip-20-day-low-kk-dip-rule", destination: "/blog/break-of-the-20-day-low-tested-on-nse", permanent: true },
      { source: "/blog/52-week-high-breakout-strong-trend-rule", destination: "/blog/52-week-high-breakout-tested-on-nse", permanent: true },
      { source: "/blog/200-day-moving-average-vs-200-day-trend-rule", destination: "/blog/200-day-average-cross-tested-on-nse", permanent: true },
    ];
  },
};

export default nextConfig;
