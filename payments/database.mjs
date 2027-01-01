import pg from "pg";
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";

import writeExcelFile from "write-excel-file/node";
export function signed(req, key, now = Date.now()) {
  if (!key) return false;
  const id = new URL(req.url, "https://localhost").searchParams
    .get("data.id")
    ?.toLowerCase();
  const parts = Object.fromEntries(
    (req.headers["x-signature"] || "")
      .split(",")
      .map((x) => x.trim().split("=")),
  );
  const rid = req.headers["x-request-id"],
    ts = parts.ts;
  if (
    !id ||
    !rid ||
    !/^\d{10}(\d{3})?$/.test(ts) ||
    Math.abs(now - Number(ts) * (ts.length === 10 ? 1000 : 1)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(parts.v1)
  )
    return false;
  const mac = createHmac("sha256", key)
    .update("id:" + id + ";request-id:" + rid + ";ts:" + ts + ";")
    .digest();
  return timingSafeEqual(mac, Buffer.from(parts.v1, "hex"));
}
export async function receiveTestOrder(req, body, key, readOrder, save) {
  if (!signed(req, key)) return 401;
  const id = new URL(req.url, "https://localhost").searchParams.get("data.id");
  if (
    body.type !== "order" ||
    body.live_mode === true ||
    !/^ORDTST[A-Z0-9]{10,60}$/.test(id) ||
    body.data?.id !== id
  )
    return 400;
  const order = await readOrder(id);
  if (
    order.id !== id ||
    Number(order.user_id) !== 3978962756 ||
    order.country_code !== "PER" ||
    order.currency !== "PEN"
  )
    return 403;
  await save(
    id,
    order.status,
    order.status_detail,
    order.last_updated_date || order.created_date,
  );
  return 200;
}
export function validFamily(b) {
  return (
    (!b.phone ||
      (typeof b.phone === "string" && /^9[0-9]{8}$/.test(b.phone))) &&
    (!b.device ||
      (typeof b.device === "string" &&
        /^[a-zA-Z0-9._:-]{1,512}$/.test(b.device))) &&
    [b.student, b.guardian, b.firstName, b.lastName].every(
      (x) =>
        typeof x === "string" && /^[\p{L}\p{M} .'-]{2,100}$/u.test(x.trim()),
    ) &&
    typeof b.email === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email) &&
    b.email.length <= 150
  );
}
export async function database(mp) {
  const pool = new pg.Pool({
    options: process.env.PGOPTIONS || "-c search_path=live",
    host: "billing",
    database: "davinci",
    user: "davinci",
    password: process.env.POSTGRES_PASSWORD,
    max: 5,
  });
  const query = async (sql, args) => (await pool.query(sql, args)).rows;
  await query(`CREATE TABLE IF NOT EXISTS products(id text primary key, name text not null,price numeric(7,2) not null check(price>0));
 CREATE TABLE IF NOT EXISTS students(id uuid primary key,student text not null,guardian text not null,email text not null);
 CREATE TABLE IF NOT EXISTS orders(ref text primary key,product text not null references products, family uuid not null references students,mode text not null,state text not null default 'ready',id text unique,created timestamptz default now());
 CREATE TABLE IF NOT EXISTS payments(payment text primary key,ref text unique not null references orders,state text not null,updated timestamptz default now()); ALTER TABLE payments ADD COLUMN IF NOT EXISTS detail text;`);
  await query(
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS access text; ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout text; ALTER TABLE orders ADD COLUMN IF NOT EXISTS checked timestamptz; CREATE UNIQUE INDEX IF NOT EXISTS once_per_attempt ON orders(access)",
  );
  // Each attempt is retained. payments remains the single, backwards-compatible summary.
  await query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS creating_since timestamptz;
 CREATE TABLE IF NOT EXISTS payment_attempts(
   payment text PRIMARY KEY,ref text NOT NULL REFERENCES orders,state text NOT NULL,detail text,
   started timestamptz NOT NULL,modified timestamptz NOT NULL,approved_at timestamptz
 );
 CREATE INDEX IF NOT EXISTS attempts_by_ref ON payment_attempts(ref);
 INSERT INTO payment_attempts(payment,ref,state,detail,started,modified)
 SELECT payment,ref,state,detail,'epoch','epoch' FROM payments ON CONFLICT DO NOTHING`);
  if (process.env.MP_ORDERS_TEST_TOKEN && !process.env.PGOPTIONS)
    await query(`CREATE SCHEMA IF NOT EXISTS mp_sandbox;
 CREATE TABLE IF NOT EXISTS mp_sandbox.notifications(
 id text PRIMARY KEY CHECK(id LIKE 'ORDTST%'),state text NOT NULL,detail text,modified timestamptz NOT NULL,received timestamptz NOT NULL DEFAULT now())`);
  async function saveTestOrder(id, state, detail, modified) {
    await query(
      `INSERT INTO mp_sandbox.notifications AS old(id,state,detail,modified) VALUES($1,$2,$3,$4)
 ON CONFLICT(id) DO UPDATE SET state=excluded.state,detail=excluded.detail,modified=excluded.modified,received=now()
 WHERE excluded.modified>=old.modified`,
      [id, state, detail, modified],
    );
  }
  const view = `select o.ref,o.id,o.mode,o.state,o.product,o.created,p.name as program,p.price,s.student,s.guardian,s.email,t.payment,t.detail,a.approved_at from orders o join products p on p.id=o.product join students s on s.id=o.family left join payments t on t.ref=o.ref left join payment_attempts a on a.payment=t.payment`;
  const find = async (ref) => (await query(view + " where o.ref=$1", [ref]))[0];
  async function open(item, b, access) {
    const ref = "DV-" + randomUUID();
    await query(
      `with prod as (insert into products values($1,$2,$3) on conflict do nothing),
 family as (insert into students values($4,$5,$6,$7) returning id)
 insert into orders(ref,product,family,mode,access) select $8,$1,id,$9,$10 from family`,
      [
        item.id,
        item.name,
        item.price,
        randomUUID(),
        b.student.trim(),
        b.guardian.trim(),
        b.email.trim(),
        ref,
        b.mode,
        access,
      ],
    );
    return find(ref);
  }
  async function reconcile(id) {
    if (!/^\d{1,24}$/.test(String(id))) return;
    const data = await mp("/v1/payments/" + id);
    const ref = data.external_reference;
    if (!/^DV-[a-f0-9-]{36}$/.test(ref)) return;
    const row = await find(ref);
    if (
      !row ||
      String(data.id) !== String(id) ||
      data.live_mode !== true ||
      Number(data.collector_id) !== 3909211542 ||
      data.currency_id !== "PEN" ||
      Number(data.transaction_amount) !== Number(row.price)
    )
      return;
    const state =
      data.status === "approved" && data.status_detail === "accredited"
        ? "approved"
        : ["refunded", "charged_back"].includes(data.status)
          ? "reversed"
          : ["cancelled", "rejected"].includes(data.status)
            ? "rejected"
            : "pending";
    // No network calls inside the transaction. Lock only this order while recomputing its summary.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT ref FROM orders WHERE ref=$1 FOR UPDATE", [
        ref,
      ]);
      await client.query(
        `INSERT INTO payment_attempts AS old(payment,ref,state,detail,started,modified,approved_at)
     VALUES($1,$2,$3,$4,coalesce($5::timestamptz,'epoch'),coalesce($6::timestamptz,$5::timestamptz,'epoch'),$7)
     ON CONFLICT(payment) DO UPDATE SET state=excluded.state,detail=excluded.detail,
       started=excluded.started,modified=excluded.modified,approved_at=coalesce(excluded.approved_at,old.approved_at)
     WHERE old.ref=excluded.ref AND old.modified<=excluded.modified
       AND old.state!='reversed' AND (old.state!='approved' OR excluded.state IN ('approved','reversed'))`,
        [
          String(id),
          ref,
          state,
          data.status_detail,
          data.date_created,
          data.date_last_updated,
          data.date_approved,
        ],
      );
      await client.query(
        `WITH winner AS (
     SELECT payment,ref,state,detail FROM payment_attempts WHERE ref=$1
     ORDER BY (state='approved') DESC,(state='reversed') DESC,started DESC,modified DESC,length(payment) DESC,payment DESC LIMIT 1
   ), summary AS (
     INSERT INTO payments(payment,ref,state,detail) SELECT payment,ref,state,detail FROM winner
     ON CONFLICT(ref) DO UPDATE SET payment=excluded.payment,state=excluded.state,detail=excluded.detail,updated=now()
     RETURNING ref,state
   ) UPDATE orders o SET state=s.state FROM summary s WHERE o.ref=s.ref`,
        [ref],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async function pay(item, b, access) {
    const lookup = async () =>
      (
        await query("SELECT ref,checkout FROM orders WHERE access=$1", [access])
      )[0];
    let attempt = await lookup();
    if (!attempt) {
      try {
        attempt = await open(item, b, access);
      } catch (e) {
        if (e.code !== "23505") throw e;
        attempt = await lookup();
        if (!attempt) throw e;
      }
    }
    const row = await find(attempt.ref);
    if (
      row.product !== item.id ||
      row.student !== b.student.trim() ||
      row.guardian !== b.guardian.trim() ||
      row.mode !== b.mode ||
      row.email !== b.email.trim() ||
      Number(row.price) !== Number(item.price)
    )
      return {};
    if (
      Date.now() - row.created.getTime() >= 1800000 ||
      !["ready", "pending"].includes(row.state)
    )
      return {};
    if (attempt.checkout) return { checkout: attempt.checkout, ref: row.ref };
    // A short lease covers the 18s provider timeout and recovers after process termination.
    const [claim] = await query(
      `UPDATE orders SET creating_since=clock_timestamp() WHERE ref=$1
   AND state='ready' AND checkout IS NULL
   AND (creating_since IS NULL OR creating_since<now()-interval '60 seconds')
   RETURNING creating_since::text AS owner`,
      [row.ref],
    );
    if (!claim) return { processing: true };
    try {
      const url = "https://grupodavinci.lat/pagar/?ref=" + row.ref;
      const pref = await mp(
        "/checkout/preferences",
        {
          external_reference: row.ref,
          items: [
            {
              id: item.id,
              title: item.name.slice(0, 120),
              quantity: 1,
              category_id: "learnings",
              currency_id: "PEN",
              unit_price: Number(item.price),
            },
          ],
          statement_descriptor: "GRUPO DA VINCI",
          payer: {
            email: b.email.trim(),
            name: b.firstName.trim(),
            surname: b.lastName.trim(),
            ...(b.phone ? { phone: { area_code: "51", number: b.phone } } : {}),
          },
          back_urls: { success: url, pending: url, failure: url },
          auto_return: "approved",
          notification_url:
            "https://grupodavinci.lat/pagar/notify?source_news=webhooks",
          expires: true,
          expiration_date_from: row.created.toISOString(),
          expiration_date_to: new Date(
            row.created.getTime() + 1800000,
          ).toISOString(),
        },
        b.device,
      );
      if (
        !pref.id ||
        !/^https:\/\/www\.mercadopago\.com\.pe\//.test(pref.init_point)
      )
        throw Error("Invalid checkout");
      const saved = await query(
        "UPDATE orders SET state='pending',id=$1,checkout=$2,creating_since=NULL WHERE ref=$3 AND state='ready' AND creating_since=$4 RETURNING ref",
        [pref.id, pref.init_point, row.ref, claim.owner],
      );
      if (!saved.length) return { processing: true };
      return { checkout: pref.init_point, ref: row.ref };
    } catch (error) {
      await query(
        "UPDATE orders SET creating_since=NULL WHERE ref=$1 AND creating_since=$2",
        [row.ref, claim.owner],
      );
      throw error;
    }
  }
  async function refresh(ref) {
    const data = await mp(
      "/v1/payments/search?external_reference=" +
        encodeURIComponent(ref) +
        "&sort=date_created&criteria=desc&limit=10",
    );
    for (const p of data.results.slice(0, 10)) await reconcile(p.id);
    return data.results;
  }
  async function syncPending() {
    const batch = await query(`with jobs as (
 select ref from orders where ((state in ('pending','rejected') and created>now()-interval '7 days') or (state='approved' and created>now()-interval '90 days'))
 and (checked is null or checked<now()-case when created>now()-interval '1 hour' then interval '2 minutes' else interval '1 hour' end)
 order by (state='pending') desc,checked nulls first,created limit 6 for update skip locked)
 update orders o set checked=now() from jobs where o.ref=jobs.ref returning o.ref`);
    return Promise.allSettled(batch.map((r) => refresh(r.ref)));
  }
  async function status(ref, access) {
    if (
      !(
        await query("select 1 from orders where ref=$1 and access=$2", [
          ref,
          access,
        ])
      ).length
    )
      return null;
    let matches = [];
    try {
      matches = await refresh(ref);
    } catch (error) {
      // A temporary provider failure must not hide a previously verified receipt.
      const saved = await find(ref);
      if (!["approved", "reversed"].includes(saved?.state)) throw error;
    }
    const row = await find(ref);
    const approvedAt =
      row.approved_at ??
      matches.find((p) => String(p.id) === row.payment)?.date_approved;
    return {
      state: row.state,
      price: row.price,
      program: row.program,
      ref,
      payment: row.payment,
      approvedAt,
      mode: row.mode,
    };
  }
  const history = () =>
    query(view + " where o.state!='ready' order by o.created desc");
  return {
    saveTestOrder,
    syncPending,
    open,
    find,
    status,
    pay,
    reconcile,
    history,
    close: () => pool.end(),
  };
}
export async function excel(rows) {
  const fields = [
    "created",
    "student",
    "guardian",
    "email",
    "program",
    "mode",
    "price",
    "state",
    "ref",
    "id",
    "payment",
  ];
  const header = [
    "Fecha Lima",
    "Alumno",
    "Apoderado",
    "Correo",
    "Producto",
    "Modalidad",
    "Soles",
    "Estado",
    "Referencia",
    "Orden",
    "Pago",
  ];
  return writeExcelFile([
    header.map((value) => ({ value, fontWeight: "bold" })),
    ...rows.map((row) =>
      fields.map((k) =>
        k === "price"
          ? { value: Number(row.price), type: Number }
          : {
              value:
                k === "created"
                  ? new Date(row.created).toLocaleString("es-PE", {
                      timeZone: "America/Lima",
                    })
                  : String(row[k] ?? ""),
              type: String,
            },
      ),
    ),
  ]).toBuffer();
}
