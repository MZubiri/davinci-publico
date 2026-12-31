import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
export const amount = "120.00";
export const seller = 3978962756;
export const modes = ["Presencial", "Virtual"];
export function validateOrder(order, ref, id, expected=amount) {
  const payments = order.transactions?.payments;
  const p = payments?.[0];
  if (
    !/^ORDTST[A-Z0-9]+$/.test(id) ||
    order.id !== id ||
    order.external_reference !== ref ||
    Number(order.user_id) !== seller ||
    order.currency !== "PEN" ||
    order.country_code !== "PER" ||
    Number(order.total_amount) !== Number(expected) ||
    payments?.length !== 1 ||
    Number(p.amount) !== Number(expected) ||
    !p.id
  )
    throw Error("Invalid order");
  if (
    order.status === "processed" &&
    order.status_detail === "accredited" &&
    p.status === "processed" &&
    p.status_detail === "accredited" &&
    Number(order.total_paid_amount) === Number(expected) &&
    Number(p.paid_amount) === Number(expected)
  )
    return "approved";
  if (
    [
      "failed",
      "canceled",
      "cancelled",
      "expired",
      "refunded",
      "charged_back",
    ].includes(order.status) ||
    ["failed", "rejected", "cancelled"].includes(p.status)
  )
    return "rejected";
  return "pending";
}
export function ledger(path, mp) {
  const db = new DatabaseSync(path);
  db.exec(
    `CREATE TABLE IF NOT EXISTS orders(ref TEXT PRIMARY KEY,program TEXT,mode TEXT,state TEXT,id TEXT UNIQUE,payment TEXT,created INTEGER,updated INTEGER);`,
  );
  const columns=db.prepare("PRAGMA table_info(orders)").all().map(c=>c.name);
  if(!columns.includes("price")) db.exec("ALTER TABLE orders ADD COLUMN price TEXT NOT NULL DEFAULT '120.00'");
  if(!columns.includes("product")) db.exec("ALTER TABLE orders ADD COLUMN product TEXT");
  const find = (ref) => db.prepare("SELECT * FROM orders WHERE ref=?").get(ref);
  function open(program, mode, price=amount, product=null) {
    const ref = "DV-" + randomUUID();
    db.prepare("INSERT INTO orders VALUES(?,?,?,'ready',NULL,NULL,?,?,?,?)").run(
      ref,
      program,
      mode,
      Date.now(),
      Date.now(),price,product,
    );
    return find(ref);
  }
  async function verify(ref, id) {
    const data = await mp("/v1/orders/" + id);
    const state = validateOrder(data, ref, id,find(ref).price);
    db.prepare(
      "UPDATE orders SET state=?,payment=?,updated=? WHERE ref=? AND id=? AND state IN ('pending','checking')",
    ).run(state, data.transactions.payments[0].id, Date.now(), ref, id);
    return find(ref);
  }
  async function pay(ref, token) {
    const claimed = db
      .prepare(
        "UPDATE orders SET state='checking',updated=? WHERE ref=? AND state='ready' AND created>?",
      )
      .run(Date.now(), ref, Date.now() - 1800000);
    if (!claimed.changes) return find(ref);
    const amount=find(ref).price;
    const payload = {
      type: "online",
      processing_mode: "automatic",
      external_reference: ref,
      total_amount: amount,
      payer: { email: "test_payer@example.com" },
      config: { location: { state_id: "PE-LIM" } },
      transactions: {
        payments: [
          {
            amount,
            payment_method: {
              id: "master",
              type: "credit_card",
              installments: 1,
              token,
            },
          },
        ],
      },
    };
    const order = await mp("/v1/orders", payload);
    if (!/^ORDTST[A-Z0-9]+$/.test(order.id)) throw Error("Missing test order");
    db.prepare(
      "UPDATE orders SET id=?,state='pending',updated=? WHERE ref=? AND state='checking'",
    ).run(order.id, Date.now(), ref);
    return verify(ref, order.id);
  }
  async function reconcile(id) {
    if (!/^ORDTST[A-Z0-9]{10,60}$/.test(id)) return;
    const row = db
      .prepare("SELECT * FROM orders WHERE id=? AND state='pending'")
      .get(id);
    if (row) return verify(row.ref, id);
    // A lost POST response can be recovered by a notification with the order ID.
    if (
      !db
        .prepare("SELECT 1 FROM orders WHERE state='checking' AND id IS NULL")
        .get()
    )
      return;
    const order = await mp("/v1/orders/" + id);
    const ref = order.external_reference;
    if(!find(ref))return;
    validateOrder(order, ref, id,find(ref).price);
    if (
      db
        .prepare(
          "UPDATE orders SET id=?,state='pending' WHERE ref=? AND state='checking' AND id IS NULL",
        )
        .run(id, ref).changes
    )
      return verify(ref, id);
  }
  return {
    open,
    find,
    pay,
    reconcile,
    history: () =>
      db
        .prepare(
          "SELECT * FROM orders WHERE state!='ready' ORDER BY created DESC LIMIT 20",
        )
        .all(),
    close: () => db.close(),
  };
}

import {createHash} from "node:crypto";
export function activeProducts(content){
 return (content??[]).slice(1).filter(p=>p.Estado==="Activo" && typeof p.Producto==="string" && p.Producto.trim() && /^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(p.Precio) && Number(p.Precio)>0).map(p=>({
 id:createHash("sha256").update(JSON.stringify([p.Id,p.Producto,p.Descripción,p.Precio])).digest("hex"),
 name:p.Producto,price:Number(p.Precio).toFixed(2)
 }));
}
