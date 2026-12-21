import type { VisitFeeReceipt } from "./api";

function money(n: number) {
  return `৳${Number(n || 0).toLocaleString("en-BD")}`;
}

function esc(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function receiptHtml(row: VisitFeeReceipt): string {
  const paid = new Date(row.paidAt);
  const voided = row.status === "VOID";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(row.invoiceNo)}</title>
  <style>
    body { font-family: "Noto Sans", "Noto Sans Bengali", sans-serif; margin: 16px; color: #15241f; }
    h1 { font-size: 1.1rem; margin: 0 0 4px; }
    .muted { color: #5f7169; font-size: 0.85rem; }
    .void { color: #9b1c1c; font-weight: 700; letter-spacing: 0.08em; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    td { padding: 6px 0; border-bottom: 1px solid #dce6e1; }
    td:last-child { text-align: right; font-weight: 600; }
    .tot { font-size: 1.05rem; }
    @media print { body { margin: 8mm; } }
  </style>
</head>
<body>
  <h1>${esc(row.chamber.name)}</h1>
  <p class="muted">${esc(row.chamber.address || "")}${row.chamber.phone ? " · " + esc(row.chamber.phone) : ""}</p>
  <p><strong>Visit fee invoice</strong> · ${esc(row.invoiceNo)}</p>
  ${voided ? `<p class="void">VOID${row.voidReason ? " · " + esc(row.voidReason) : ""}</p>` : ""}
  <p class="muted">${esc(row.doctor.fullName)}${row.doctor.bmdcNumber ? " · BMDC " + esc(row.doctor.bmdcNumber) : ""}</p>
  <table>
    <tr><td>Patient</td><td>${esc(row.patient.name)}</td></tr>
    <tr><td>Phone</td><td>${esc(row.patient.phone || "—")}</td></tr>
    <tr><td>Serial</td><td>${row.serial ?? "—"}</td></tr>
    <tr><td>Visit date</td><td>${esc(row.visitDate)}</td></tr>
    <tr><td>Visit fee</td><td>${money(row.feeBdt)}</td></tr>
    <tr><td>Cash received</td><td>${money(row.tenderedBdt)}</td></tr>
    <tr class="tot"><td>Change returned</td><td>${money(row.changeBdt)}</td></tr>
    <tr><td>Collected by</td><td>${esc(row.collectedBy.fullName)}</td></tr>
    <tr><td>Time</td><td>${esc(paid.toLocaleString())}</td></tr>
  </table>
  <p class="muted">${voided ? "This invoice was voided and is not a valid receipt." : "Keep this invoice for your records."}</p>
</body>
</html>`;
}

export async function printVisitFeeReceipt(row: VisitFeeReceipt): Promise<void> {
  const html = receiptHtml(row);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:420px;height:640px;border:0;opacity:0;pointer-events:none";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    throw new Error("Could not open invoice print view");
  }
  doc.open();
  doc.write(html);
  doc.close();
  await new Promise((r) => setTimeout(r, 150));
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  window.setTimeout(() => frame.remove(), 1500);
}
