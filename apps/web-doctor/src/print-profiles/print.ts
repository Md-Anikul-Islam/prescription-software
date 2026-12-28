import { pageSizeMm } from "./defaults";
import { layoutPages } from "./pages";
import { renderSheet, type RenderOptions, type SheetData } from "./render";
import type { PrintProfileConfig } from "./types";
import { sidesMm } from "./units";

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

/**
 * Page rules for the sheet. A prescription is one sheet per page (pages.ts),
 * with the margins inside.
 * A certificate may be longer: its margins go to the page box, so the second
 * page has them too.
 */
function pageCss(cfg: PrintProfileConfig, flows: boolean): string {
  const [w, h] = pageSizeMm(cfg.page);
  if (!flows) return `@page { size: ${w}mm ${h}mm; margin: 0; } @media print { #${HOST_ID} .pp-sheet { height: ${h}mm; min-height: 0 !important; overflow: hidden; } #${HOST_ID} .pp-sheet + .pp-sheet { break-before: page; } }`;
  const m = sidesMm(cfg.page.margin, w, h);
  return `@page { size: ${w}mm ${h}mm; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; }
    @media print {
      #${HOST_ID} .pp-sheet { width: auto !important; min-height: 0 !important; padding: 0 !important; }
      #${HOST_ID} .pp-inner { min-height: ${(h - m.top - m.bottom - 1).toFixed(2)}mm !important; }
    }`;
}

/** Prints one sheet with a print profile. Same renderer as the live preview. */
export async function printWithProfile(cfg: PrintProfileConfig, data: SheetData, opts: Pick<RenderOptions, "certificate"> = {}): Promise<void> {
  window.dispatchEvent(new Event("cos:stop-dictation"));
  const { html, css, heightMm } = renderSheet(cfg, data, { certificate: opts.certificate });
  const host = ensureHost();
  host.innerHTML = html;
  const style = document.getElementById(`${HOST_ID}-style`) as HTMLStyleElement;
  style.textContent = `
    ${css}
    ${pageCss(cfg, !!opts.certificate)}
    @media screen { #${HOST_ID} { position: fixed; left: -10000px; top: 0; visibility: hidden; } }
    @media print {
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
      body > *:not(#${HOST_ID}) { display: none !important; }
      #${HOST_ID} { display: block !important; position: static !important; visibility: visible !important;
        -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  `;
  await waitForImages(host);
  // Fonts picked in the profile (e.g. a Bangla font) load with the sheet; don't print the fallback.
  await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 1500))]);
  if (!opts.certificate) {
    layoutPages(host, heightMm);
    // The header's pictures, once more for each further page.
    await waitForImages(host);
  }
  try {
    if (window.clinicalOSDesktop?.print) await window.clinicalOSDesktop.print({ printBackground: true });
    else window.print();
  } finally {
    // Leave nothing behind for the classic pad's print rules.
    host.innerHTML = "";
    style.textContent = "";
  }
}
