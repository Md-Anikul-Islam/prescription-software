/**
 * Reads an image file as a data URL, scaled down so profiles stay small
 * (the API caps a profile at 3 MB). PNG keeps transparency for logos and
 * signatures; photos become JPEG.
 */
export async function imageFileToDataUrl(file: File, maxPx = 800): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file");
  const src = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read the image"));
    r.readAsDataURL(file);
  });
  if (file.type === "image/svg+xml") throw new Error("SVG isn't supported; use PNG or JPEG");
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Could not open the image"));
    i.src = src;
  });
  const scale = Math.min(1, maxPx / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const out = file.type === "image/png" ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.85);
  if (out.length > 900_000) throw new Error("Image is too large even after resizing; use a smaller one");
  return out;
}
