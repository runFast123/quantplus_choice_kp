import { removeSplit, seedSplitAdjustment } from "./helpers/admin";
import { HIDDEN_RULES, LIVE_RULES } from "./helpers/rules";
import { expect, HOOK_REASON, state, test } from "./helpers/fixtures";

/** Portfolio plan, step 1 (migrations 50–51): split adjustments can be undone, and you choose which rules message you. */
test.skip(() => !state().hook, HOOK_REASON);
test.describe.configure({ mode: "serial" });

// A made-up stock: the split it gets is a real row while the test runs, so no real person may hold it.
const FAKE = "E2ESPLIT";
test.afterAll(async () => removeSplit(FAKE));

test("portfolio: a split adjustment is shown in plain numbers and can be undone once", async ({ proPage }) => {
  await seedSplitAdjustment(state().users.pro.id, FAKE);
  await proPage.goto("/app/portfolio");
  const panel = proPage.locator("#adjustments");
  await expect(panel).toContainText("Split and bonus changes");
  await expect(panel).toContainText("each share became 2");
  await expect(panel).toContainText("10 at ₹3,000.00 → 20 at ₹1,500.00");
  await panel.getByRole("button", { name: `Undo the change to ${FAKE}` }).click();
  await expect(proPage.locator("#adjustments")).toHaveCount(0);
  const row = proPage.getByTestId("positions").locator("tr", { hasText: FAKE });
  await expect(row).toContainText("3,000.00");
  await row.getByRole("button", { name: `Remove ${FAKE}` }).click();
  await row.getByRole("button", { name: new RegExp(`Remove all its trades: Remove ${FAKE}`) }).click();
  // Other spec files share this user and may hold stocks of their own: only this stock's row must go.
  await expect(proPage.locator("tr", { hasText: FAKE })).toHaveCount(0);
});

test("settings: trend rules message you by default, and your choice is kept", async ({ proPage }) => {
  await proPage.goto("/app/settings?tab=notifications");
  const form = proPage.getByTestId("exit-rules");
  // Only the live rules are offered (ADR-086): the trend rules among them are on by default, the others are not.
  for (const name of ["Structural Momentum", "Trend Strength"]) await expect(form.getByRole("checkbox", { name })).toBeChecked();
  for (const name of ["Momentum Revival", "Trend Acceleration"]) await expect(form.getByRole("checkbox", { name })).not.toBeChecked();
  await expect(form.getByRole("checkbox")).toHaveCount(LIVE_RULES.length + 1); // the four rules and the Stay-in Plan
  for (const name of HIDDEN_RULES) await expect(form.getByRole("checkbox", { name })).toHaveCount(0);

  await form.getByRole("checkbox", { name: "Trend Acceleration" }).check();
  await form.getByRole("checkbox", { name: "Structural Momentum" }).uncheck();
  await form.getByRole("button", { name: "Save choices" }).click();
  await expect(form.getByRole("status")).toContainText("Only the ticked rules will message you");

  await proPage.reload();
  const again = proPage.getByTestId("exit-rules");
  await expect(again.getByRole("checkbox", { name: "Trend Acceleration" })).toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Structural Momentum" })).not.toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Trend Strength" })).toBeChecked();
});
