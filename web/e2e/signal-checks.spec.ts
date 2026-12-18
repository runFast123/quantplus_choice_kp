import { expect, test } from "./helpers/fixtures";

/**
 * Signal checks (ADR-038, ADR-086): a check belongs to a rule (Recoil's and Apex's), so it shows only while its rule is
 * live. Both are hidden now: no Signal checks panel, no check tag and no mention of either rule. If the platform admin
 * makes Recoil or Apex live, this spec should go back to asserting the panel (see git history before ADR-086).
 */
test.describe("signal checks @mobile", () => {
  test("no check shows while its rule is hidden", async ({ proPage }) => {
    await proPage.goto("/app/signals?scope=all#record");
    await expect(proPage.getByRole("heading", { name: "Track record" })).toBeVisible();
    await expect(proPage.getByRole("heading", { name: "Signal checks" })).toHaveCount(0);
    await expect(proPage.getByRole("region", { name: "Recoil check" })).toHaveCount(0);
    await expect(proPage.getByRole("region", { name: "Apex check" })).toHaveCount(0);
    await expect(proPage.locator("main")).not.toContainText(/Recoil|Apex/);
  });

  test("a tag that shows still says what it means and that it is not advice", async ({ proPage }) => {
    await proPage.goto("/app/signals?scope=all#all");
    const tags = proPage.locator("[data-check]:visible");
    const n = await tags.count(); // none while both checks' rules are hidden
    for (let i = 0; i < Math.min(n, 12); i++) {
      await expect(tags.nth(i)).toHaveAttribute("title", /not advice/);
      await expect(tags.nth(i)).toHaveText(/Stronger dip|Weak lately/);
    }
  });
});
