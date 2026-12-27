import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [1366, 1024, 820, 390, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      deviceScaleFactor: 0.55,
    });
    await page.goto("http://localhost:4328");
    await page.evaluate(() => document.fonts.ready);
    if ([1366, 390].includes(width))
      await page.screenshot({ path: process.env.TEMP + "/" + width + ".png" });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    if (width < 1001) await page.click("#toggle");
    await page.click('nav a[href="#programas"]');
    await page.click('.filters button:text("Secundaria")');
    assert.equal(await page.locator("article:visible").count(), 2);
    assert.match(
      await page.locator("article:visible a").first().getAttribute("href"),
      /wa.me\/51998156423/,
    );
    await page.click('.filters button:text("Todos")');
    assert.equal(await page.locator("article:visible").count(), 4);
    await page.click("header .btn");
    assert.ok(await page.locator("#aula[open]").count());
    console.log(width, "OK");
    await page.close();
  }
} finally {
  await browser.close();
}
