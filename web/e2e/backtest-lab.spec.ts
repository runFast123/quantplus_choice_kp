import { HIDDEN_RULES } from "./helpers/rules";
import { expect, test } from "./helpers/fixtures";

/**
 * The stock page's Backtest Lab (ADR-085): it follows a rule's recorded trades on the stock (the same rows as Trade
 * logs) and only does arithmetic on them, so no rule logic, technique name or setting appears anywhere in the tab.
 */
test.describe("backtest lab @backtest", () => {
  test("follow a rule: headline, figures and chart, with no technique names", async ({ proPage }) => {
    await proPage.goto("/app/markets/TCS");
    await proPage.waitForLoadState("networkidle");
    await proPage.getByRole("tab", { name: "Backtest" }).click();

    const lab = proPage.getByTestId("backtest-lab");
    await expect(lab).toBeVisible();
    const rules = lab.getByRole("radiogroup", { name: "Rule" }).getByRole("radio");
    await expect(rules).toHaveCount(4); // the live rules only (ADR-086)
    for (const name of HIDDEN_RULES) await expect(lab).not.toContainText(name);

    // Pick a rule that has trades on this stock (a rule without any is disabled).
    const enabled = rules.filter({ hasNotText: /No trades on/ });
    expect(await enabled.count()).toBeGreaterThan(0);
    await enabled.first().click();
    await expect(enabled.first()).toHaveAttribute("aria-checked", "true");

    await expect(lab.getByTestId("backtest-headline")).toContainText(/Following .+ on TCS since .+ turned ₹[\d,]+ into ₹[\d,]+/);
    await expect(lab.getByTestId("backtest-headline")).toContainText("Buying and holding");
    await expect(lab.getByText("Average per trade")).toBeVisible();
    await expect(lab.getByText("Biggest fall from a high")).toBeVisible();
    await expect(lab.getByRole("img", { name: /^Line chart for TCS/ })).toBeVisible();
    await expect(lab.getByText("Following", { exact: false }).first()).toBeVisible();

    // The trades list opens and names each trade's days and result.
    await lab.getByText("See each trade").click();
    await expect(lab.getByTestId("backtest-trades").locator("tbody tr").first()).toBeVisible();

    // The monthly SIP stays one click away.
    await lab.getByRole("radio", { name: "Monthly SIP" }).click();
    await expect(lab.getByText("Worth today")).toBeVisible();

    // Nothing about how a rule works: no technique names, settings, or code.
    const tab = await lab.innerText();
    for (const word of [/Pine/i, /\bKK\b/, /\bRSI\b/, /\bSMA\b/, /Donchian/i, /crossover/i, /\b(buy|sell|target)\b/i]) {
      expect(tab).not.toMatch(word);
    }
  });
});
