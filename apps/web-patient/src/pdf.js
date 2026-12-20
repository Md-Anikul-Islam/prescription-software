import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";
import { formatDuration, formatFrequency } from "./frequency.js";
import { paperSize } from "./rx-view.js";

function fileName(rx) {
  const safeName = String(rx.patient?.name || "prescription")
    .replace(/[^\w\-]+/g, "_")
    .slice(0, 40);
  const stamp = (rx.signedAt || new Date().toISOString()).slice(0, 10);
  return `ClinicalOS-Rx-${safeName}-${stamp}.pdf`;
}

function addCanvasPages(doc, canvas, margin) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const usableW = pageW - margin * 2;
  const usableH = pageH - margin * 2;
  const imgW = usableW;
  const imgH = (canvas.height * imgW) / canvas.width;
  const img = canvas.toDataURL("image/png");
  let heightLeft = imgH;
  let offset = 0;

  doc.addImage(img, "PNG", margin, margin, imgW, imgH);
  heightLeft -= usableH;

  while (heightLeft > 1) {
    offset += usableH;
    doc.addPage();
    doc.addImage(img, "PNG", margin, margin - offset, imgW, imgH);
    heightLeft -= usableH;
  }
}

/**
 * Download the same prescription sheet the patient sees, including Bangla text.
 * Falls back to a text PDF if the sheet capture is unavailable.
 */
export async function downloadPrescriptionPdf(rx, sheetEl) {
  const paper = paperSize(rx);
  if (sheetEl) {
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      const canvas = await html2canvas(sheetEl, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
      });
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: paper });
      addCanvasPages(doc, canvas, 6);
      doc.save(fileName(rx));
      return;
    } catch {
      // Fall through to the text PDF so download still works.
    }
  }
  downloadTextPdf(rx, paper);
}

function downloadTextPdf(rx, paper) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: paper });
  const margin = 12;
  const pageW = doc.internal.pageSize.getWidth();
  let y = margin;

  const line = (text, opts = {}) => {
    const fontSize = opts.size || 10;
    doc.setFont("helvetica", opts.bold ? "bold" : "normal");
    doc.setFontSize(fontSize);
    const maxW = pageW - margin * 2;
    const lines = doc.splitTextToSize(String(text ?? ""), maxW);
    doc.text(lines, opts.x ?? margin, y);
    y += lines.length * (fontSize * 0.4 + 1.2) + (opts.gap || 1);
  };

  const chamber = rx.chamber?.name || "Clinical OS";
  line(chamber, { size: 14, bold: true, gap: 2 });
  if (rx.chamber?.address) line(rx.chamber.address, { size: 8, gap: 1 });
  if (rx.chamber?.phone) line(rx.chamber.phone, { size: 8, gap: 1 });
  line(
    `${rx.doctor?.fullName || "Doctor"}${rx.doctor?.bmdcNumber ? ` · BMDC ${rx.doctor.bmdcNumber}` : ""}`,
    { size: 9, bold: true, gap: 3 }
  );

  doc.setDrawColor(180);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  line(`Patient: ${rx.patient?.name || "—"}`, { size: 11, bold: true });
  line(
    [
      rx.patient?.ageYears != null ? `${rx.patient.ageYears} yrs` : null,
      rx.patient?.sex || null,
      rx.patient?.phone || null,
    ]
      .filter(Boolean)
      .join(" · ") || "—",
    { size: 9, gap: 2 }
  );

  if (rx.chiefComplaint) line(`Chief complaint: ${rx.chiefComplaint}`, { size: 9, gap: 1 });
  if (rx.diagnosis) line(`Diagnosis: ${rx.diagnosis}`, { size: 9, gap: 2 });

  line("Rx", { size: 12, bold: true, gap: 2 });
  (rx.lines || []).forEach((l, i) => {
    line(`${i + 1}. ${l.brand || "Medicine"} ${l.strength || ""}`, { size: 10, bold: true });
    if (l.generic) line(`   ${l.generic}`, { size: 8 });
    const sig = [l.dose, formatFrequency(l.frequency, "en"), formatDuration(l.duration, "en")]
      .filter(Boolean)
      .join(" · ");
    if (sig) line(`   ${sig}`, { size: 9 });
    if (l.instructions) line(`   ${l.instructions}`, { size: 8, gap: 2 });
    else y += 1;
  });

  if (rx.advice) {
    y += 2;
    line(`Advice: ${rx.advice}`, { size: 9, gap: 2 });
  }
  if (rx.followUpDate) line(`Follow-up: ${rx.followUpDate}`, { size: 9, gap: 2 });

  y += 3;
  doc.setDrawColor(180);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  const signed = rx.signedAt ? new Date(rx.signedAt).toLocaleString() : "";
  line(`Signed ${signed} · v${rx.version || 1}`, { size: 8 });
  if (rx.verifyCode) {
    line(`Pharmacy verify code: ${rx.verifyCode}`, { size: 10, bold: true, gap: 1 });
  }

  doc.save(fileName(rx));
}
