import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

/**
 * How a signal rule decides to open or close a trade is private. This reads the sources of everything the public or a
 * member can see (pages, components, shared helpers, server answers) and fails if a description of a rule comes back.
 * Comments are left out: they never reach a browser from a server file, and are stripped from client bundles.
 * Ordinary chart studies (SMA, EMA, RSI, Bollinger, MACD) are stock facts and stay allowed; words that only ever
 * described a rule do not.
 */
const SRC = join(import.meta.dirname, "..");
const SKIP = [/^app[\\/]admin[\\/]/, /\.test\.mts$/, /database\.types\.ts$/];

/** Phrases that describe how a rule works. */
const BANNED: RegExp[] = [
  /super[ -]?trend (turns?|flips?|breakout|line)/i,
  /\bCCI\b/,
  /swing low/i,
  /long[- ]term turn up/i,
  /turn(ing|s|ed)? (up in a stock|down)/i,
  /(deep|long)[^"'`\n]{0,20}\bslump (starting|started)/i,
  /(sharp|short|deeper)[^"'`\n]{0,20}\bpullback in a rising/i,
  /dip in a rising stock/i,
  /(breaking|broke) out to new ground/i,
  /fresh trend/i,
  /steady uptrend/i,
  /session ends (below|under)/i,
  /ends a (session|day) under/i,
  /closes (on|when) (the bounce|its trend|a session)/i,
  /closes on the session/i,
  /safety level (is )?(broken|breaks)/i,
  /looks for (\{|\$\{)/i,
  /crosses (above|below)/i,
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mts)$/.test(name) ? [p] : [];
  });
}

/** Source without its comments (a rough strip is enough: a URL's "//" keeps the text before it). */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\"'`])\/\/.*$/gm, "$1");

test("no public or member source describes how a signal rule works", () => {
  const found: string[] = [];
  for (const path of files(SRC)) {
    const name = relative(SRC, path);
    if (SKIP.some((s) => s.test(name))) continue;
    const text = code(readFileSync(path, "utf8"));
    for (const phrase of BANNED) {
      const hit = text.match(phrase);
      if (hit) found.push(`${name}: ${hit[0]}`);
    }
  }
  assert.deepEqual(found, []);
});
