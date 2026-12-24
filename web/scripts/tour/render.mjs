/**
 * Renders the landing page's product video (film.html) to public/video: a wide (1920 x 1080) and a phone (1080 x 1350)
 * version, each with a poster. Every frame is drawn for its own moment and photographed, so nothing is ever dropped.
 *   npm run build && FFMPEG=path/to/ffmpeg node scripts/tour/render.mjs [wide|tall] [--stills 2,7,12 --out dir]
 * Needs a build (the site's own fonts are read from .next/static) and an ffmpeg with libx264. See ADR-101.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const HERE = dirname(fileURLToPath(import.meta.url)), WEB = join(HERE, "..", ".."), STATIC = join(WEB, ".next", "static");
const args = process.argv.slice(2), opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const stills = opt("--stills")?.split(",").map(Number), FPS = 30, WORKERS = 4;
const versions = args.filter((a) => a === "wide" || a === "tall");
const SIZE = { wide: [1920, 1080], tall: [1080, 1350] };
const POSTER_AT = 13.95;

// the site's @font-face rules, with the family names the film uses
const css = readdirSync(STATIC, { recursive: true }).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(STATIC, f), "utf8")).join("\n");
const fonts = (css.match(/@font-face\s*{[^}]*url[^}]*}/g) ?? []).map((r) => r.replace(/url\(["']?[^)"']*?([^/)"']+\.woff2)["']?\)/g, "url(/font/$1)")).join("\n");
if (!fonts.includes("/font/")) throw new Error("No fonts in .next/static: run `npm run build` first.");

const TYPES = { ".html": "text/html", ".json": "application/json", ".webp": "image/webp", ".woff2": "font/woff2" };
const files = Object.fromEntries(readdirSync(STATIC, { recursive: true }).filter((f) => f.endsWith(".woff2")).map((f) => [f.split(/[\\/]/).at(-1), join(STATIC, f)]));
const server = createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname.slice(1);
  try {
    let body = readFileSync(name.startsWith("font/") ? files[name.slice(5)] : join(HERE, name.replace(/[^\w.-]/g, "")));
    if (name === "film.html") body = String(body).replace("<style>", `<style>${fonts}</style><style>`);
    res.writeHead(200, { "content-type": TYPES[extname(name)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0);
await once(server, "listening");

const browser = await chromium.launch({ channel: "chrome" });
const open = async (v) => {
  const [width, height] = SIZE[v], page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (e) => { throw e; });
  await page.goto(`http://localhost:${server.address().port}/film.html?v=${v}`);
  await page.evaluate(() => window.ready);
  return page;
};
const shot = async (page, t, o = { type: "jpeg", quality: 97 }) => { await page.evaluate((x) => window.seek(x), t); return page.screenshot(o); };

for (const v of versions.length ? versions : ["wide", "tall"]) {
  const first = await open(v), frames = Math.round((await first.evaluate(() => window.DUR)) * FPS);
  if (stills) {
    mkdirSync(opt("--out"), { recursive: true });
    for (const t of stills) writeFileSync(join(opt("--out"), `${v}-${String(t).padStart(5, "0")}.jpg`), await shot(first, t));
    continue;
  }
  const dir = join(WEB, "public", "video"); mkdirSync(dir, { recursive: true });
  const ff = (extra, target) => spawn(process.env.FFMPEG ?? "ffmpeg", ["-y", "-loglevel", "error", ...extra, target], { stdio: ["pipe", "inherit", "inherit"] });
  const enc = ff(["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-an", "-c:v", "libx264", "-preset", "veryslow", "-crf", "21", "-tune", "animation", "-vf", "scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-g", "60", "-movflags", "+faststart"], join(dir, `quantspulse-evening-${v}.mp4`));
  const pages = [first, ...(await Promise.all(Array.from({ length: WORKERS - 1 }, () => open(v))))];
  for (let i = 0; i < frames; i += WORKERS) {
    const batch = await Promise.all(pages.map((pg, k) => (i + k < frames ? shot(pg, (i + k) / FPS) : null)));
    for (const b of batch) if (b && !enc.stdin.write(b)) await once(enc.stdin, "drain");
  }
  enc.stdin.end(); const [code] = await once(enc, "close"); if (code) throw new Error(`ffmpeg ended with ${code}`);
  const png = await shot(first, POSTER_AT, { type: "png" }), pic = ff(["-f", "png_pipe", "-i", "-", "-frames:v", "1", "-quality", "84"], join(dir, `quantspulse-evening-${v}.webp`));
  pic.stdin.end(png); await once(pic, "close"); await Promise.all(pages.map((x) => x.close()));
  console.log(`${v}: ${frames} frames`);
}
await browser.close(); server.close();
