// Sandbox only. Run locally, never bundled into the production image.
import { chromium } from "playwright";
import { MercadoPagoConfig, Order } from "mercadopago";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
const {
  MP_ACCESS_TOKEN: accessToken,
  MP_TEST_PUBLIC_KEY: key,
  MP_TEST_CARD: card,
  MP_TEST_CVV: code,
  MP_TEST_EXP: expiry,
} = process.env;
const user = await (
  await fetch("https://api.mercadopago.com/users/me", {
    headers: { Authorization: "Bearer " + accessToken },
  })
).json();
if (
  user.id !== 3978962756 ||
  user.site_id !== "MPE" ||
  !user.tags.includes("test_user") ||
  !key ||
  !card ||
  !code ||
  !expiry
)
  throw Error("Test credentials required");
// Local sandbox customer registry. Keep the original signup timestamp on repeat purchases.
const registry = new DatabaseSync(
  new URL("../.env.quality.sqlite", import.meta.url),
);
registry.exec(
  "CREATE TABLE IF NOT EXISTS sandbox_buyers(email TEXT PRIMARY KEY,registered_at TEXT NOT NULL)",
);
const email = "test_payer@example.com";
registry
  .prepare("INSERT OR IGNORE INTO sandbox_buyers VALUES(?,?)")
  .run(email, new Date().toISOString());
const buyer = registry
  .prepare("SELECT * FROM sandbox_buyers WHERE email=?")
  .get(email);
registry.close();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.route("http://localhost:4578/", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<div id="n"></div><div id="exp"></div><div id="cv"></div><input type="hidden" id="deviceId"><script src="https://sdk.mercadopago.com/js/v2"></script><script src="https://www.mercadopago.com/v2/security.js" view="checkout" output="deviceId"></script>',
    }),
  );
  await page.goto("http://localhost:4578/");
  await page.evaluate((key) => {
    window.mp = new MercadoPago(key, { locale: "es-PE" });
    for (const [field, id] of [
      ["cardNumber", "n"],
      ["expirationDate", "exp"],
      ["securityCode", "cv"],
    ])
      mp.fields.create(field).mount(id);
  }, key);
  for (const [id, value] of [
    ["n", card],
    ["exp", expiry],
    ["cv", code],
  ]) {
    const input = page
      .frameLocator("#" + id + " iframe")
      .locator("input:visible")
      .first();
    await input.click({ timeout: 5000 });
    await input.pressSequentially(value, { delay: 90, timeout: 9000 });
  }
  await page.waitForTimeout(1200);
  const { token, device } = await page.evaluate(
    async (holder) => {
      const res = await mp.fields
        .createCardToken({
          cardholderName: holder,
          identificationType: "DNI",
          identificationNumber: "12345678",
        })
        .catch((e) => {
          throw Error(
            JSON.stringify(e)
              .replace(/\d{3,}/g, "*")
              .slice(0, 450),
          );
        });
      return {
        token: res.id,
        device:
          document.querySelector("#deviceId").value ||
          window.MP_DEVICE_SESSION_ID,
      };
    },
    process.env.MP_TEST_RESULT === "OTHE" ? "OTHE" : "APRO",
  );
  console.log("SDK v2 token:", !!token, "device:", !!device);
  if (!token || !device) throw Error("Missing SDK data");
  const order = new Order(new MercadoPagoConfig({ accessToken }));
  const ref = "DV-" + randomUUID();
  const body = {
    type: "online",
    processing_mode: "automatic",
    external_reference: ref,
    total_amount: "120.00",
    config: { location: { state_id: "PE-LIM" } },
    items: [
      {
        external_code: "DV-VERANO-2027",
        title: "Ciclo de verano 2027",
        category_id: "learnings",
        quantity: 1,
        unit_price: "120.00",
      },
    ],
    // Sandbox diagnostic only: /v1/orders currently rejects this evaluator field in Peru.
    ...(process.env.MP_TEST_REGISTRATION === "1"
      ? {
          additional_info: {
            payer: { registration_date: buyer.registered_at },
          },
        }
      : {}),
    payer: {
      email: buyer.email,
      first_name: "Maria",
      last_name: "Prueba",
      identification: { type: "DNI", number: "12345678" },
      phone: { area_code: "51", number: "900000000" },
    },
    transactions: {
      payments: [
        {
          amount: "120.00",
          payment_method: {
            id: "master",
            type: "credit_card",
            token,
            installments: 1,
            statement_descriptor: "GRUPO DA VINCI",
          },
        },
      ],
    },
  };
  try {
    const out = await order.create({
      body,
      requestOptions: { idempotencyKey: ref, meliSessionId: device },
    });
    console.log(out.id, out.status, out.status_detail);
    const verified = await order.get({ id: out.id });
    console.log(
      "GET",
      verified.status,
      verified.status_detail,
      Object.keys(verified.payer ?? {}),
      Object.keys(verified.items?.[0] ?? {}),
      verified.transactions.payments[0].payment_method.statement_descriptor,
    );
  } catch (e) {
    let body = {};
    try {
      body = JSON.parse(e.message);
    } catch {}
    if (
      process.env.MP_TEST_RESULT === "OTHE" &&
      e.status === 402 &&
      body.data?.id?.startsWith("ORDTST")
    ) {
      const check = await order.get({ id: body.data.id });
      console.log(check.id, check.status, check.status_detail);
      if (check.status !== "failed") throw Error("Unexpected sandbox result");
    } else {
      console.error(
        "Sandbox error",
        e.status,
        body.errors?.map((x) => [
          x.code,
          x.details?.map((d) =>
            String(d)
              .replace(/[a-zA-Z0-9-]{25,}/g, "***")
              .slice(0, 260),
          ),
        ]),
      );
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
