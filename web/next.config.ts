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
  // "How it works" became "Method" (ADR-056). The research notes are unpublished; their addresses go to Method.
  async redirects() {
    return [
      { source: "/how-it-works", destination: "/method", permanent: true },
      { source: "/blog/:path*", destination: "/method", permanent: true },
      { source: "/app/wealth", destination: "/app/quantgrowth", permanent: true },
    ];
  },
};

export default nextConfig;
