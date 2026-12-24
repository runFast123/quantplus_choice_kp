import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { seriousViolations } from "./helpers/axe";
import { expectNoHorizontalOverflow, test as signedInTest } from "./helpers/fixtures";
import { TRADE_FIELD } from "../src/lib/trade-field-data";
import { fieldRows, visibleField } from "../src/lib/trade-field";
import { HIDDEN_RULES, LIVE_RULE_KEYS } from "./helpers/rules";

/** The <html> tag the server sent, straight from the response (before any script has run), and its class list. */
function serverHtmlTag(html: string) {
  const tag = html.match(/<html[^>]*>/)?.[0] ?? "";
  return { tag, classes: (tag.match(/class="([^"]*)"/)?.[1] ?? "").split(/\s+/) };
}

test.describe("public site @mobile", () => {
  test("landing: hero, privacy matrix and a card for each page", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("NSE stock signals");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https?:\/\/[^/]+\/?$/);
    // the money-race section is gone since migration 77: its tested record described the old rule definitions
    await expect(page.getByRole("heading", { name: "Your money, followed two ways." })).toHaveCount(0);
    await expect(page.getByTestId("trust-points").locator(":scope > li")).toHaveCount(4);
    await expect(page.getByTestId("feature-grid").locator(":scope > li")).toHaveCount(6);
    await expect(page.locator("#privacy table")).toContainText("Holdings & portfolios");
    const cards = page.getByTestId("site-pages").getByRole("link");
    await expect(cards).toHaveCount(4);
    await expectNoHorizontalOverflow(page);
  });

  test("signed out: the header and the hero offer an account", async ({ page }) => {
    await page.goto("/");
    const account = page.getByTestId("account-buttons");
    await expect(account.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    await expect(account.getByRole("link", { name: "Open an account" })).toHaveAttribute("href", "/signup");
    await expect(page.locator("main").getByRole("link", { name: "Start free for 3 months" })).toHaveAttribute("href", "/signup");
    await expect(page.getByRole("link", { name: "Open the desk" })).toHaveCount(0);
  });

  test("landing: the after-the-close scene shows a signal and its close, moves, and pauses", async ({ page, browser }, info) => {
    // under test the scene is its finished still frame: a signal, how long it stays open, the trade coming back
    await page.goto("/");
    const scene = page.getByTestId("close-scene");
    await expect(scene).toHaveAttribute("data-phase", "6");
    await expect(scene).toContainText("Trend Strength");
    await expect(scene).toContainText("A trend signal on this stock, at the day's close.");
    await expect(scene).toContainText("it stays open until its closing signal.");
    await expect(scene).toContainText("Closed by its rule.");
    await expect(scene).toContainText("Trend Strength closed its trade");
    await expect(scene).toContainText("Example");
    await expect(page.getByRole("figure", { name: /An illustration/ })).toContainText("example signals");
    await expectNoHorizontalOverflow(page);
    for (const dark of [false, true]) {
      await page.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark);
      await page.waitForTimeout(400);
      const { violations } = await new AxeBuilder({ page }).include("main section:first-of-type").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    }

    // a real visitor's browser: the market moves, a rule picks a stock, and Pause holds it
    const ctx = await browser.newContext({ ...info.project.use });
    await ctx.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
    const live = await ctx.newPage();
    await live.goto("/");
    const moving = live.getByTestId("close-scene");
    await moving.scrollIntoViewIfNeeded();
    await expect(moving).toHaveAttribute("data-phase", "0");
    await expect(moving).toHaveAttribute("data-phase", "4", { timeout: 15_000 });
    await live.getByRole("button", { name: "Pause the scene" }).click();
    const held = await moving.getAttribute("data-phase");
    await live.waitForTimeout(3000);
    await expect(moving).toHaveAttribute("data-phase", held!);
    await live.getByRole("button", { name: "Play the scene" }).click();
    await expect(moving).not.toHaveAttribute("data-phase", held!, { timeout: 8_000 });
    await ctx.close();
  });

  test("landing: the video loads only when reached, plays on screen, stops by hand and stays still with reduce motion (ADR-101)", async ({ page, browser, isMobile }, info) => {
    const cut = isMobile ? "tall" : "wide";
    const asked: string[] = [];
    page.on("request", (r) => r.url().endsWith(".mp4") && asked.push(r.url()));
    await page.goto("/");
    const video = page.getByTestId("product-video");
    const paused = () => video.evaluate((v: HTMLVideoElement) => v.paused);
    await page.waitForTimeout(1500);
    expect(asked).toEqual([]); // nothing is fetched for a visitor who never scrolls to it

    await page.getByRole("heading", { name: "Watch it in 30 seconds." }).scrollIntoViewIfNeeded();
    await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.3);
    expect(asked.every((u) => u.includes(`-${cut}.mp4`)) && asked.length > 0).toBe(true); // the cut for this screen, not both
    expect(await video.evaluate((v: HTMLVideoElement) => Math.round(v.duration))).toBe(30);

    const toggle = page.getByTestId("product-video-toggle");
    await toggle.click();
    await expect.poll(paused).toBe(true);
    await expect(toggle).toHaveAccessibleName("Play the video");
    // a pause by hand stays after scrolling away and back
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);
    await video.evaluate((v) => v.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(600);
    expect(await paused()).toBe(true);
    await expectNoHorizontalOverflow(page);
    for (const dark of [false, true]) {
      await page.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark);
      await page.waitForTimeout(400);
      const { violations } = await new AxeBuilder({ page }).include('section[aria-labelledby="tour"]').withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    }

    const calm = await browser.newContext({ ...info.project.use, reducedMotion: "reduce" });
    const quiet = await calm.newPage();
    await quiet.goto("/");
    const still = quiet.getByTestId("product-video");
    await still.evaluate((v) => v.scrollIntoView({ block: "center" }));
    await quiet.waitForTimeout(1200);
    expect(await still.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    await quiet.getByRole("button", { name: "Play the video" }).click();
    await expect.poll(() => still.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false);
    await calm.close();
  });

  test("landing: every closed trade on its rule's tray, the totals from the snapshot, a note on hover and a table (ADR-080)", async ({ page }) => {
    const n = (v: number) => v.toLocaleString("en-IN");
    await page.goto("/");
    const field = page.getByTestId("trade-field");
    await field.scrollIntoViewIfNeeded();
    // Only the live rules are drawn (ADR-086): the snapshot narrowed to them.
    const shown = visibleField(TRADE_FIELD, LIVE_RULE_KEYS);
    await expect(field).toContainText(`closed ${n(shown.total)} trades`);
    await expect(field).toContainText(`${n(shown.wins)} made money and ${n(shown.total - shown.wins)} did not`);
    await expect(field.getByRole("img")).toHaveAttribute("aria-label", /closed trades by rule and result/);
    await expect(field.locator(".tf-col")).toHaveCount(shown.rows.length * (TRADE_FIELD.edges.length + 1));

    // the front tray's last column is drawn on top of everything: its note names the rule and the count
    const front = fieldRows(shown).at(-1)!;
    await field.locator(".tf-win").last().hover();
    await expect(field.getByText(`${n(front.counts[8])} of ${n(front.n)} trades`)).toBeVisible();
    await expect(field.getByText("made more than 50%")).toBeVisible();

    await field.getByText("See every number as a table").click();
    await expect(field.getByRole("table").locator("tbody tr")).toHaveCount(shown.rows.length);
    await expect(field.getByRole("rowheader", { name: front.name })).toBeVisible();
    for (const name of HIDDEN_RULES) await expect(field.getByRole("rowheader", { name })).toHaveCount(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoHorizontalOverflow(page);
  });

  test("the note after deleting an account shows on /?deleted=1 only", async ({ page }) => {
    const note = page.getByText("Your account and personal workspace have been deleted.");
    await page.goto("/?deleted=1");
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("role", "status");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(note).toHaveCount(0);
  });

  test("theme: the server sends one neutral page, and the cookie sets the class before the page scripts run", async ({ page, context, request, baseURL }) => {
    // prerendered: the same HTML whatever the cookie says, with no theme on <html>
    for (const cookie of ["qp_theme=dark", "qp_theme=light"]) {
      const { tag, classes } = serverHtmlTag(await (await request.get("/", { headers: { cookie } })).text());
      expect(tag).toContain('lang="en-IN"');
      expect(classes).not.toContain("dark");
      expect(classes).not.toContain("light");
      expect(tag).not.toContain("color-scheme");
    }
    const html = page.locator("html");
    const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

    // With every script file blocked, only the inline script in <head> can set the class: this is the first paint.
    await context.addCookies([{ name: "qp_theme", value: "dark", url: baseURL! }]);
    await page.route("**/_next/static/**/*.js", (r) => r.abort());
    await page.goto("/");
    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    await expect(html).not.toHaveClass(/(^|\s)light(\s|$)/);
    expect(await scheme()).toBe("dark");
    await page.unroute("**/_next/static/**/*.js");

    // ...and it is still there after a reload, once React has taken over
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByText("See every number as a table").click();
    await expect(page.getByRole("table", { name: /Share of each rule/ })).toBeVisible();
    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
    expect(await scheme()).toBe("dark");

    // the cookie is the source of truth: light (or no cookie) is the light theme
    await context.addCookies([{ name: "qp_theme", value: "light", url: baseURL! }]);
    await page.reload();
    await expect(html).toHaveClass(/(^|\s)light(\s|$)/);
    await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
    expect(await scheme()).toBe("light");
  });

  test("the old How it works address forwards to Method", async ({ page }) => {
    const res = await page.goto("/how-it-works");
    expect(res?.url()).toMatch(/\/method$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Four fixed rules");
  });

  test("each topic has its own page: one H1, its own title and canonical, and the navbar marks it", async ({ page }) => {
    const pages = [
      ["/method", "Four fixed rules"],
      ["/chrome-extension", "overlaid on your broker"],
      ["/pricing", "Priced by the year"],
      ["/faq", "Questions people ask"],
    ] as const;
    const titles = new Set<string>();
    for (const [path, h1] of pages) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(h1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${path}$`));
      titles.add(await page.title());
      if ((page.viewportSize()?.width ?? 0) >= 768) {
        await expect(page.getByRole("navigation", { name: "Site" }).locator('[aria-current="page"]')).toHaveAttribute("href", path);
      }
      await expectNoHorizontalOverflow(page);
    }
    expect(titles.size).toBe(pages.length);
  });

  test("the navbar stays put between pages: client-side moves, the drop follows, the page glides in", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 768, "the navbar is hidden on phones");
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Site" });
    // marks on the document and on the navbar element: a full reload or a remounted navbar would lose them
    await nav.evaluate((el) => {
      (window as unknown as { __qp: string }).__qp = "same";
      el.setAttribute("data-e2e", "same");
    });
    for (const [label, path, h1] of [
      ["Pricing", "/pricing", "Priced by the year"],
      ["Method", "/method", "Four fixed rules"],
    ] as const) {
      await nav.getByRole("link", { name: label }).click();
      await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(h1);
    }
    expect(await page.evaluate(() => (window as unknown as { __qp?: string }).__qp)).toBe("same");
    await expect(nav).toHaveAttribute("data-e2e", "same");
    await expect(page.locator(".page-in")).toHaveCount(1);
  });

  test("pricing: plan prices from the database", async ({ page }) => {
    await page.goto("/pricing");
    const pricing = page.locator("#pricing");
    await expect(pricing).toContainText("₹10,000");
    await expect(pricing).toContainText("₹15,000");
    await expect(pricing).toContainText("10-stock radar");
    const choose = pricing.getByRole("link", { name: /^(Start free|Choose )/ });
    await expect(choose).toHaveCount(3);
    for (const a of await choose.all()) await expect(a).toHaveAttribute("href", "/signup");
  });

  test("faq: answers expand, and the page carries FAQ structured data", async ({ page }) => {
    await page.goto("/faq");
    await page.getByText("Is this investment advice?").click();
    await expect(page.getByText("output of a fixed rule, applied the same way")).toBeVisible();
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.flatMap((t) => (JSON.parse(t) as { "@type": string }[]).map((x) => x["@type"]))).toEqual(expect.arrayContaining(["FAQPage", "BreadcrumbList"]));
  });

  test("old /#section links forward to the new pages", async ({ page }) => {
    await page.goto("/#pricing");
    await expect(page).toHaveURL(/\/pricing$/);
    await page.goto("/#faq");
    await expect(page).toHaveURL(/\/faq$/);
  });

  test("legal drafts and 404", async ({ page }) => {
    await page.goto("/legal/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy Policy");
    await expect(page.getByText("Draft for legal review")).toBeVisible();
    await page.goto("/legal/nope");
    await expect(page.getByText("No such page")).toBeVisible();
  });

  test("the unpublished research notes forward to Method", async ({ page }) => {
    for (const path of ["/blog", "/blog/rsi-below-30-tested-on-nse"]) {
      const res = await page.goto(path);
      expect(res?.url()).toMatch(/\/method$/);
    }
  });

  test("sitemap and robots list the public pages only", async ({ request }) => {
    const map = await (await request.get("/sitemap.xml")).text();
    expect(map).not.toContain("/blog");
    for (const path of ["/method", "/chrome-extension", "/pricing", "/faq"]) expect(map).toContain(path);
    expect(map).not.toContain("/app");
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \/app/);
    expect(robots).toContain("sitemap.xml");
  });

  test("protected routes send you to sign-in and remember where you were going", async ({ page }) => {
    await page.goto("/app/portfolio");
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fportfolio/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  });

  test("login and landing have no serious accessibility violations", async ({ page }) => {
    await page.goto("/login");
    expect(await seriousViolations(page)).toEqual([]);
    for (const path of ["/", "/method", "/chrome-extension", "/pricing", "/faq"]) {
      await page.goto(path);
      expect(await seriousViolations(page)).toEqual([]);
    }
  });
});

signedInTest.describe("public site, signed in @mobile", () => {
  signedInTest("the header, the hero and the plan buttons lead into the app; the HTML itself stays signed-out", async ({ proPage }) => {
    // prerendered: even with a session cookie the server sends the signed-out page (what a crawler gets)
    const raw = await (await proPage.request.get("/")).text();
    expect(raw).toMatch(/<a[^>]*href="\/signup"[^>]*>Open an account<\/a>/);
    expect(raw).toMatch(/<a[^>]*href="\/login"[^>]*>Sign in<\/a>/);
    expect(raw).not.toContain(">Open the desk<");

    await proPage.emulateMedia({ reducedMotion: "reduce" }); // still boxes to measure
    await proPage.goto("/");
    const account = proPage.getByTestId("account-buttons");
    await expect(account.getByRole("link", { name: "Open the desk" })).toHaveAttribute("href", "/app");
    await expect(account.getByRole("link")).toHaveCount(1);
    const hero = proPage.locator("main section").first();
    const desk = hero.getByRole("link", { name: "Open the desk" });
    await expect(desk).toHaveAttribute("href", "/app");
    const method = hero.getByRole("link", { name: "See how it works" });
    const deskBox = (await desk.boundingBox())!;
    const methodBox = (await method.boundingBox())!;

    await proPage.goto("/pricing");
    const choose = proPage.locator("#pricing").getByRole("link", { name: /^(Start free|Choose )/ });
    await expect(choose).toHaveCount(3);
    for (const a of await choose.all()) await expect(a).toHaveAttribute("href", "/app/billing");

    await proPage.goto("/legal/terms");
    await expect(proPage.getByTestId("account-buttons").getByRole("link", { name: "Open the desk" })).toBeVisible();

    // the swap moves nothing: signed out, the hero button is the same size and its neighbour is in the same place
    await proPage.context().clearCookies();
    await proPage.goto("/");
    const start = hero.getByRole("link", { name: "Start free for 3 months" });
    await expect(start).toHaveAttribute("href", "/signup");
    await expect(proPage.getByTestId("account-buttons").getByRole("link")).toHaveCount(2);
    const startBox = (await start.boundingBox())!;
    const methodOut = (await method.boundingBox())!;
    expect(Math.abs(startBox.width - deskBox.width)).toBeLessThan(0.5);
    expect(Math.abs(startBox.height - deskBox.height)).toBeLessThan(0.5);
    expect(Math.abs(methodOut.x - methodBox.x)).toBeLessThan(0.5);
    expect(Math.abs(methodOut.y - methodBox.y)).toBeLessThan(0.5);
  });
});

test.describe("public endpoints", () => {
  test("cron endpoint rejects missing and wrong secrets", async ({ request }) => {
    expect((await request.get("/api/cron/news")).status()).toBe(401);
    expect((await request.get("/api/cron/news", { headers: { authorization: "Bearer nope" } })).status()).toBe(401);
  });

  test("data export needs a session", async ({ request }) => {
    const r = await request.get("/app/settings/export", { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    expect(r.headers()["location"]).toContain("/login");
  });
});
