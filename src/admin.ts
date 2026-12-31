import { photoVariants } from "./photos";
import { createClient } from "@supabase/supabase-js";
import {
  channelName,
  defaults,
  endpoint,
  key,
  render,
  valid,
  multiple,
  urls,
  type Row,
} from "./cms";
const db = endpoint && key ? createClient(endpoint, key) : null;
const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const login = get<HTMLFormElement>("#login"),
  editor = get<HTMLFormElement>("#editor"),
  status = get("#status"),
  feedback = get("#feedback"),
  dialog = get<HTMLDialogElement>("dialog"),
  frame = get<HTMLIFrameElement>("iframe");
const data = structuredClone(defaults),
  revisions: Record<string, number> = {};
let section = "",
  draft: Row[] = [],
  dirty = false,
  busy = false;
const adminOnly = ["Pagos", "Contacto"];
function lock(value: boolean) {
  busy = value;
  get("#workspace").inert = value;
}
function draw() {
  get("#editor h1").textContent = section;
  const payments = section === "Pagos";
  get("#add").textContent = payments ? "+ Crear producto" : "+ Agregar elemento";
  get("#add").hidden = (!payments && !multiple.includes(section)) || draft.length >= 60;
  const fields = get("#fields");
  fields.replaceChildren();
  const catalog=document.createElement("div");
  if(payments){
    catalog.className="admin-products";
    const heading=document.createElement("h2");
    heading.textContent="Productos y tarifas";
    const help=document.createElement("p");
    help.textContent="Los productos inactivos son borradores. Activa solo los que quieras vender con cobros reales.";
    catalog.append(heading,help);
    fields.append(catalog);
  }
  draft.forEach((row, index) => {
    const group = document.createElement("fieldset");
    if (!payments && draft.length > 1) {
      const legend = document.createElement("legend");
      legend.textContent = payments ? (index ? "Producto "+index : "Medios de pago") : "Elemento " + (index + 1);
      group.append(legend);
    }
    const product = payments && index > 0;
    const details=document.createElement("details");
    const summary=document.createElement("summary");
    const name=document.createElement("strong"),price=document.createElement("span"),state=document.createElement("small");
    function refreshSummary(){
      name.textContent=product ? row.Producto.trim()||"Nuevo producto" : "Yape, BCP y código QR";
      price.textContent=row.Precio ? "S/ "+Number(row.Precio).toFixed(2) : "";
      state.textContent=row.Estado;
      state.dataset.active=String(row.Estado==="Activo");
    }
    if(payments){
      refreshSummary();
      summary.append(name);
      if(product)summary.append(price,state);
      details.append(summary,group);
      details.open=product&&!row.Producto;
      group.className=product?"product-form":"accounts";
      group.addEventListener("invalid",()=>details.open=true,true);
    }
    for (const field of product ? ["Producto","Descripción","Precio","Estado","Foto"] : Object.keys(defaults[section][0])) {
      const label = document.createElement("label");
      label.textContent = field === "Precio" ? "Precio en soles (ej. 85.50)" : field;
      const input =
        field === "Nivel" || field === "Estado"
          ? document.createElement("select")
          : ["Descripción", "Respuesta", "Presencial", "Virtual"].includes(
                field,
              )
            ? document.createElement("textarea")
            : document.createElement("input");
      if (input instanceof HTMLSelectElement)
        for (const n of field === "Estado" ? ["Inactivo","Activo"] : ["Primaria", "Secundaria", "Preuniversitario"])
          input.add(new Option(n, n));
      else {
        input.maxLength = 1500;
        if (input instanceof HTMLInputElement && urls.includes(field)) {
          input.type = "url";
          input.placeholder = "https://…";
        }
      }
      if(product){
        label.dataset.field=field;
        label.firstChild!.textContent=({Producto:"Nombre del producto",Descripción:"Descripción (opcional)",Precio:"Precio (S/)",Estado:"Visibilidad en la web",Foto:"Imagen del producto (opcional)"} as Record<string,string>)[field];
        if(!(input instanceof HTMLSelectElement))input.placeholder=field==="Producto"?"Ej. Mensualidad de marzo":field==="Precio"?"0.00":"Indica el nivel, la modalidad o el periodo que incluye.";
      }
      input.value = row[field]??"";
      if(field==="Precio" && input instanceof HTMLInputElement){
        input.type="number"; input.min="0.01"; input.max="99999.99"; input.step="0.01";
      }
      input.required = product ? !["Descripción","Foto"].includes(field) : defaults[section][0][field] !== "";
      input.oninput = () => {
        row[field] = input.value;
        if (field === "Foto") delete row.FotoMovil;
        if(product)refreshSummary();
        dirty = true;
        feedback.textContent = "";
      };
      label.append(input);
      group.append(label);
      if (["Foto", "QR", "PDF"].includes(field) && db) {
        const file = document.createElement("input");
        file.type = "file";
        file.accept =
          field === "PDF"
            ? "application/pdf"
            : "image/png,image/jpeg,image/webp";
        file.setAttribute("aria-label", "Subir " + field);
        file.onchange = async () => {
          const f = file.files?.[0];
          if (!f) return;
          if (f.size > 5242880 || !file.accept.split(",").includes(f.type)) {
            feedback.textContent =
              "Formato no permitido o archivo mayor a 5 MB.";
            file.value = "";
            return;
          }
          lock(true);
          feedback.textContent = "Subiendo archivo público…";
          try {
            const bucket = db.storage.from("web-media");
            const upload=async(blob:Blob)=>{
              const path=section+"/"+crypto.randomUUID()+"."+blob.type.split("/")[1];
              const {error}=await bucket.upload(path,blob,{cacheControl:"31536000"});
              if(error) throw error;
              return bucket.getPublicUrl(path).data.publicUrl;
            };
            if(field==="Foto"){
              const {main,small}=await photoVariants(f,!product);
              const photo=await upload(main.blob);
              const mobile=small?await upload(small.blob):"";
              row.Foto=input.value=photo;
              if(mobile)row.FotoMovil=mobile;
              else delete row.FotoMovil;
            }else row[field]=input.value=await upload(f);
            input.dispatchEvent(new Event("change"));
            dirty = true;
            feedback.textContent =
              "Archivo subido. Publica para mostrarlo en la web.";
          } catch {
            feedback.textContent = "No se pudo subir el archivo.";
          } finally {
            lock(false);
            file.value = "";
          }
        };
        if(product){
          if(input instanceof HTMLInputElement)input.placeholder="https://… o sube una imagen";
          const preview=document.createElement("img");
          preview.alt="Vista previa del producto";
          preview.style.cssText="width:160px;max-height:130px;object-fit:contain;margin-top:10px";
          const show=()=>{preview.hidden=!input.value.startsWith("https://");if(!preview.hidden)preview.src=input.value;else preview.removeAttribute("src")};
          input.addEventListener("input",show);input.addEventListener("change",show);show();
          label.append(file,preview);
        }else group.append(file);
        if(field==="Foto"){
          const hint=document.createElement("small");
          hint.textContent="JPG, PNG o WebP · Máximo 5 MB. Las fotos subidas se optimizan automáticamente.";
          group.append(hint);
        }
      }
    }
    if (product || (multiple.includes(section) && draft.length > 1)) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = product ? "Quitar producto" : "Quitar elemento";
      remove.onclick = () => {
        if(product && row.Producto && !confirm("¿Quitar este producto del catálogo?"))return;
        draft.splice(index, 1);
        dirty = true;
        draw();
      };
      group.append(remove);
    }
    if(product)catalog.append(details);
    else if(payments)fields.append(details);
    else fields.append(group);
  });
}
function openSection(name: string) {
  if (busy || (dirty && !confirm("¿Descartar los cambios sin publicar?")))
    return;
  section = name;
  draft = structuredClone(data[name]);
  if(name==="Pagos")for(const item of draft.slice(1)){
    if(!item.Id){item.Id=crypto.randomUUID();item.Estado="Inactivo";}
  }
  dirty = false;
  feedback.textContent = "";
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("active", b.textContent === name));
  draw();
}
function check() {
  if (!editor.reportValidity()) return false;
  if (!valid(section, draft)) {
    feedback.textContent =
      "Revisa los campos. Usa enlaces HTTPS y celulares de 9 dígitos sin espacios.";
    return false;
  }
  return true;
}
get("#add").onclick = () => {
  if(section==="Pagos") draft.push({Id:crypto.randomUUID(),Producto:"",Descripción:"",Precio:"",Estado:"Inactivo"});
  else draft.push(
    Object.fromEntries(
      Object.keys(defaults[section][0]).map((k) => [
        k,
        k === "Nivel" ? "Primaria" : "",
      ]),
    ),
  );
  dirty = true;
  draw();
  if(section==="Pagos")document.querySelector<HTMLInputElement>(".admin-products details:last-child input")?.focus();
};
get("#undo").onclick = () => openSection(section);
get("#preview").onclick = () => {
  if (!check()) return;
  frame.onload = () => {
    const doc = frame.contentDocument!;
    render(doc, { ...data, [section]: draft });
    const targets: Record<string, string> = {
      Beneficios: ".benefits",
      Programas: "#programas",
      Modalidades: ".modes",
      Nosotros: "#nosotros",
      Comunidad: "#comunidad",
      Recursos: "#comunidad",
      Pagos: "#pagos",
      Preguntas: "#aula",
      Contacto: "footer",
    };
    doc.querySelector(targets[section] || "header")?.scrollIntoView();
  };
  frame.src = frame.dataset.site!;
  dialog.showModal();
};
get("#close").onclick = () => dialog.close();
editor.onsubmit = async (e) => {
  e.preventDefault();
  if (busy || !check()) return;
  if(section==="Pagos"){
    const activate=draft.slice(1).filter(item=>item.Estado==="Activo"&&!data.Pagos.slice(1).some(prev=>prev.Id===item.Id&&prev.Estado==="Activo"&&prev.Precio===item.Precio&&prev.Producto===item.Producto));
    if(activate.length&&!confirm("¿Publicar para cobros REALES con Mercado Pago?\n"+activate.map(item=>item.Producto+" · S/ "+Number(item.Precio).toFixed(2)).join("\n")))return;
  }
  if (!db) {
    data[section] = structuredClone(draft);
    dirty = false;
    feedback.textContent = "Simulación guardada solo hasta recargar la página.";
    return;
  }
  lock(true);
  feedback.textContent = "Publicando…";
  try {
    const revision = revisions[section];
    const { data: updated, error } = await db
      .from("web_sections")
      .update({ content: draft, revision: revision + 1 })
      .eq("section", section)
      .eq("revision", revision)
      .select("revision")
      .maybeSingle();
    if (error) throw error;
    if (!updated) {
      feedback.textContent =
        "Otra persona editó esta sección o cambió tu permiso. Copia tus cambios y recarga antes de reintentar.";
      return;
    }
    revisions[section] = updated.revision;
    data[section] = structuredClone(draft);
    dirty = false;
    feedback.textContent =
      "Publicado. Los cambios ya están disponibles en la web.";
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(channelName);
      channel.postMessage("published");
      channel.close();
    }
  } catch {
    feedback.textContent =
      "No se pudo confirmar la publicación. Comprueba tu conexión y vuelve a intentarlo.";
  } finally {
    lock(false);
  }
};
async function start() {
  if (!db && !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
    status.textContent = "Panel pendiente de configuración.";
    return;
  }
  let role = "admin";
  if (db) {
    const {
      data: { session },
    } = await db.auth.getSession();
    if (!session) {
      login.hidden = false;
      status.textContent = "";
      return;
    }
    login.hidden = true;
    get("#exit").hidden = false;
    const staff = await db.from("web_staff").select("role").single();
    if (!staff.data) {
      status.textContent =
        "Esta cuenta no tiene permisos de edición o no se pudo validar el acceso.";
      return;
    }
    role = staff.data.role;
    get("#billing-link").hidden =
      role !== "admin" || location.hostname !== "grupodavinci.lat";
    const { data: rows, error } = await db.from("web_sections").select("*");
    if (error || !rows) throw error;
    for (const row of rows) {
      if (!Object.hasOwn(data, row.section)) continue;
      revisions[row.section] = row.revision;
      if (row.content !== null) {
        if (!valid(row.section, row.content)) throw Error();
        data[row.section] = row.content;
      }
    }
    if (Object.keys(data).some((k) => revisions[k] === undefined))
      throw Error();
    status.textContent =
      role === "admin"
        ? "Administrador · Los cambios publicados son públicos."
        : "Editor · Los cambios publicados son públicos.";
  } else {
    status.textContent =
      "Demostración local · Sin conexión a Supabase. Los cambios no se publican y se pierden al recargar.";
    get("#save").textContent = "Guardar simulación";
  }
  for (const name of Object.keys(data)) {
    if (role !== "admin" && adminOnly.includes(name)) continue;
    const b = document.createElement("button");
    b.textContent = name;
    b.onclick = () => openSection(name);
    get("nav").append(b);
  }
  get("#workspace").hidden = false;
  openSection("Portada");
}
function failed() {
  status.textContent =
    "No se pudo cargar el panel. Revisa la configuración y recarga.";
}
login.onsubmit = async (e) => {
  e.preventDefault();
  if (!db) return;
  const [email, password] = login.querySelectorAll("input");
  login.inert = true;
  try {
    const { error } = await db.auth.signInWithPassword({
      email: email.value,
      password: password.value,
    });
    password.value = "";
    if (error) {
      status.textContent = "No se pudo iniciar sesión.";
      return;
    }
    await start();
  } catch {
    failed();
  } finally {
    login.inert = false;
  }
};
get("#exit").onclick = async () => {
  await db?.auth.signOut({ scope: "local" });
  dirty = false;
  location.reload();
};
window.onbeforeunload = (e) => {
  if (dirty || busy) e.preventDefault();
};
start().catch(failed);
