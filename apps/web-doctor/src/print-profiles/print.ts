import { renderSheet, type SheetData } from "./render";
import type { PrintProfileConfig } from "./types";

const HOST_ID = "pp-print-host";

function ensureHost(): HTMLElement {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
  }
  let style = document.getElementById(`${HOST_ID}-style`) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = `${HOST_ID}-style`;
    document.head.appendChild(style);
  }
  return host;
}

async function waitForImages(host: HTMLElement, ms = 1500) {
  const pending = [...host.querySelectorAll("img")].filter((i) => !i.complete);
  if (!pending.length) return;
  await Promise.race([
    Promise.all(pending.map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }))),
    new Promise((r) => setTimeout(r, ms)),
  ]);
}

/** Prints one sheet with a print profile. Same renderer as the live preview. */
export async function printWithProfile(cfg: PrintProfileConfig, data: SheetData): Promise<void> {
  window.dispatchEvent(new Event("cos:stop-dictation"));
  const { html, css, widthMm, heightMm } = renderSheet(cfg, data);
  const host = ensureHost();
  host.innerHTML = html;
  const style = document.getElementById(`${HOST_ID}-style`) as HTMLStyleElement;
  // Margins live inside the sheet, so the page box itself has none.
  style.textContent = `
    ${css}
    @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
    @media screen { #${HOST_ID} { position: fixed; left: -10000px; top: 0; visibility: hidden; } }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
      body > *:not(#${HOST_ID}) { display: none !important; }
      #${HOST_ID} { display: block !important; position: static !important; visibility: visible !important;
        -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      #${HOST_ID} .pp-sheet { height: ${heightMm}mm; min-height: 0 !important; overflow: hidden; }
    }
  `;
  await waitForImages(host);
  // Fonts picked in the profile (e.g. a Bangla font) load with the sheet; don't print the fallback.
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]);
  try {
    if (window.clinicalOSDesktop?.print) await window.clinicalOSDesktop.print({ printBackground: true });
    else window.print();
  } finally {
    // Leave nothing behind for the classic pad's print rules.
    host.innerHTML = "";
    style.textContent = "";
  }
}
