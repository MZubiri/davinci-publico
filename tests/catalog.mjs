// Run after building with the same public Supabase URL: node --env-file=.env tests/catalog.mjs
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const browser = await chromium.launch(
  process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 760 } });
  page.setDefaultTimeout(6000);
  const issues = [];
  page.on("pageerror", (e) => issues.push(e.message));
  const cms = new URL(process.env.PUBLIC_SUPABASE_URL);
  const rows =
    "Portada Beneficios Programas Modalidades Nosotros Comunidad Recursos Preguntas Pagos Contacto"
      .split(" ")
      .map((section) => ({ section, content: null, revision: 0 }));
  const payments = rows.find((r) => r.section === "Pagos");
  payments.content = [
    { Yape: "123", BCP: "456", QR: "" },
    { Producto: "Legado", Precio: "10", Descripción: "", Estado: "Activo" },
  ];
  await page.addInitScript(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "mock",
          refresh_token: "mock",
          expires_at: Date.now() / 1000 + 3600,
          user: { id: "mock" },
        }),
      ),
    "sb-" + cms.hostname.split(".")[0] + "-auth-token",
  );
  const assets = new Map();
  const base = "http://localhost:4567";
  let published;
  // Intercept every request: never write to Supabase or create a payment.
  await page.route("**/*", async (route) => {
    const req = route.request(),
      { origin, pathname } = new URL(req.url());
    if (origin === cms.origin) {
      if (pathname.includes("storage/v1")) {
        const name = pathname.split("/").pop();
        if (req.method() === "POST") {
          const form = await new Response(req.postDataBuffer(), {
            headers: { "content-type": req.headers()["content-type"] },
          }).formData();
          const file = form.get("");
          assets.set(name, Buffer.from(await file.arrayBuffer()));
          return route.fulfill({ json: { Key: name } });
        }
        return route.fulfill({
          body: assets.get(name),
          contentType: "image/webp",
        });
      }
      if (req.method() === "PATCH") {
        published = req.postDataJSON().content;
        payments.content = published;
        return route.fulfill({ json: { revision: 1 } });
      }
      return route.fulfill({
        json: pathname.includes("web_staff") ? { role: "admin" } : rows,
      });
    }
    if (origin !== base) return route.abort();
    if (pathname === "/pagar/config")
      return route.fulfill({
        json: {
          products: [
            { slug: "other", id: "v1", name: "Otro", price: "5.00" },
            {
              slug: published.at(-1).Id,
              id: "v2",
              name: "Curso",
              price: "85.50",
            },
          ],
          modes: ["Virtual"],
        },
      });
    if (pathname === "/pagar/supabase.js")
      return route.fulfill({ body: "", contentType: "text/javascript" });
    if (pathname.startsWith("/pagar/"))
      return route.fulfill({
        path: "payments/" + (pathname.split("/").pop() || "index.html"),
      });
    return route.fulfill({
      path: "dist" + pathname + (pathname.endsWith("/") ? "index.html" : ""),
    });
  });
  await page.goto(base + "/admin/");
  await page.click('nav button:text("Pagos")');
  assert.equal(
    await page.locator(".product-form select").inputValue(),
    "Inactivo",
  );
  await page.click("#add");
  const item = page.locator(".admin-products details").last();
  await item.locator("input:not([type])").fill("Curso");
  await item.locator("input[type=number]").fill("85.50");
  await item.locator("select").selectOption("Activo");
  const image = process.env.CATALOG_PHOTO
    ? readFileSync(process.env.CATALOG_PHOTO)
    : readFileSync("src/verano.png");
  await item
    .locator("input[type=file]")
    .setInputFiles({
      name: "photo." + (process.env.CATALOG_PHOTO ? "jpg" : "png"),
      mimeType: process.env.CATALOG_PHOTO ? "image/jpeg" : "image/png",
      buffer: image,
    });
  await item.locator("img").waitFor();
  console.log(
    "Upload bytes",
    image.length,
    "=>",
    [...assets.values()].map((b) => b.length),
  );
  assert.equal(assets.size, 2);
  page.once("dialog", (d) => {
    assert.match(d.message(), /REALES/);
    return d.accept();
  });
  await page.click("#save");
  await page.getByText("Publicado.", { exact: false }).waitFor();
  assert.equal(published[1].Estado, "Inactivo");
  await page.goto(base + "/");
  await page.locator("#products a").waitFor();
  assert.equal(await page.locator("#products article").count(), 1);
  for (const width of [320, 375, 768, 1366]) {
    await page.setViewportSize({ width, height: 760 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    for (const button of await page.locator(".filters button").all()) {
      await button.click();
      assert.ok(await page.locator("#products a").isVisible());
    }
    if (width < 800) {
      await page.click("#toggle");
      await page.keyboard.press("Escape");
      assert.equal(
        await page.locator("#toggle").getAttribute("aria-expanded"),
        "false",
      );
      await page.click(".pay-shortcut");
    }
  }
  const href = await page.locator("#products a").getAttribute("href");
  await page.goto(base + href);
  await page.locator("#choice").waitFor();
  assert.equal(await page.inputValue("#program"), "v2");
  for (const width of [320, 375, 768, 1366]) {
    await page.setViewportSize({ width, height: 760 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await page.goto(base + "/pagar/?producto=999");
  await page.getByText("Este enlace", { exact: false }).waitFor();
  assert.ok(!(await page.isVisible("#choice")));
  assert.deepEqual(issues, []);
  console.log(
    "OK: catálogo, fotos, filtros, navegación y selección de producto",
  );
} finally {
  await browser.close();
}
