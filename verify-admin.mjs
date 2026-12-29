import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.SITE || "http://localhost:4331/admin/");
  await page.getByLabel("Campaña", { exact: true }).fill("Anual 2027");
  await page.click("#save");
  await page.click("#preview");
  const preview = page.frameLocator("iframe");
  await preview.locator("h1 em").getByText("Anual 2027").waitFor();
  await page.click("#close");
  await page.click('nav button:text("Programas")');
  await page.click("#add");
  await page
    .locator("fieldset")
    .last()
    .getByLabel("Nombre")
    .fill("Nuevo ciclo");
  await page
    .locator("fieldset")
    .last()
    .getByLabel("Descripción")
    .fill("Ejemplo");
  await page.click("#preview");
  await preview.getByRole("heading", { name: "Nuevo ciclo" }).waitFor();
  await page.click("#close");
  await page.click("#save");
  await page.setViewportSize({ width: 360, height: 780 });
  for (const b of await page.locator("nav button").all()) {
    await b.click();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      360,
    );
  }
  assert.deepEqual(errors, []);
  console.log("Panel y vista previa OK");
} finally {
  await browser.close();
}
