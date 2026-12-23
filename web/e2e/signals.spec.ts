import { HIDDEN_RULES, LIVE_RULES } from "./helpers/rules";
import { expect, test } from "./helpers/fixtures";

/**
 * Signals page (ADR-035, ADR-039): today's market, fresh buys and next-session levels first; the full list, the five
 * rules with their health, and the track record one tab at a time. Copy stays research, never advice.
 */
test.describe("signals @mobile", () => {
  test("today first, then the seven rules and the track record in their own tabs", async ({ proPage }, info) => {
    await proPage.goto("/app/signals?scope=all");
    await expect(proPage.getByRole("region", { name: "Market weather" })).toContainText(/Market weather: (Sunny|Mixed|Stormy|Unknown)/);
    // The page says what it is for in one plain sentence under its title.
    await expect(proPage.getByText("Signals are research prompts, not advice.")).toBeVisible();
    const tabs = proPage.getByRole("tablist", { name: "Signals" });
    await expect(tabs.getByRole("tab", { name: "Today" })).toHaveAttribute("aria-selected", "true");
    await expect(proPage.getByRole("heading", { name: "Fresh bullish signals" })).toBeVisible();
    // No short-term rule is live (ADR-086), so no entry levels
    await expect(proPage.getByRole("heading", { name: "Entry levels for the next session" })).toHaveCount(0);
    await proPage.screenshot({ path: info.outputPath("signals.png"), fullPage: true });

    await tabs.getByRole("tab", { name: "Rules", exact: true }).click();
    await expect(proPage).toHaveURL(/#rules$/);
    const sma = proPage.getByRole("article", { name: "Structural Momentum" });
    await expect(sma).toContainText("A long-term signal. It has no closing signal.");
    await sma.getByText("Tested record", { exact: true }).click();
    await expect(sma).toContainText("Entry-only rule tested on NSE prices (May 2008");
    await expect(sma).toContainText("+24.4% average");
    for (const rule of LIVE_RULES) await expect(proPage.getByRole("article", { name: rule })).toBeVisible();
    // A hidden rule has no card, and its name is nowhere on the page
    for (const rule of HIDDEN_RULES) await expect(proPage.getByRole("article", { name: rule })).toHaveCount(0);
    for (const rule of HIDDEN_RULES) await expect(proPage.locator("main")).not.toContainText(rule);

    await tabs.getByRole("tab", { name: "Track record" }).click();
    await expect(proPage.getByRole("heading", { name: "Track record" })).toBeVisible();
  });

  test("a live rule's filter lists only its signals; a hidden rule's link lists none of it", async ({ proPage }) => {
    await proPage.goto("/app/signals?scope=all&strategy=structural-momentum#all");
    const rows = proPage.locator("main").locator("tbody tr:visible, [data-testid=signal-cards] > li:visible");
    await expect(rows.first().or(proPage.getByText("No signals.", { exact: true }))).toBeVisible();
    const n = await rows.count();
    for (let i = 0; i < Math.min(n, 10); i++) await expect(rows.nth(i)).toContainText("Structural Momentum");
    // the old link for a hidden rule is ignored: the list is the live rules, none of it Apex
    await proPage.goto("/app/signals?scope=all&strategy=apex#all");
    await expect(proPage.getByRole("tab", { name: "All signals" })).toHaveAttribute("aria-selected", "true");
    await expect(proPage.locator("main")).not.toContainText("Apex");
  });

  test("the list shows the live rules only: no old rules, no filter to ask for them", async ({ proPage }) => {
    await proPage.goto("/app/signals?scope=all#all");
    const rows = proPage.locator("main").locator("tbody tr:visible, [data-testid=signal-cards] > li:visible");
    await expect(rows.first()).toBeVisible();
    for (let i = 0; i < Math.min(await rows.count(), 15); i++) await expect(rows.nth(i)).not.toContainText("(old rule)");
    await expect(proPage.getByRole("group", { name: "Rules" })).toHaveCount(0);
  });
});
