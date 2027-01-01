import test from "node:test";
import assert from "node:assert/strict";
import { database, signed, validFamily, excel } from "./database.mjs";
import { createHmac } from "node:crypto";

const family = {
  student: "Alumno Prueba",
  guardian: "Adulto Prueba",
  firstName: "Adulto",
  lastName: "Prueba",
  email: "prueba@example.com",
  mode: "Virtual",
};
test("familia y excel", async () => {
  assert.ok(validFamily(family));
  assert.ok(!validFamily({ ...family, device: "invalid\nheader" }));
  assert.ok(!validFamily({ ...family, lastName: "" }));
  assert.ok(!validFamily({ ...family, email: "bad" }));
  const bytes = await excel([
    { ...family, created: new Date(), price: "85.50" },
  ]);
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
});
test("firma, alteracion y caducidad", () => {
  const ts = Math.floor(Date.now() / 1000);
  const v = createHmac("sha256", "demo")
    .update("id:ordtst1;request-id:abc;ts:" + ts + ";")
    .digest("hex");
  const r = {
    url: "/?data.id=ORDTST1",
    headers: { "x-request-id": "abc", "x-signature": "ts=" + ts + ",v1=" + v },
  };
  assert.ok(!signed(r, undefined));
  assert.ok(!signed({ ...r, url: "/?data.id=123" }, "demo"));
  assert.ok(signed(r, "demo"));
  assert.ok(!signed(r, "bad"));
  assert.ok(!signed(r, "demo", Date.now() + 350000));
});
test(
  "Postgres: cobro y conciliación",
  { skip: process.env.PGOPTIONS !== "-c search_path=checkout_test" },
  async () => {
    let count = 0,
      ref,
      price = 1;
    const db = await database(async (path, payload) => {
      if (payload) {
        assert.equal(payload.payer.surname, "Prueba");
        assert.equal(payload.payer.name, "Adulto");
        assert.equal(payload.items[0].category_id, "learnings");
        assert.equal(payload.items[0].quantity, 1);
        assert.equal(payload.items[0].unit_price, 85.5);
        assert.equal(payload.statement_descriptor, "GRUPO DA VINCI");
        count++;
        ref = payload.external_reference;
        return {
          id: "pref1",
          init_point: "https://www.mercadopago.com.pe/checkout/",
        };
      }
      if (path.includes("search")) return { results: [{ id: 123 }] };
      return {
        id: 123,
        external_reference: ref,
        live_mode: true,
        collector_id: 3909211542,
        currency_id: "PEN",
        transaction_amount: price,
        status: "approved",
        status_detail: "accredited",
      };
    });
    try {
      const item = { name: "Curso", id: "abc", price: "85.50" };
      await Promise.all(
        Array.from({ length: 20 }, () => db.pay(item, family, "attempt")),
      );
      assert.equal(count, 1);
      assert.equal(await db.status(ref, "wrong"), null);
      assert.equal((await db.status(ref, "attempt")).state, "pending");
      price = 85.5;
      await Promise.all([db.syncPending(), db.syncPending()]);
      assert.equal((await db.find(ref)).state, "approved");
      assert.equal((await db.status(ref, "attempt")).state, "approved");
      assert.equal((await db.history()).filter((r) => r.ref === ref).length, 1);
    } finally {
      await db.close();
    }
  },
);

import { catalog } from "./catalog.mjs";
test("solo productos publicados, claves estables y sin duplicados", () => {
  const draft = { Producto: "Prueba 2.01", Precio: "4", Estado: "Activo" };
  const item = { ...draft, Producto: "Cuota", Id: crypto.randomUUID() };
  const other = { ...item, Id: crypto.randomUUID(), Producto: "Libros" };
  assert.deepEqual(catalog([{}, draft, { ...item, Estado: "Inactivo" }]), []);
  assert.deepEqual(catalog([{}, item, item]), []);
  assert.equal(catalog([{}, other, item])[1].Id, catalog([{}, item])[0].Id);
});
test(
  "Postgres: reintento tras corte, eventos fuera de orden y devolución",
  { skip: process.env.PGOPTIONS !== "-c search_path=checkout_test" },
  async () => {
    const product = { id: "libros", name: "Libros", price: "15.00" };
    const refs = [],
      events = new Map();
    const db = await database(async (path, payload) => {
      if (payload) {
        refs.push(payload.external_reference);
        if (refs.length === 1) throw Error("offline");
        return {
          id: "pref2",
          init_point: "https://www.mercadopago.com.pe/checkout/abc",
        };
      }
      return events.get(Number(path.split("/").pop()));
    });
    try {
      await assert.rejects(db.pay(product, family, "retry"), /offline/);
      const results = await Promise.all(
        Array.from({ length: 20 }, () => db.pay(product, family, "retry")),
      );
      assert.equal(refs.length, 2);
      assert.equal(refs[0], refs[1]);
      assert.ok(results.some((r) => r.checkout));
      assert.equal((await db.pay(product, family, "retry")).ref, refs[0]);
      assert.ok(
        !(await db.pay({ ...product, id: "other" }, family, "retry")).checkout,
      );
      function event(id, status, hour, updated = hour) {
        events.set(id, {
          id,
          external_reference: refs[0],
          live_mode: true,
          collector_id: 3909211542,
          currency_id: "PEN",
          transaction_amount: 15,
          status,
          status_detail: status === "approved" ? "accredited" : status,
          date_created: new Date(hour * 3600000).toISOString(),
          date_last_updated: new Date(updated * 3600000).toISOString(),
        });
      }
      event(200, "rejected", 1);
      event(201, "pending", 2);
      await db.reconcile(201);
      await db.reconcile(200);
      assert.equal((await db.find(refs[0])).state, "pending");
      event(201, "approved", 2, 3);
      await Promise.all([db.reconcile(200), db.reconcile(201)]);
      assert.equal((await db.find(refs[0])).state, "approved");
      event(201, "refunded", 2, 4);
      await db.reconcile(201);
      event(201, "approved", 2, 3);
      await db.reconcile(201);
      assert.equal((await db.find(refs[0])).state, "reversed");
    } finally {
      await db.close();
    }
  },
);

import { receiveTestOrder } from "./database.mjs";
test("Orders: validar firma, tipo, entorno y vendedor sin confiar en el estado recibido", async () => {
  const id = "ORDTST0123456789",
    ts = Date.now();
  const v = createHmac("sha256", "fixture")
    .update("id:" + id.toLowerCase() + ";request-id:request;ts:" + ts + ";")
    .digest("hex");
  const req = {
    url: "/?data.id=" + id,
    headers: {
      "x-request-id": "request",
      "x-signature": "ts=" + ts + ",v1=" + v,
    },
  };
  const body = {
    type: "order",
    live_mode: false,
    data: { id, status: "processed" },
  };
  const calls = [];
  const run = (event, key = "fixture", user_id = 3978962756) =>
    receiveTestOrder(
      req,
      event,
      key,
      async () => ({
        id,
        user_id,
        country_code: "PER",
        currency: "PEN",
        status: "failed",
      }),
      (...args) => calls.push(args),
    );
  assert.equal(await run(body, "wrong"), 401);
  assert.equal(await run({ ...body, live_mode: true }), 400);
  assert.equal(await run({ ...body, data: { id: "other" } }), 400);
  assert.equal(await run(body, "fixture", 1), 403);
  assert.equal(await run(body), 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "failed");
});
