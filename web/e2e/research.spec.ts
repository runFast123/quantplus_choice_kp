import { expect, HOOK_REASON, state, test } from "./helpers/fixtures";

test.describe("research desk", () => {
  test("shows a note for every covered stock with stance counts that add up", async ({ proPage }) => {
    await proPage.goto("/app/research");
    expect(await proPage.locator("tbody tr").count()).toBeGreaterThan(10);
    const title = await proPage.locator("main h2", { hasText: / notes$/ }).first().innerText();
    const total = Number(title.replace(/[^0-9]/g, ""));
    const counts = await proPage.locator('section[aria-label="Stance counts"] a .num').allTextContents();
    expect(counts.map((c) => Number(c.replace(/[^0-9]/g, ""))).reduce((a, b) => a + b, 0)).toBe(total);
  });

  test("stance card filters the table", async ({ proPage }) => {
    await proPage.goto("/app/research");
    await proPage.locator('section[aria-label="Stance counts"] a', { hasText: "cautious" }).click();
    await expect(proPage).toHaveURL(/stance=cautious/);
    // The stance cards keep showing totals for every stance while filtered.
    // Counts are grouped ("1,204"): keep the digits only.
    const counts = (await proPage.locator('section[aria-label="Stance counts"] a .num').allTextContents()).map((c) =>
      Number(c.replace(/[^0-9]/g, "")),
    );
    expect(counts.filter((c) => c > 0).length).toBeGreaterThan(1);
    const stances = await proPage.locator("tbody tr td:nth-child(2) span").first().allTextContents();
    for (const s of stances) expect(s.toLowerCase()).toContain("cautious");
  });

  test("find a stock by name, and see which stocks changed stance", async ({ proPage }) => {
    await proPage.goto("/app/research");
    await expect(proPage.getByRole("region", { name: "What changed" })).toContainText(/Turned constructive/);
    const box = proPage.getByRole("searchbox").or(proPage.getByLabel("Find a stock"));
    await box.fill("Infosys");
    await box.press("Enter");
    await expect(proPage).toHaveURL(/q=Infosys/);
    await expect(proPage.locator("tbody tr", { hasText: "INFY" }).first()).toBeVisible();
  });

  test("sort select is reflected in the URL", async ({ proPage }) => {
    await proPage.goto("/app/research");
    await proPage.getByLabel("Sort").selectOption("change");
    await expect(proPage).toHaveURL(/sort=change/);
  });
});

test.describe("stock page", () => {
  test("chart, research note with six explained factors, and outbound headlines", async ({ proPage }) => {
    await proPage.goto("/app/markets/INFY");
    await expect(proPage.locator('[role="img"][aria-label*="INFY daily price chart"] canvas').first()).toBeVisible();
    await proPage.getByRole("tab", { name: "3M" }).click();
    await expect(proPage.getByRole("tab", { name: "3M" })).toHaveAttribute("aria-selected", "true");

    await proPage.getByRole("tab", { name: "Research & news" }).click();
    await expect(proPage).toHaveURL(/#research$/);
    const note = proPage.locator("#research");
    await expect(note.getByTestId("factor")).toHaveCount(6);
    for (const label of ["Trend", "Momentum", "52-week range", "Signals", "News tone", "Exchange filings"]) {
      // match the factor's own label (a rule name such as "Trend Strength" can appear inside the Signals factor)
      await expect(note.getByTestId("factor").filter({ hasText: new RegExp(`^\\s*${label}`) })).toHaveCount(1);
    }
    // Factor values are rounded, never raw floats.
    const values = await note.locator('[aria-label$="of ±2"]').allTextContents();
    for (const v of values) expect(v.replace(/[^0-9.]/g, "").length).toBeLessThanOrEqual(4);

    const links = proPage.locator('a[target="_blank"][href^="http"]');
    if (await links.count()) {
      await expect(links.first()).toHaveAttribute("rel", /noopener/);
    }
  });

  test("Pro without an AI key is told how to add one", async ({ proPage }) => {
    test.skip(!state().hook, HOOK_REASON); // plan features come from the JWT's tenant claim
    await proPage.goto("/app/markets/INFY#research");
    await expect(proPage.getByText(/Add an Anthropic, OpenAI or Gemini key in/)).toBeVisible();
  });

  test("Basic sees the plan gate for AI reads, and no alerts (hidden, ADR-082)", async ({ basicPage }) => {
    await basicPage.goto("/app/markets/TCS");
    await expect(basicPage.getByTestId("plan-gate").filter({ hasText: "Price alerts" })).toHaveCount(0);
    await basicPage.getByRole("tab", { name: "Research & news" }).click();
    await expect(basicPage.getByText("AI reads with your own key are part of Pro.")).toBeVisible();
  });
});

test.describe("news", () => {
  test("a stock page lists that stock's own headlines, newest first (ADR-093)", async ({ proPage }) => {
    await proPage.goto("/app/markets/RELIANCE#research");
    const items = proPage.locator("#research ol > li");
    await expect(items.first()).toBeVisible();
    const times = await proPage.locator("#research ol > li time").evaluateAll((ts) => ts.map((t) => Date.parse((t as HTMLTimeElement).dateTime)));
    expect(times.length).toBeGreaterThan(5);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  test("whole-market feed with tone filter", async ({ proPage }) => {
    await proPage.goto("/app/news?scope=all");
    await expect(proPage.locator("main ol > li").first()).toBeVisible();
    await proPage.getByRole("group", { name: "Tone" }).getByRole("link", { name: "Negative" }).click();
    await expect(proPage).toHaveURL(/tone=negative/);
    // Exact badge texts only: headlines themselves can contain words like "positive".
    const badges = await proPage.locator("main ol > li").getByText(/^(\+ positive|− negative|neutral)$/).allTextContents();
    expect(badges.length).toBeGreaterThan(0);
    for (const b of badges) expect(b).toBe("− negative");
  });

  test("stocks in the news are counted and link to the stock", async ({ proPage }) => {
    await proPage.goto("/app/news?scope=all");
    const list = proPage.getByTestId("stocks-in-news");
    await expect(list.locator("li").first()).toContainText(/\d+ headlines?/);
    await expect(list.getByRole("link").first()).toHaveAttribute("href", /\/app\/markets\/.+#research$/);
    await expect(proPage.getByRole("region", { name: /^(Today|Yesterday|.*\d.*)$/ }).first()).toBeVisible();
  });

  test("only active sources are listed", async ({ proPage }) => {
    await proPage.goto("/app/news?scope=all");
    const sources = proPage.locator("section", { hasText: "How tone is scored" });
    await sources.getByText(/^Sources/).click();
    await expect(sources.getByText("Economic Times · Markets")).toBeVisible();
    await expect(sources.getByText("Moneycontrol · Market reports")).toBeVisible();
    await expect(sources.getByText("Disabled Source · Test")).toHaveCount(0);
  });

  test("'My stocks' with an empty radar explains itself", async ({ basicPage }) => {
    await basicPage.goto("/app/news");
    await expect(basicPage.getByText("Nothing on your stocks yet.")).toBeVisible();
  });
});
