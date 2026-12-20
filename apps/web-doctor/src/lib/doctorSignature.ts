/** Doctor handwritten signature for Rx pad (this PC; data URL). */

const KEY = "cos.doctor.signature.v1";
/** Fired on window when the signature is saved or cleared. */
export const SIGNATURE_EVENT = "cos:doctor-signature";
const MAX_EDGE = 480;
const JPEG_QUALITY = 0.82;

/** Demo sample mark for seed doctor Dr. Ayesha Rahman (also in public/demo/). */
const SAMPLE_AYESHA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="160" viewBox="0 0 520 160" role="img" aria-label="Sample signature Dr. Ayesha Rahman">
  <rect width="520" height="160" fill="#ffffff"/>
  <path fill="none" stroke="#1b2430" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M36 98 C48 42 78 38 96 78 C108 104 92 118 78 108 C102 88 128 54 152 70 C176 86 168 118 194 104 C220 88 236 56 262 74 C286 90 278 122 308 108 C340 90 356 48 392 66 C420 80 428 108 456 96 C472 88 480 78 492 72"/>
  <path fill="none" stroke="#1b2430" stroke-width="2.4" stroke-linecap="round" d="M58 118 C140 128 280 132 430 112"/>
  <text x="36" y="148" font-family="Segoe Script, Brush Script MT, Lucida Handwriting, cursive" font-size="22" fill="#2a3d36">Ayesha Rahman</text>
</svg>`;

export function sampleAyeshaRahmanSignatureDataUrl(): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_AYESHA_SVG)}`;
}

export function isAyeshaRahmanDoctor(name?: string | null): boolean {
  return /ayesha\s+rahman/i.test(String(name || ""));
}

/** Install the demo signature for Dr. Ayesha Rahman (overwrites prior local sign). */
export function installSampleAyeshaRahmanSignature(): DoctorSignature {
  return saveDoctorSignature(sampleAyeshaRahmanSignatureDataUrl(), "Dr. Ayesha Rahman");
}

export type DoctorSignature = {
  dataUrl: string;
  updatedAt: string;
  name?: string;
};

export function loadDoctorSignature(): DoctorSignature | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DoctorSignature>;
    if (!parsed.dataUrl || !String(parsed.dataUrl).startsWith("data:image/")) return null;
    return {
      dataUrl: String(parsed.dataUrl),
      updatedAt: String(parsed.updatedAt || ""),
      name: parsed.name ? String(parsed.name) : undefined,
    };
  } catch {
    return null;
  }
}

export function clearDoctorSignature(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(SIGNATURE_EVENT));
}

export function saveDoctorSignature(dataUrl: string, name?: string): DoctorSignature {
  const next: DoctorSignature = {
    dataUrl,
    updatedAt: new Date().toISOString(),
    name: name || undefined,
  };
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(SIGNATURE_EVENT));
  return next;
}

/** Resize + JPEG-compress a File into a data URL safe for localStorage / print. */
export function fileToSignatureDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Choose a PNG or JPG signature image"));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      reject(new Error("Signature image must be under 6 MB"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read signature file"));
    reader.onload = () => {
      const src = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL("image/jpeg", JPEG_QUALITY));
        } catch (ex) {
          reject(ex instanceof Error ? ex : new Error("Could not encode signature"));
        }
      };
      img.onerror = () => reject(new Error("Invalid signature image"));
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
