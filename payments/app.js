const el = (id) => document.getElementById(id);
const result = el("result"),
  choice = el("choice");
const db = window.supabase.createClient("__SUPABASE_URL__", "__SUPABASE_KEY__");
async function api(name, body = {}) {
  const {
    data: { session },
  } = await db.auth.getSession();
  if (!session)
    throw Error(
      "Inicia sesión como administrador en el panel y vuelve a esta página.",
    );
  const res = await fetch("./" + name, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if(res.status===409)throw Error("Producto o sesi\u00f3n no disponible. Recarga la p\u00e1gina.");
  if (res.status === 403) throw Error("Se requiere una cuenta administradora.");
  if (!res.ok)
    throw Error(
      "No se pudo confirmar la operación. Consulta su estado antes de volver a pagar.",
    );
  return name==="excel"?res.blob():res.json();
}
const states = {
  ready: "Sin enviar",
  checking: "Por verificar",
  pending: "Pago pendiente",
  approved: "Pago de prueba aprobado",
  rejected: "Pago no acreditado",
};
let ref,
  busy = false,
  timer,
  attempts = 0;
function display(row) {
  clearTimeout(timer);
  ref = row.ref;
  choice.hidden = true;
  el("card").hidden = true;
  el("summary").hidden = false;
  el("summary").textContent = row.program + " · " + row.mode + " · S/ "+row.price;
  if(row.student)el("summary").textContent+=" · "+row.student+" · "+row.guardian;
  result.dataset.state = row.state;
  result.textContent =
    (row.detail==="rejected_by_issuer" ? "El emisor rechazó el pago de prueba." : states[row.state]) +
    (row.state==="rejected" ? "\nPara simular una aprobación, inicia otra prueba con APRO como titular de la tarjeta y DNI 12345678." : "") +
    "\nReferencia: " +
    row.ref +
    (row.id ? "\nOrder ID: " + row.id : "") +
    (row.payment ? "\nPayment ID: " + row.payment : "");
  const waiting = ["pending", "checking"].includes(row.state);
  el("check").hidden = !waiting;
  el("again").hidden = waiting;
  if (waiting) {
    result.textContent +=
      "\nNo repitas el pago. Si el estado no cambia, comprueba la referencia en Mercado Pago.";
    if (attempts++ < 6) timer = setTimeout(check, 5000);
  }
}
async function check() {
  clearTimeout(timer);
  el("check").disabled = true;
  try {
    const row = await api("status", { ref });
    if (ref === row.ref) display(row);
  } catch (e) {
    result.textContent = e.message;
  } finally {
    el("check").disabled = false;
  }
}
el("check").onclick = check;
el("again").onclick = () => location.reload();
async function start() {
  const config = await api("config");
  for(const p of config.products)el("program").add(new Option(p.name+" - S/ "+p.price,p.id));
  if(!config.products.length) for (const program of config.programs)
    el("program").add(new Option(program, program));
  for (const mode of config.modes) el("mode").add(new Option(mode, mode));
  const total=()=>{
    const product=config.products.find(p=>p.id===el("program").value);
    el("total").textContent="Total simulado: S/ "+(product?.price??config.amount);
  };
  el("program").onchange=total;total();
  for(const [value,label] of Object.entries(states))if(value!=="ready")el("filter").add(new Option(label,value));
  let filtered=[];
  function report(){
    const term=el("search").value.trim().toLowerCase();
    filtered=config.history.filter(r=>(!el("filter").value||r.state===el("filter").value)&&Object.values(r).join(" ").toLowerCase().includes(term));
    const cents=filtered.reduce((sum,r)=>sum+(r.state==="approved"?Math.round(Number(r.price)*100):0),0);
    el("totals").textContent=filtered.length+" operaciones · Aprobado: S/ "+(cents/100).toFixed(2);
    el("export").disabled=!filtered.length;
    el("history").replaceChildren();
    for(const row of filtered){
      const button=document.createElement("button");
      button.textContent=[new Date(row.created).toLocaleString("es-PE",{timeZone:"America/Lima"}),row.student,row.guardian,row.program,"S/ "+row.price,states[row.state]].join(" · ");
      button.onclick=()=>{display(row);check()};
      el("history").append(button);
    }
  }
  el("search").oninput=el("filter").onchange=report;report();
  el("export").onclick=async()=>{
    try{
      const blob=await api("excel",{refs:filtered.map(r=>r.ref)});
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);a.download="cobranzas-prueba.xlsx";a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    }catch(e){result.textContent=e.message}
  };
  el("recent").hidden = !config.history.length;
  result.textContent = "";
  choice.hidden = false;
  choice.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    choice.querySelector("button").disabled = true;
    el("recent").hidden = true;
    try {
      const row = await api("start", {
        [config.products.length?"product":"program"]: el("program").value,
        student:el("student").value,guardian:el("guardian").value,email:el("email").value,
        mode: el("mode").value,
      });
      ref = row.ref;
      choice.hidden = true;
      el("summary").hidden = false;
      el("summary").textContent =
        row.program + " · " + row.mode + " · S/ " + row.price;
      result.textContent = "Cargando Mercado Pago…";
      await new Promise((resolve, reject) => {
        const sdk = document.createElement("script");
        sdk.src = "https://sdk.mercadopago.com/js/v2";
        sdk.onload = resolve;
        sdk.onerror = () => reject(Error("No se pudo cargar Mercado Pago."));
        document.head.append(sdk);
      });
      const mp = new MercadoPago(config.publicKey, { locale: "es-PE" });
      el("card").hidden = false;
      await mp.bricks().create("cardPayment", "card", {
        initialization: {
          amount: Number(row.price),
          payer: { email: "test_payer@example.com" },
        },
        customization: { paymentMethods: { maxInstallments: 1 } },
        callbacks: {
          onReady: () => {
            busy = false;
            result.textContent =
              "Solo Mastercard de prueba. Para aprobar: titular APRO y DNI 12345678. No uses datos reales.";
          },
          onError: () => {
            if (!busy) result.textContent = "Revisa los datos de prueba.";
          },
          onSubmit: async (form) => {
            if (busy) return;
            if (form.payment_method_id !== "master") {
              result.textContent = "Usa la Mastercard de prueba.";
              throw Error("Mastercard");
            }
            busy = true;
            result.textContent = "Verificando la orden…";
            try {
              display(await api("order", { ref, token: form.token }));
            } catch(e) {
              if(e.message.startsWith("Producto")){result.textContent=e.message;el("card").hidden=true;el("again").hidden=false;return}
              display({ ...row, state: "checking" });
            }
          },
        },
      });
    } catch (e) {
      result.textContent = e.message;
      el("again").hidden = false;
    }
  };
}
start().catch((e) => (result.textContent = e.message));
