const el = (id) => document.getElementById(id),
  result = el("result"),
  choice = el("choice");
const params = new URLSearchParams(location.search);
const admin = params.has("historial");
const states = {
  pending: "Pendiente de confirmación",
  approved: "Pago acreditado",
  rejected: "Pago rechazado",
  reversed: "Pago devuelto o revertido",
};
async function api(name, body = {}) {
  const headers = { "Content-Type": "application/json" };
  if (admin) {
    const db = window.supabase.createClient(
      "__SUPABASE_URL__",
      "__SUPABASE_KEY__",
    );
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) throw Error("Inicia sesión en el panel administrativo.");
    headers.Authorization = "Bearer " + session.access_token;
  }
  const response = await fetch("./" + name, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error(
      {
        400: "Revisa los nombres y el correo.",
        403: "Acceso restringido.",
        409: "El producto cambió o no está disponible. Recarga la página.",
        425: "Estamos preparando tu pago. Vuelve a intentarlo en unos segundos sin cambiar los datos.",
        429: "Espera un minuto antes de volver a consultar.",
      }[response.status] ||
        "No se pudo confirmar la operación. Verifica su estado antes de repetirla.",
    );
  return name === "excel" ? response.blob() : response.json();
}
function showReceipt(row) {
  const date = row.approvedAt
    ? new Date(row.approvedAt).toLocaleString("es-PE", {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: "America/Lima",
      }) + " · Lima"
    : "";
  const total = "S/ " + Number(row.price).toFixed(2);
  document.title = "Constancia de pago · Grupo Da Vinci";
  document.querySelector("main").classList.add("paid");
  document.querySelector("main > h1").hidden = true;
  for (const [key, value] of Object.entries({
    total,
    date,
    product: row.program,
    mode: row.mode,
    number: row.payment,
    ref: row.ref,
  }))
    el("paid-" + key).textContent = value;
  const text = [
    "Grupo Da Vinci · Pago acreditado",
    total,
    date,
    row.program,
    row.mode,
    "Mercado Pago · Operación " + row.payment,
    "Referencia: " + row.ref,
  ]
    .filter(Boolean)
    .join("\n");
  const note = el("share-note");
  el("whatsapp").href = "https://wa.me/?text=" + encodeURIComponent(text);
  el("print").onclick = () => window.print();
  el("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = "Datos copiados.";
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.readOnly = true;
      area.style.width = "100%";
      note.replaceChildren(area);
      area.select();
    }
  };
  el("share").hidden = !navigator.share;
  if (!navigator.share) el("whatsapp").textContent = "Compartir por WhatsApp";
  el("share").onclick = async () => {
    try {
      await navigator.share({ title: document.title, text });
    } catch (e) {
      if (e.name !== "AbortError")
        note.textContent = "Usa WhatsApp o copia los datos.";
    }
  };
  el("receipt").hidden = el("sharing").hidden = el("again").hidden = false;
  el("check").hidden = true;
}
async function start() {
  el("again").onclick = () => location.assign("/#pagos");
  if (admin) {
    document.querySelector("h1").textContent = "Cobranzas";
    el("intro").hidden = true;
    const config = await api("history");
    for (const [value, label] of Object.entries(states))
      if (value !== "ready") el("filter").add(new Option(label, value));
    let filtered = [];
    function report() {
      const term = el("search").value.trim().toLowerCase();
      filtered = config.history.filter(
        (r) =>
          (!el("filter").value || r.state === el("filter").value) &&
          Object.values(r).join(" ").toLowerCase().includes(term),
      );
      const cents = filtered.reduce(
        (sum, r) =>
          sum +
          (r.state === "approved" ? Math.round(Number(r.price) * 100) : 0),
        0,
      );
      el("totals").textContent =
        filtered.length +
        " operaciones · Aprobado: S/ " +
        (cents / 100).toFixed(2);
      el("export").disabled = !filtered.length;
      el("history").replaceChildren();
      for (const row of filtered) {
        const button = document.createElement("button");
        button.textContent = [
          new Date(row.created).toLocaleString("es-PE", {
            timeZone: "America/Lima",
          }),
          row.student,
          row.guardian,
          row.program,
          "S/ " + row.price,
          states[row.state],
        ].join(" · ");
        button.onclick = () => {
          result.textContent = [
            row.student,
            row.guardian,
            row.email,
            row.program,
            "S/ " + row.price,
            row.ref,
            row.payment,
            states[row.state],
          ].join("\n");
        };
        el("history").append(button);
      }
    }
    el("search").oninput = el("filter").onchange = report;
    report();
    el("export").onclick = async () => {
      try {
        const blob = await api("excel", { refs: filtered.map((r) => r.ref) });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "cobranzas.xlsx";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } catch (e) {
        result.textContent = e.message;
      }
    };

    el("recent").hidden = false;
    el("recent").open = true;
    result.textContent = "";
    return;
  }
  const ref = params.get("ref");
  if (ref) {
    el("intro").hidden = true;
    const access = sessionStorage.getItem(ref);
    if (!access)
      throw Error(
        "Consulta el comprobante en Mercado Pago o contacta con admisión. No repitas el pago.",
      );
    const check = async () => {
      el("check").disabled = true;
      try {
        const row = await api("status", { ref, access });
        if (row.state === "approved" && row.payment) return showReceipt(row);
        result.dataset.state = row.state;
        result.textContent = [
          states[row.state],
          row.program + " · S/ " + row.price,
          row.ref,
          row.payment ? "Pago: " + row.payment : "",
          row.state === "pending"
            ? "No repitas el pago. Consulta de nuevo en unos minutos."
            : "",
        ].join("\n");
        el("check").hidden = row.state !== "pending";
        el("again").hidden = false;
      } catch (e) {
        result.textContent = e.message;
        el("check").hidden = false;
      } finally {
        el("check").disabled = false;
      }
    };
    el("check").onclick = check;
    return check();
  }
  const { products, modes } = await api("config");
  if (!products.length) {
    el("intro").hidden = true;
    result.textContent = "No hay productos disponibles para pago en línea.";
    el("again").hidden = false;
    return;
  }
  const requested = params.get("producto");
  if (requested !== null && !products.some((p) => p.slug === requested)) {
    el("intro").hidden = true;
    result.textContent =
      "Este enlace ya no está disponible. Vuelve al catálogo para elegir el producto correcto.";
    el("again").hidden = false;
    return;
  }
  const security = document.createElement("script");
  security.src = "https://www.mercadopago.com/v2/security.js";
  security.setAttribute("view", "checkout");
  security.setAttribute("output", "deviceId");
  document.head.append(security);
  for (const p of products)
    el("program").add(new Option(p.name, p.id, false, p.slug === requested));
  for (const m of modes) el("mode").add(new Option(m, m));
  const total = () =>
    (el("total").textContent =
      "Total: S/ " + products.find((p) => p.id === el("program").value).price);
  el("program").onchange = total;
  total();
  choice.hidden = false;
  result.textContent = "";
  let access = crypto.randomUUID();
  choice.oninput = () => {
    access = crypto.randomUUID();
  };
  choice.onsubmit = async (event) => {
    event.preventDefault();
    const button = choice.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    result.textContent = "Conectando con Mercado Pago…";
    try {
      const attempt = access;
      choice.inert = true;
      const deviceId = () =>
        el("deviceId").value || window.MP_DEVICE_SESSION_ID || "";
      for (let i = 0; i < 20 && !deviceId(); i++)
        await new Promise((resolve) => setTimeout(resolve, 100));
      const row = await api("start", {
        access,
        product: el("program").value,
        mode: el("mode").value,
        student: el("student").value,
        firstName: el("guardian").value,
        lastName: el("surname").value,
        phone: el("phone").value,
        device: /^[a-zA-Z0-9._:-]{1,512}$/.test(deviceId()) ? deviceId() : "",
        email: el("email").value,
      });
      sessionStorage.setItem(row.ref, attempt);
      location.assign(row.checkout);
    } catch (e) {
      choice.inert = false;
      result.textContent = e.message;
      button.disabled = false;
    }
  };
}
start().catch((e) => (result.textContent = e.message));
