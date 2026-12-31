import { catalog as published, productId } from "../payments/catalog.mjs";
import { levels, guides } from "./data";
export const endpoint = import.meta.env.PUBLIC_SUPABASE_URL;
export const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export type Row = Record<string, string>;
export type Content = Record<string, Row[]>;
export const defaults: Content = {
  Portada: [
    {
      Etiqueta: "¡Matrícula abierta!",
      Título: "Ciclo de",
      Campaña: "Verano 2027",
      Subtítulo: "Preparación escolar y preuniversitaria",
      Descripción:
        "Refuerza Matemática, Ciencias e Inglés con clases presenciales en Puente Piedra o virtuales desde todo el Perú.",
      Botón: "Ver programas",
      Foto: "",
      Alternativa: "Dos estudiantes resuelven ejercicios juntos en clase",
    },
  ],
  Beneficios: [
    "Docentes calificados",
    "Grupos reducidos",
    "Materiales gratuitos",
    "Simulacros semanales",
  ].map((Texto) => ({ Texto })),
  Programas: levels.map(([Nivel, Nombre, Descripción]) => ({
    Nivel,
    Nombre,
    Descripción,
  })),
  Modalidades: [
    {
      Presencial:
        "Estudia en grupos reducidos en Laderas de Chillón, Puente Piedra. Incluye material físico y simulacros.",
      Virtual:
        "Clases en vivo por Google Meet, grabaciones para repasar y libros digitales. Inicios: 11 y 12 de enero de 2027.",
    },
  ],
  Nosotros: [
    {
      Título: "Grupo Da Vinci",
      Descripción:
        "En Laderas de Chillón, acompañamos a escolares y postulantes desde el refuerzo de las bases hasta la preparación para el examen de admisión. Bajo la dirección de Kevin Fonseca, combinamos práctica guiada, simulacros y tutoría continua.",
    },
  ],
  Comunidad: guides.map(([, Título, Descripción, Botón, Enlace]) => ({
    Título,
    Descripción,
    Botón,
    Enlace,
  })),
  Recursos: [
    {
      Título: "Descargar práctica de matemática con soluciones (PDF)",
      PDF: "",
    },
  ],
  Preguntas: [
    {
      Pregunta: "¿Puedo estudiar desde otra región?",
      Respuesta:
        "Sí. La modalidad virtual está disponible en todo el Perú. Necesitas internet y un dispositivo compatible con Google Meet.",
    },
    {
      Pregunta: "¿Cuánto cuesta el ciclo?",
      Respuesta:
        "Confirma la tarifa, las cuotas y los descuentos vigentes con admisión según tu grupo y modalidad.",
    },
  ],
  Pagos: [
    {
      Yape: "984 376 005 · Kevin Fonseca",
      BCP: "19101822412019 · Kevin Fonseca Guerrero",
      QR: "",
    },
  ],
  Contacto: [
    {
      Título: "Habla con admisión",
      Dirección: "Laderas de Chillón, Puente Piedra, Lima",
      WhatsApp: "998156423",
      Teléfono: "984376005",
      Mapa: "https://www.google.com/maps/search/?api=1&query=Laderas+de+Chillon+Puente+Piedra+Lima",
      Aula: import.meta.env.PUBLIC_AULA_URL || "",
      Facebook: "",
      Instagram: "",
      TikTok: "",
    },
  ],
};
export const multiple = ["Programas", "Comunidad", "Preguntas"];
export const urls = [
  "Enlace",
  "Mapa",
  "Aula",
  "Foto",
  "PDF",
  "QR",
  "Facebook",
  "Instagram",
  "TikTok",
];
export function valid(section: string, rows: Row[]) {
  if(section==="Pagos" && Array.isArray(rows) && rows.length>1){
    const products=rows.slice(1);
    const ids=products.map(p=>p?.Id).filter(id=>id!==undefined);
    if(ids.some(id=>typeof id!=="string"||!productId.test(id)) || new Set(ids).size!==ids.length)return false;
    if(rows.length>60 || !products.every(p=>p && Object.keys(p).every(k=>["Producto","Precio","Descripción","Estado","Foto","Id","FotoMovil"].includes(k)) && (p.Foto===undefined||p.Foto===""||(typeof p.Foto==="string"&&/^https:\/\//.test(p.Foto)&&p.Foto.length<=1500)) &&
      (!p.FotoMovil || (typeof p.FotoMovil==="string" && p.FotoMovil.length<=1500 && /^https:\/\/[^\s,]+$/.test(p.FotoMovil))) &&
      typeof p.Producto==="string" && p.Producto.trim() && p.Producto.length<=1500 &&
      typeof p.Descripción==="string" && p.Descripción.length<=1500 &&
      ["Activo","Inactivo"].includes(p.Estado) && typeof p.Precio==="string" &&
      /^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(p.Precio) && Number(p.Precio)>0)) return false;
    rows=rows.slice(0,1);
  }
  if(section==="Portada" && Array.isArray(rows) && rows[0]?.FotoMovil!==undefined){
    const {FotoMovil,...cover}=rows[0];
    if(rows.length!==1 || typeof FotoMovil!=="string" || !/^https:\/\/[^\s,]+$/.test(FotoMovil) || FotoMovil.length>1500)return false;
    rows=[cover];
  }
  const sample = defaults[section];
  return (
    sample &&
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.length <= 60 &&
    (multiple.includes(section) || rows.length === sample.length) &&
    rows.every(
      (row) =>
        row &&
        Object.keys(row).length === Object.keys(sample[0]).length &&
        Object.keys(sample[0]).every((field) => {
          const v = row[field];
          if (typeof v !== "string" || v.length > 1500) return false;
          if (!v.trim()) return v === "" && sample[0][field] === "";
          if (urls.includes(field))
            return URL.canParse(v) && new URL(v).protocol === "https:";
          if (["WhatsApp", "Teléfono"].includes(field))
            return /^9\d{8}$/.test(v);
          if (field === "Nivel") return levels.some(([level]) => level === v);
          return true;
        }),
    )
  );
}
export function render(doc: Document, c: Content) {
  const el = (s: string) => doc.querySelector<HTMLElement>(s)!;
  const set = (s: string, v: string) => (el(s).textContent = v);
  const link = (s: string, v: string) => el(s).setAttribute("href", v);
  const p = c.Portada[0],
    contact = c.Contacto[0],
    payment = c.Pagos[0];
  set(".tag", p.Etiqueta);
  el("h1").firstChild!.textContent = p.Título;
  set("h1 em", p.Campaña);
  set(".copy h2", p.Subtítulo);
  set(".copy p", p.Descripción);
  el(".actions a").firstChild!.textContent = p.Botón;
  const img = doc.querySelector<HTMLImageElement>("main img")!;
  img.dataset.original ??= img.src;
  img.dataset.sources ??= img.srcset;
  if (p.Foto) {
    if(p.FotoMovil && !/[\s,]/.test(p.Foto))img.srcset=p.FotoMovil+" 640w, "+p.Foto+" 1536w";
    else img.removeAttribute("srcset");
    img.src = p.Foto;
  } else if (img.src !== img.dataset.original) {
    img.srcset = img.dataset.sources;
    img.src = img.dataset.original;
  }
  img.alt = p.Alternativa;
  doc.title = "Grupo Da Vinci | " + p.Título + " " + p.Campaña;
  doc.querySelectorAll(".benefits span").forEach((node, i) => {
    const [a, ...b] = c.Beneficios[i].Texto.split(" ");
    node.replaceChildren(a, doc.createElement("br"), b.join(" "));
  });
  set("#nosotros h2", c.Nosotros[0].Título);
  set("#nosotros p", c.Nosotros[0].Descripción);
  set(".modes div:first-child p", c.Modalidades[0].Presencial);
  set(".modes div:last-child p", c.Modalidades[0].Virtual);
  link(".modes a", contact.Mapa);
  const wa = (msg: string) =>
    "https://wa.me/51" + contact.WhatsApp + "?text=" + encodeURIComponent(msg);
  doc
    .querySelectorAll<HTMLAnchorElement>('a[href^="https://wa.me/"]')
    .forEach(
      (a) => (a.href = wa(new URL(a.href).searchParams.get("text") || "Hola")),
    );
  link(
    ".actions a:last-child",
    wa("Hola, quiero información sobre " + p.Título + " " + p.Campaña),
  );
  set("#programas .eyebrow", "Programas · " + p.Campaña);
  const list = el("#programas [aria-live]"),
    template = el("article"),
    select = el("#interest"),
    extra = select.lastElementChild!;
  const previousChoice = select.querySelector("option:checked")?.textContent;
  list.replaceChildren();
  select.replaceChildren();
  for (const r of c.Programas) {
    const node = template.cloneNode(true) as HTMLElement;
    node.hidden = false;
    node.dataset.level = r.Nivel;
    node.querySelector("h3")!.textContent = r.Nombre;
    node.querySelector("p")!.textContent = r.Descripción;
    const msg =
      "Hola, quisiera horarios y tarifas de " + p.Campaña + " para " + r.Nombre;
    node.querySelector("a")!.href = wa(msg);
    list.append(node);
    select.append(new Option(r.Nombre, msg));
  }
  select.append(extra);
  const selected = Array.from(select.querySelectorAll("option")).find(
    (o) => o.textContent === previousChoice,
  );
  if (selected) selected.selected = true;
  doc.querySelectorAll<HTMLButtonElement>(".filters button").forEach((b, i) => {
    b.hidden =
      i > 0 && !c.Programas.some((r) => r.Nivel === b.textContent?.trim());
    if (b.hidden && b.getAttribute("aria-pressed") === "true")
      el(".filters button").click();
  });
  doc.querySelector<HTMLButtonElement>(".filters [aria-pressed=true]")?.click();
  for (const section of ["Comunidad", "Preguntas"]) {
    const container =
      section === "Comunidad" ? el("#comunidad") : el("#aula").parentElement!;
    container.querySelectorAll("details:not(#aula)").forEach((n) => n.remove());
    for (const row of c[section]) {
      const d = doc.createElement("details"),
        summary = doc.createElement("summary"),
        body = doc.createElement("p");
      summary.textContent = row.Título || row.Pregunta;
      body.textContent = row.Descripción || row.Respuesta;
      d.append(summary, body);
      if (section === "Comunidad") {
        const a = doc.createElement("a");
        a.href = row.Enlace;
        a.textContent = row.Botón + " ↗";
        d.append(a);
        container.insertBefore(d, el("#comunidad > a"));
      } else container.append(d);
    }
  }
  const resource = c.Recursos[0];
  set("#comunidad > a", resource.Título);
  link(
    "#comunidad > a",
    resource.PDF || import.meta.env.BASE_URL + "practica.pdf",
  );
  const catalog=el("#products");
  catalog.replaceChildren();
  for(const item of published(c.Pagos)){
    const card=doc.createElement("article");
    card.className="fee-item";
    const title=doc.createElement("h3"), desc=doc.createElement("p"), price=doc.createElement("strong"), action=doc.createElement("a");
    title.textContent=item.Producto;
    desc.textContent=item.Descripción;
    price.textContent="S/ "+Number(item.Precio).toFixed(2);
    price.className="fee-price";
    action.className="btn navy";
    if(item.Foto){
      const img=doc.createElement("img");
      img.loading="lazy";img.decoding="async";img.alt=item.Producto;
      if(item.FotoMovil && !/[\s,]/.test(item.Foto)){
        img.sizes="(max-width: 500px) 88vw, (max-width: 800px) 80vw, 520px";
        img.srcset=item.FotoMovil+" 480w, "+item.Foto+" 1200w";
      }
      img.src=item.Foto;img.onerror=()=>img.remove();card.append(img);
    }
    action.textContent="Pagar con Mercado Pago";
    action.href="/pagar/?producto="+item.Id;
    desc.hidden=!item.Descripción;card.append(title,price,desc,action); catalog.append(card);
  }
  catalog.hidden=!catalog.childElementCount;
  set("#pagos ol li:nth-child(2) p",catalog.hidden
    ? "Paga por Yape o BCP y verifica el titular antes de confirmar."
    : "Elige un producto y paga con Mercado Pago, o utiliza Yape o BCP.");
  doc.querySelector("#pagos details img")?.remove();
  el("#pagos details").hidden = false;
  set("#pagos details p", "Yape: " + payment.Yape);
  set("#pagos details p:last-of-type", "BCP: " + payment.BCP);
  if (payment.QR) {
    const qr = doc.createElement("img");
    qr.width = 240;
    qr.alt = "QR de pago";
    qr.src = payment.QR;
    el("#pagos details").append(qr);
  }
  set("footer h2", contact.Título);
  set("footer p", contact.Dirección);
  doc
    .querySelectorAll<HTMLAnchorElement>('footer a[href^="tel:"]')
    .forEach((a, i) => {
      const tel = i ? contact.Teléfono : contact.WhatsApp;
      a.href = "tel:+51" + tel;
      a.textContent = tel.match(/.{3}/g)!.join(" ");
    });
  el("footer form").setAttribute(
    "action",
    "https://wa.me/51" + contact.WhatsApp,
  );
  for (const name of ["Facebook", "Instagram", "TikTok"])
    if (contact[name]) {
      const a = doc.createElement("a");
      a.href = contact[name];
      a.textContent = name;
      a.style.marginRight = "1rem";
      el("footer p").append(doc.createElement("br"), a);
    }
  link("header .btn", contact.Aula || "#aula");
  link(
    "#aula a",
    contact.Aula ||
      wa("Hola, ya estoy matriculado y necesito el enlace del aula virtual."),
  );
  set(
    "#aula a",
    contact.Aula ? "Ingresar al aula ↗" : "Solicitar acceso por WhatsApp ↗",
  );
}
let requestId = 0;
let lastContent = "";
export const channelName = "davinci-publicacion";
export async function hydrate() {
  if (
    !endpoint ||
    !key ||
    (window.self !== window.top &&
      window.frameElement?.hasAttribute("data-site"))
  )
    return;
  const id = ++requestId;
  const res = await fetch(
    endpoint + "/rest/v1/web_sections?select=section,content",
    {
      cache: "no-store",
      headers: { apikey: key },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!res.ok) throw Error("Contenido no disponible");
  const c = structuredClone(defaults);
  const rows = await res.json();
  if (id !== requestId) return;
  for (const section of Object.keys(c)) {
    const row = rows.find((r: { section: string }) => r.section === section);
    if (!row || (row.content !== null && !valid(section, row.content)))
      throw Error("Contenido inválido");
    if (row.content !== null) c[section] = row.content;
  }
  const snapshot = JSON.stringify(c);
  if (snapshot === lastContent) return;
  render(document, c);
  lastContent = snapshot;
}
