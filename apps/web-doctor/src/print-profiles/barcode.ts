/** Code 128 barcodes as inline SVG, drawn on this computer, so they print offline. */

/** Bar and space widths of the 107 symbols, in modules; the last is the stop. */
const PATTERNS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 " +
  "213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 " +
  "112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 " +
  "111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 " +
  "124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 " +
  "211232 2331112"
).split(" ");

const START_B = 104;
const TO_C = 99;
const STOP = 106;
/** White space a scanner needs on each side, in modules. */
const QUIET = 10;

/** The symbols for printable ASCII text. A run of digits at the end goes in pairs (code C), which halves its width. */
export function code128(text: string): number[] | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null;
  const tail = /\d+$/.exec(text)?.[0] ?? "";
  const pairs = tail.length >= 4 ? tail.length - (tail.length % 2) : 0;
  const head = text.slice(0, text.length - pairs);
  const out = [START_B, ...[...head].map((c) => c.charCodeAt(0) - 32)];
  if (pairs) {
    out.push(TO_C);
    for (let i = head.length; i < text.length; i += 2) out.push(Number(text.slice(i, i + 2)));
  }
  const sum = out.reduce((a, v, i) => a + v * Math.max(1, i), 0) % 103;
  return [...out, sum, STOP];
}

/** The barcode, stretched to the size of its box. Text it cannot hold gives nothing. */
export function barcodeSvg(text: string): string {
  const symbols = code128(text);
  if (!symbols) return "";
  let x = QUIET;
  let d = "";
  for (const s of symbols) {
    [...PATTERNS[s]].forEach((w, i) => {
      if (i % 2 === 0) d += `M${x} 0h${w}v10h-${w}z`;
      x += Number(w);
    });
  }
  const width = x + QUIET;
  return `<svg class="pp-barcode-svg" viewBox="0 0 ${width} 10" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Patient barcode"><path fill="#fff" d="M0 0h${width}v10H0z"/><path fill="#000" d="${d}"/></svg>`;
}
