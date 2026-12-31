// Shared by the storefront and checkout. Legacy rows are drafts until published with a UUID.
export const productId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function catalog(content) {
  if (!Array.isArray(content)) return [];
  const rows = content.slice(1);
  return rows.filter(
    (p) =>
      typeof p?.Id === "string" &&
      productId.test(p.Id) &&
      rows.filter((other) => other?.Id === p.Id).length === 1 &&
      p.Estado === "Activo" &&
      typeof p.Producto === "string" &&
      p.Producto.trim() &&
      typeof p.Precio === "string" &&
      /^(0|[1-9]\d{0,4})(\.\d{1,2})?$/.test(p.Precio) &&
      Number(p.Precio) > 0,
  );
}
