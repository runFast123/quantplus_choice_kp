import { expect, type Page } from "@playwright/test";

/** The Signals Chart's "Signals" menu (ADR-072): open it and choose whose signals to show; choosing closes it. */
export async function chooseRule(page: Page, name: RegExp) {
  await page.getByTestId("chart-signals-menu").click();
  const group = page.getByRole("radiogroup", { name: "Signals to show" });
  await expect(group).toBeVisible();
  await group.getByRole("radio", { name }).click();
  await expect(group).toHaveCount(0);
}

/** The menu button names the rule now shown. */
export async function expectRule(page: Page, label: string) {
  await expect(page.getByTestId("chart-signals-menu")).toContainText(`Signals: ${label}`);
}
