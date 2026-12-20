/** Most characters one slide image may take: 12 of them fit the 3.5 MB setup. */
const MAX_CHARS = 270_000;

/** A picked image, scaled for a TV and compressed until it is small enough to store. */
export async function slideImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a JPG, PNG or WebP image");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("Could not open the image");
    });
    for (const [maxPx, quality] of [[1280, 0.85], [1280, 0.7], [1080, 0.65], [900, 0.55], [720, 0.5]]) {
      const scale = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d")!;
      // JPEG has no transparency; without this, clear areas turn black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const out = canvas.toDataURL("image/jpeg", quality);
      if (out.length <= MAX_CHARS) return out;
    }
    throw new Error("This image is too detailed to store. Use a smaller one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
