import qrcode from "qrcode-generator";

/** White border a scanner needs, in modules. */
const QUIET = 4;

/**
 * A QR code as inline SVG. It is drawn on this computer: the text holds the
 * patient's private link, so it must not go to an outside QR service, and it
 * also prints offline. Empty text gives no code.
 */
export function qrSvg(text: string): string {
  if (!text) return "";
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const size = n + QUIET * 2;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue;
      let w = 1;
      while (x + w < n && qr.isDark(y, x + w)) w++;
      d += `M${x + QUIET} ${y + QUIET}h${w}v1h-${w}z`;
      x += w;
    }
  }
  return `<svg class="pp-qr" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
