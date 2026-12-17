import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { seriousViolations } from "./helpers/axe";
import { expectNoHorizontalOverflow, test as signedInTest } from "./helpers/fixtures";
import { TRADE_FIELD } from "../src/lib/trade-field-data";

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
    // ₹1 lakh, followed two ways: the tested amounts, both periods
    const race = page.getByRole("heading", { name: "Your money, followed two ways." });
    await expect(race).toBeVisible();
    await expect(page.locator("main")).toContainText("₹1,62,000");
    await page.getByRole("group", { name: "Period" }).getByRole("button", { name: "Jul 2019 – Dec 2023" }).click();
    await expect(page.locator("main")).toContainText("₹5,95,000");
    // the amount slider: ₹10 lakh shows the tested figure exactly
    await page.getByLabel("If you started with").fill("6");
    await expect(page.locator("main")).toContainText("₹59,50,000");
    await expect(page.getByTestId("trust-points").locator(":scope > li")).toHaveCount(4);
    await expect(page.getByTestId("feature-grid").locator(":scope > li")).toHaveCount(6);
    await expect(page.locator("#privacy table")).toContainText("Holdings & portfolios");
    const cards = page.getByTestId("site-pages").getByRole("link");
    await expect(cards).toHaveCount(5);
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

  test("landing: the 21-second tour plays while on screen, stays still with reduce motion, and says what it shows", async ({ page, request }) => {
    const file = await request.get("/video/quantspulse-tour.mp4", { headers: { range: "bytes=0-99" } });
    expect([200, 206]).toContain(file.status());
    expect(file.headers()["content-type"]).toContain("video/mp4");

    await page.goto("/");
    const video = page.getByTestId("product-video");
    await expect(video).toHaveJSProperty("muted", true);
    await expect(video).toHaveJSProperty("paused", true); // off screen: nothing loads or plays
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0), { timeout: 15_000 }).toBe(true);
    await page.getByText("What the video shows").click();
    await expect(page.locator("#product-video-parts > li")).toHaveCount(4);
    await expectNoHorizontalOverflow(page);
    for (const dark of [false, true]) {
      await page.evaluate((d) => document.documentElement.classList.toggle("dark", d), dark);
      const { violations } = await new AxeBuilder({ page }).include('section[aria-labelledby="tour"]').withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
    }

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await expect(video).toHaveJSProperty("paused", true);
    // the visitor starts it, and a pause by hand stays
    await page.getByRole("button", { name: "Play the tour" }).click();
    await expect(video).toHaveJSProperty("paused", false);
    await page.getByRole("button", { name: "Pause the tour" }).click();
    await page.waitForTimeout(500);
    await expect(video).toHaveJSProperty("paused", true);
  });

  test("landing: the after-the-close scene says why a rule fired and its way out, moves, and pauses", async ({ page, browser }, info) => {
    // under test the scene is its finished still frame: a rule's own sentence, its way out, the trade coming back
    await page.goto("/");
    const scene = page.getByTestId("close-scene");
    await expect(scene).toHaveAttribute("data-phase", "6");
    await expect(scene).toContainText("Bedrock");
    await expect(scene).toContainText("A long, steady uptrend was confirmed.");
    await expect(scene).toContainText("Way out: a safety stop under the entry, and a planned review date.");
    await expect(scene).toContainText("Bedrock closed its trade");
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

  test("landing: every closed trade on its rule's tray, the totals from the snapshot, a note on hover and a table (ADR-080)", async ({ page }) => {
    const n = (v: number) => v.toLocaleString("en-IN");
    await page.goto("/");
    const field = page.getByTestId("trade-field");
    await field.scrollIntoViewIfNeeded();
    await expect(field).toContainText(`closed ${n(TRADE_FIELD.total)} trades`);
    await expect(field).toContainText(`${n(TRADE_FIELD.wins)} made money and ${n(TRADE_FIELD.total - TRADE_FIELD.wins)} did not`);
    await expect(field.getByRole("img")).toHaveAttribute("aria-label", /closed trades by rule and result/);
    await expect(field.locator(".tf-col")).toHaveCount(TRADE_FIELD.rows.length * (TRADE_FIELD.edges.length + 1));

    // the front tray's last column is drawn on top of everything: its note names the rule and the count
    const apex = TRADE_FIELD.rows.find((r) => r.key === "strong_trend")!;
    await field.locator(".tf-win").last().hover();
    await expect(field.getByText(`${n(apex.counts[8])} of ${n(apex.n)} trades`)).toBeVisible();
    await expect(field.getByText("made more than 50%")).toBeVisible();

    await field.getByText("See every number as a table").click();
    await expect(field.getByRole("table").locator("tbody tr")).toHaveCount(TRADE_FIELD.rows.length);
    await expect(field.getByRole("rowheader", { name: "Apex" })).toBeVisible();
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

    // ...and it is still there after a reload, once React has taken over (the period buttons only answer when it has)
    await page.reload();
    await page.getByRole("group", { name: "Period" }).getByRole("button", { name: "Jul 2019 – Dec 2023" }).click();
    await expect(page.locator("main")).toContainText("₹5,95,000");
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
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Seven published rules");
  });

  test("each topic has its own page: one H1, its own title and canonical, and the navbar marks it", async ({ page }) => {
    const pages = [
      ["/method", "Seven published rules"],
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
      ["Research", "/blog", "The usual way to use an indicator"],
      ["Method", "/method", "Seven published rules"],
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
    await expect(page.getByText("mechanical output of a fixed rule")).toBeVisible();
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

  test("blog: five research notes, each with one H1, the short answer, charts and structured data", async ({ page }) => {
    await page.goto("/blog");
    await expect(page.getByTestId("blog-list").getByRole("link")).toHaveCount(5);
    const hrefs = await page.getByTestId("blog-list").getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByTestId("blog-answer")).toBeVisible();
      await expect(page.getByTestId("blog-stats")).toBeVisible();
      await expect(page.locator("figure svg").first()).toBeVisible();
      const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
      const types = ld.flatMap((t) => (JSON.parse(t) as { "@type": string }[]).map((x) => x["@type"]));
      expect(types).toEqual(expect.arrayContaining(["BlogPosting", "FAQPage", "BreadcrumbList"]));
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", new RegExp(`${href}$`));
      await expectNoHorizontalOverflow(page);
    }
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("blog: the measure buttons switch the chart, the numbers open as a table", async ({ page }) => {
    await page.goto("/blog/rsi-below-30-tested-on-nse");
    await page.getByRole("button", { name: "Average trade" }).click();
    await expect(page.getByText("The average trade, after costs")).toBeVisible();
    await page.getByText("Show the numbers").first().click();
    await expect(page.getByRole("cell", { name: "2024 to 2026" }).first()).toBeVisible();
  });

  test("sitemap and robots list the public pages only", async ({ request }) => {
    const map = await (await request.get("/sitemap.xml")).text();
    expect(map).toContain("/blog/20-50-day-average-crossover-tested-on-nse");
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
