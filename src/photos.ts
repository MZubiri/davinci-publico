// Optimize marketing photos before upload. Never recompress QR images or documents.
export async function photoVariants(file: File, cover: boolean) {
  const source = await createImageBitmap(file);
  try {
    const render = async (maxWidth: number, quality: number) => {
      const scale = Math.min(1, maxWidth / source.width, 1600 / source.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(source.width * scale));
      canvas.height = Math.max(1, Math.round(source.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw Error("No se pudo preparar la imagen");
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(Error("Error al convertir la foto"))),
          "image/webp",
          quality,
        ),
      );
      // Browsers without a WebP encoder may return a PNG.
      if (blob.size > 5242880) throw Error("Imagen demasiado grande");
      return { blob, width: canvas.width };
    };
    const main = await render(cover ? 1536 : 1200, 0.84);
    const small =
      main.width > 600 ? await render(cover ? 640 : 480, 0.8) : null;
    return { main, small: small && small.width < main.width ? small : null };
  } finally {
    source.close();
  }
}
