import { expect, test } from "@playwright/test";

/** How a signal rule decides is private: the public pages never describe it, and the old research notes are gone. */
const BANNED = [/super[ -]?trend/i, /moving average/i, /200[- ]day/i, /\bCCI\b/, /oversold/i, /crosses above/i, /swing low/i];

test("public pages describe no rule", async ({ request }) => {
  for (const path of ["/", "/method", "/llms.txt", "/sitemap.xml"]) {
    const res = await request.get(path);
    expect(res.ok(), path).toBeTruthy();
    // Scripts are left out: Next.js embeds internal rule keys in the page data.
    const text = (await res.text()).replace(/<script\b(?![^>]*ld\+json)[^>]*>[\s\S]*?<\/script>/gi, "");
    for (const phrase of BANNED) expect(text.match(phrase)?.[0], `${path} ${phrase}`).toBeUndefined();
  }
});

test("the research notes forward to Method", async ({ page }) => {
  await page.goto("/blog");
  await expect(page).toHaveURL(/\/method$/);
});
