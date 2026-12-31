import {activeProducts} from "./orders.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import {database,excel,validFamily,signed} from "./database.mjs";
import { amount, modes, seller } from "./orders.mjs";
const {
  PUBLIC_SUPABASE_URL: url,
  PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
  MP_ACCESS_TOKEN: secret,
  MP_PUBLIC_KEY: publicKey,
} = process.env;
const base = "/prueba-pago/",
  origin = "https://grupodavinci.lat";
if (!url || !key || !secret || !publicKey) throw Error("Missing config");
async function request(path, options = {}) {
  const result = await fetch(path, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  const body = await result.json();
  if (result.status === 402 && body.data?.id?.startsWith("ORDTST"))
    return body.data;
  if (!result.ok) throw Error("HTTP " + result.status);
  return body;
}
async function mp(path, payload) {
  const headers = { Authorization: "Bearer " + secret };
  if (payload)
    Object.assign(headers, {
      "Content-Type": "application/json",
      "X-Idempotency-Key": payload.external_reference,
    });
  return request("https://api.mercadopago.com" + path, {
    headers,
    method: payload ? "POST" : "GET",
    body: payload ? JSON.stringify(payload) : undefined,
  });
}
const user = await mp("/users/me");
if (
  user.site_id !== "MPE" ||
  !user.tags.includes("test_user") ||
  user.id !== seller
)
  throw Error("Test account required");
const store = await database(mp);
const files = new Map(
  ["index.html", "app.js", "supabase.js"].map((name) => [
    name,
    readFileSync(new URL(name, import.meta.url)),
  ]),
);
const fallback = JSON.parse(
  readFileSync(new URL("programs.json", import.meta.url)),
);
async function programs() {
  const rows = await request(
    url + "/rest/v1/web_sections?select=content&section=eq.Programas",
    { headers: { apikey: key } },
  );
  if (rows.length !== 1) throw Error();
  return rows[0].content?.map((p) => p.Nombre) ?? fallback;
}
async function catalog(){
 const rows=await request(url+"/rest/v1/web_sections?select=content&section=eq.Pagos",{headers:{apikey:key}});
 if(rows.length!==1)throw Error();
 return activeProducts(rows[0].content);
}
let notices = 0;
setInterval(() => {
  notices = 0;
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
      if (raw.length > (name==="excel"?1048576:8192)) return send(413);
    }
    let body;
    try {
      body = JSON.parse(raw || "{}");
    } catch {
      return send(400);
    }
    if (!body || typeof body !== "object") return send(400);
    if (name === "notify") {
      if (++notices > 60) return send(429);
      if(!signed(req,process.env.MP_WEBHOOK_SECRET))return send(401);
      if(body.data?.id!==new URL(req.url,origin).searchParams.get("data.id"))return send(400);
      // Never take the state or amount from a notification. Re-read from the seller API.
      if (body.type === "order" && typeof body.data?.id === "string")
        await store.reconcile(body.data.id);
      return send(200);
    }
    if (
      req.headers.origin !== origin ||
      !req.headers.authorization?.startsWith("Bearer ")
    )
      return send(403);
    const staff = await request(url + "/rest/v1/web_staff?select=role", {
      headers: { apikey: key, Authorization: req.headers.authorization },
    }).catch(() => []);
    if (staff.length !== 1 || staff[0].role !== "admin") return send(403);
    if(name==="excel"){
      if(!Array.isArray(body.refs))return send(400);
      const refs=new Set(body.refs);
      const file=await excel((await store.history()).filter(r=>refs.has(r.ref)));
      res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      return res.end(file);
    }
    if (name === "config")
      return send(200, {
        publicKey,
        amount,
        products:await catalog(),
        programs: await programs(),
        modes,
        history: await store.history(),
      });
    if (name === "start") {
      if(!validFamily(body)) return send(400);
      if(body.product){
       const item=(await catalog()).find(p=>p.id===body.product);
       if(!item || !modes.includes(body.mode))return send(409);
       return send(200,await store.open(item,body));
      }
      if (
        !modes.includes(body.mode) ||
        !(await programs()).includes(body.program)
      )
        return send(400);
      return send(200, await store.open({name:body.program,price:amount,id:"demo:"+body.program},body));
    }
    const { ref, token } = body;
    if (typeof ref !== "string" || !/^DV-[a-f0-9-]{36}$/.test(ref))
      return send(400);
    const row = await store.find(ref);
    if (!row) return send(404);
    if (name === "status") {
      if (row.state === "pending" && row.id) await store.reconcile(row.id);
      return send(200, await store.find(ref));
    }
    if (name !== "order") return send(404);
    if (
      typeof token !== "string" ||
      !/^[a-zA-Z0-9_-]{12,128}$/.test(token) ||
      Object.keys(body).length !== 2
    )
      return send(400);
    if(row.state==="ready" && !row.product.startsWith("demo:") && !(await catalog()).some(p=>p.id===row.product && p.price===row.price))return send(409);
    const result = await store.pay(ref, token);
    return send(result.state === "ready" ? 409 : 200, result);
  } catch {
    send(502);
  }
}).listen(3000);
