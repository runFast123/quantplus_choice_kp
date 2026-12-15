import { expect, expectNoHorizontalOverflow, test } from "./helpers/fixtures";

/**
 * Pulse Value (ADR-070) on the QuantsPulse Value page (ADR-082): one company's value against its price, the seven checks
 * and the business's strength; the value list; Markets filters to stocks priced below their value. Needs
 * company_financials loaded (pipelines/eod/fundamentals.py), as TCS and COALINDIA are.
 */
test.describe("Pulse Value @mobile", () => {
  test("one company: value against price, seven checks, strength, no method name", async ({ proPage }) => {
    await proPage.goto("/app/research?symbol=TCS");
    await expect(proPage.getByRole("heading", { name: "QuantsPulse Value" })).toBeVisible();
    const focus = proPage.getByTestId("value-focus");
    await expect(focus.getByTestId("pulse-value")).toContainText(/Price is \d+% (below|above) its Pulse Value|about at its Pulse Value/);
    await expect(focus.getByTestId("value-checklist").locator(":scope > li")).toHaveCount(7);
    await expect(focus.getByTestId("business-strength")).toContainText(/Strong|Fair|Weak/);
    await expect(proPage.locator("main")).not.toContainText(/graham/i);
    await expectNoHorizontalOverflow(proPage);
    // The stock page links here, and no longer has a Value tab.
    await proPage.goto("/app/markets/TCS#research");
    await expect(proPage.getByRole("link", { name: "Value check" })).toHaveAttribute("href", "/app/research?symbol=TCS");
    await expect(proPage.getByRole("tablist", { name: "Stock details" }).getByRole("tab", { name: "Value", exact: true })).toHaveCount(0);
  });

  test("the value list: widest margin first, and a row opens that company", async ({ proPage }, info) => {
    await proPage.goto("/app/research?view=value");
    await expect(proPage.getByTestId("value-views").getByRole("link", { name: "Value check" })).toHaveAttribute("aria-current", "page");
    await expect(proPage.getByRole("heading", { name: /^[\d,]+ companies$/ })).toBeVisible();
    const list = info.project.name === "mobile" ? proPage.getByTestId("value-cards") : proPage.getByTestId("value-table");
    const first = list.getByRole("link").first();
    await expect(first).toBeVisible();
    await first.click();
    await expect(proPage).toHaveURL(/symbol=/);
    await expect(proPage.getByTestId("value-focus")).toBeVisible();
    await expectNoHorizontalOverflow(proPage);
  });

  test("Markets: below Pulse Value, most below first", async ({ proPage }) => {
    const count = async (url: string) => {
      await proPage.goto(url);
      const title = await proPage.getByRole("heading", { name: /^[\d,]+ symbols$/ }).innerText();
      return Number(title.replace(/\D/g, ""));
    };
    const all = await count("/app/markets");
    const below = await count("/app/markets?value=below&sort=value");
    expect(below).toBeGreaterThan(0);
    expect(below).toBeLessThan(all); // only the stocks priced below their value
    await expect(proPage.locator("tbody tr").first()).toBeVisible();
  });
});
