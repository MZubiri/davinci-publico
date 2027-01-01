import { MercadoPagoConfig, Preference } from "mercadopago";
import { receiveTestOrder } from "./database.mjs";
import { catalog as published } from "./catalog.mjs";
import { activeProducts } from "./orders.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { database, excel, validFamily, signed } from "./database.mjs";
import { modes } from "./orders.mjs";
const {
  PUBLIC_SUPABASE_URL: url,
  PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
  MP_ACCESS_TOKEN: secret,
  MP_PUBLIC_KEY: publicKey,
} = process.env;
const base = "/pagar/",
  origin = "https://grupodavinci.lat";
if (!url || !key || !secret || !publicKey) throw Error("Missing config");
async function request(path, options = {}) {
  const result = await fetch(path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  const body = await result.json();

  if (!result.ok) throw Error("HTTP " + result.status);
  return body;
}
async function mp(path, payload, device) {
  if (!payload)
    return request("https://api.mercadopago.com" + path, {
      headers: { Authorization: "Bearer " + secret },
    });
  if (path !== "/checkout/preferences") throw Error("Unexpected operation");
  // The SDK mutates options. Never share an instance across buyers.
  const client = new Preference(new MercadoPagoConfig({ accessToken: secret }));
  try {
    const preference = await client.create({
      body: payload,
      requestOptions: {
        timeout: 18000,
        maxRetries: 0,
        idempotencyKey: payload.external_reference,
        ...(device ? { meliSessionId: device } : {}),
      },
    });
    console.info("Checkout preference created", {
      deviceAttached: Boolean(device),
    });
    return preference;
  } catch (error) {
    console.warn(
      "Checkout preference unavailable",
      Number(error.status) || "network",
    );
    throw error;
  }
}
const user = await mp("/users/me");
if (
  user.site_id !== "MPE" ||
  user.tags.includes("test_user") ||
  user.id !== 3909211542
)
  throw Error("Invalid merchant");
const store = await database(mp);
// Recover payments even if the browser never returns or the notification was lost.
let syncing = false;
async function recover() {
  if (syncing) return;
  syncing = true;
  try {
    const results = await store.syncPending();
    if (results.some((r) => r.status === "rejected"))
      console.warn("Payment reconciliation deferred");
  } catch {
    console.warn("Reconciliation unavailable");
  } finally {
    syncing = false;
  }
}
setInterval(recover, 60000).unref();
void recover();
const files = new Map(
  ["index.html", "app.js", "supabase.js"].map((name) => [
    name,
    readFileSync(new URL(name, import.meta.url)),
  ]),
);
async function catalog() {
  const rows = await request(
    url + "/rest/v1/web_sections?select=content&section=eq.Pagos",
    { headers: { apikey: key } },
  );
  if (rows.length !== 1) throw Error();
  const content = rows[0].content || [];
  return published(content).map((p) => ({
    ...activeProducts([{}, p])[0],
    slug: p.Id,
  }));
}
const limits = new Map();
let notices = 0;
setInterval(() => {
  notices = 0;
  limits.clear();
}, 60000).unref();
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const send = (code, obj = {}) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  try {
    const path = req.url.split("?")[0];
    if (!path.startsWith(base)) return send(404);
    const name = path.slice(base.length) || "index.html";
    if (files.has(name) && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": name.endsWith(".js")
          ? "application/javascript"
          : "text/html; charset=utf-8",
      });
      return res.end(files.get(name));
    }
    if (req.method !== "POST") return send(405);
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > (name === "excel" ? 1048576 : 8192)) return send(413);
    }
    let body;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return send(400);
    }
    if (!body || typeof body !== "object") return send(400);
    if (name === "notify-orders") {
      const testToken = process.env.MP_ORDERS_TEST_TOKEN;
      if (!testToken) return send(503);
      const status = await receiveTestOrder(
        req,
        body,
        process.env.MP_ORDERS_WEBHOOK_SECRET || process.env.MP_WEBHOOK_SECRET,
        (id) =>
          request("https://api.mercadopago.com/v1/orders/" + id, {
            headers: { Authorization: "Bearer " + testToken },
          }),
        store.saveTestOrder,
      );
      console.info("Orders sandbox webhook", status);
      return send(status);
    }
    if (name === "notify") {
      if (!signed(req, process.env.MP_WEBHOOK_SECRET)) return send(401);
      if (++notices > 120) return send(429);
      const paymentId = new URL(req.url, origin).searchParams.get("data.id");
      if (
        !paymentId ||
        !/^\d{1,24}$/.test(paymentId) ||
        paymentId !== String(body.data?.id)
      )
        return send(400);
      if (body.type === "payment") await store.reconcile(paymentId);
      return send(200);
    }
    if (req.headers.origin !== origin) return send(403);
    if (name === "config")
      return send(200, { products: await catalog(), modes });
    if (name === "start" || name === "status") {
      if (
        typeof body.access !== "string" ||
        !/^[a-f0-9-]{36}$/.test(body.access)
      )
        return send(400);
      const ip = req.headers["x-real-ip"] || req.socket.remoteAddress;
      const count = (limits.get(ip) || 0) + 1;
      limits.set(ip, count);
      if (count > 45) return send(429);
      if (name === "status") {
        if (!/^DV-[a-f0-9-]{36}$/.test(body.ref)) return send(400);
        const row = await store.status(body.ref, body.access);
        return row ? send(200, row) : send(404);
      }
      if (
        typeof body.firstName !== "string" ||
        typeof body.lastName !== "string"
      )
        return send(400);
      body.guardian = body.firstName.trim() + " " + body.lastName.trim();
      if (!validFamily(body) || !modes.includes(body.mode)) return send(400);
      const item = (await catalog()).find((p) => p.id === body.product);
      if (!item) return send(409);
      const out = await store.pay(item, body, body.access);
      if (out.processing) return send(425);
      return out.checkout ? send(200, out) : send(409);
    }
    if (!req.headers.authorization?.startsWith("Bearer ")) return send(403);
    const staff = await request(url + "/rest/v1/web_staff?select=role", {
      headers: { apikey: key, Authorization: req.headers.authorization },
    }).catch(() => []);
    if (staff.length !== 1 || staff[0].role !== "admin") return send(403);
    if (name === "excel") {
      if (!Array.isArray(body.refs)) return send(400);
      const refs = new Set(body.refs);
      const file = await excel(
        (await store.history()).filter((r) => refs.has(r.ref)),
      );
      res.writeHead(200, {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      return res.end(file);
    }
    if (name === "history")
      return send(200, { history: await store.history() });
    return send(404);
  } catch {
    send(502);
  }
}).listen(3000);
