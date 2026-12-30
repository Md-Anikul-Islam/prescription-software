let infoSeq = 0;

function escapeAttr(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** `bodyHtml` is trusted markup. Keep this outside a label so a click never toggles a field. */
export function infoTipHtml(label, bodyHtml) {
  const id = `info-tip-${++infoSeq}`;
  return `<span class="bind-info info-tip" data-info-tip>
      <button type="button" class="bind-info-btn" aria-expanded="false" aria-controls="${id}" aria-label="${escapeAttr(label)}">i</button>
      <span id="${id}" class="bind-info-pop" role="note" hidden>${bodyHtml}</span>
    </span>`;
}

/** `lede` and `helpHtml` may contain trusted markup. `actionsHtml` sits on the right of the title. */
export function pageHead(title, lede, helpHtml, actionsHtml = "") {
  return `<div class="bar page-head">
    <div>
      <div class="rel-title"><h2>${escapeHtml(title)}</h2>${helpHtml ? infoTipHtml(`How to use ${title}`, helpHtml) : ""}</div>
      ${lede ? `<p class="muted small">${lede}</p>` : ""}
    </div>
    ${actionsHtml || ""}
  </div>`;
}
