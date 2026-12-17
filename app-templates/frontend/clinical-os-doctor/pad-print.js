/**
 * Clinical OS — PadRender print bridge
 * Builds a schema-shaped prescription payload and prints via templates/print.
 */
(function (global) {
  const cache = { html: {}, locales: {}, css: null };

  function printRootHint() {
    if (global.CLINICAL_OS_PRINT_ROOT) return String(global.CLINICAL_OS_PRINT_ROOT);
    // From clinical-os-doctor → repo templates/ (dev file:// or static server)
    return "../../../templates";
  }

  function patientAppBase() {
    return String(
      global.CLINICAL_OS_PATIENT_URL ||
        document.querySelector('meta[name="clinical-os-patient"]')?.content ||
        "http://localhost:5175"
    ).replace(/\/$/, "");
  }

  function patientShareUrl(shareToken) {
    if (!shareToken) return "";
    return `${patientAppBase()}/?token=${encodeURIComponent(shareToken)}`;
  }

  async function loadAsset(relPath) {
    if (global.clinicalOSDesktop?.readPrintAsset) {
      return clinicalOSDesktop.readPrintAsset(relPath);
    }
    const base = printRootHint().replace(/\/$/, "");
    const url = `${base}/${relPath}`.replace(/\\/g, "/");
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load print asset ${relPath}`);
    return res.text();
  }

  async function loadJson(relPath) {
    const text = await loadAsset(relPath);
    return JSON.parse(text);
  }

  function normalizeLocale(locale) {
    const v = String(locale || "en").toLowerCase();
    if (v === "bn" || v === "both") return v;
    return "en";
  }

  function vitalsSummary(vitals) {
    if (!vitals || typeof vitals !== "object") return "";
    const bits = [];
    if (vitals.bp) bits.push(`BP ${vitals.bp}`);
    if (vitals.pulse) bits.push(`Pulse ${vitals.pulse}`);
    if (vitals.tempC != null && vitals.tempC !== "") bits.push(`Temp ${vitals.tempC}°C`);
    if (vitals.spo2 != null && vitals.spo2 !== "") bits.push(`SpO2 ${vitals.spo2}%`);
    return bits.join(" · ");
  }

  function investigationsFromCtx(ctx) {
    const out = [];
    const raw = ctx.investigations;
    if (Array.isArray(raw)) {
      raw.forEach((item) => {
        const s = String(item || "").trim();
        if (s) out.push(s);
      });
    } else if (raw) {
      String(raw)
        .split(/[\n,;]+/)
        .forEach((part) => {
          const s = part.trim();
          if (s) out.push(s);
        });
    }
    (ctx.labs || []).forEach((lab) => {
      const name = String(lab?.name || "").trim();
      if (!name) return;
      const value = String(lab?.value || "").trim();
      const unit = String(lab?.unit || "").trim();
      const flag = String(lab?.flag || "").trim();
      const line = value
        ? `${name}: ${value}${unit ? ` ${unit}` : ""}${flag ? ` (${flag})` : ""}`
        : name;
      if (!out.some((x) => x.toLowerCase() === line.toLowerCase() || x.toLowerCase() === name.toLowerCase())) {
        out.push(line);
      }
    });
    return out;
  }

  function buildPayload(ctx) {
    const {
      patient,
      meds,
      diagnosis,
      advice,
      adviceBn,
      complaint,
      clinicalHistory,
      onExamination,
      followUp,
      chamber,
      doctor,
      queueRow,
      rxMeta,
      paper,
      locale,
    } = ctx;

    const authoredOn = rxMeta?.authoredOn || new Date().toISOString();
    const verifyCode = rxMeta?.verifyCode || "";
    const shareToken = rxMeta?.shareToken || "";
    const shareUrl = patientShareUrl(shareToken);
    const verifyApi =
      verifyCode && global.CLINICAL_OS_API_URL
        ? `${String(global.CLINICAL_OS_API_URL).replace(/\/$/, "")}/prescriptions/verify/${verifyCode}`
        : "";
    const qrPayload = shareUrl || verifyApi || verifyCode;
    const paperSize = paper || chamber?.paperDefault || "a5";
    const accent = chamber?.padAccent || "#0b5f4b";
    const vitals = queueRow?.vitals || {};
    const investigations = investigationsFromCtx(ctx);

    return {
      meta: {
        templateId: "general",
        paper: paperSize === "a4" ? "a4" : "a5",
        locale: normalizeLocale(locale),
      },
      rx: {
        id: rxMeta?.id || `RX-${Date.now()}`,
        version: rxMeta?.version || 1,
        status: "signed",
        authoredOn,
        followUpDate: followUp || "",
        diagnosis: diagnosis || "",
        chiefComplaint: complaint || "",
        clinicalHistory: clinicalHistory || "",
        onExamination: onExamination || "",
        investigations,
        advice: advice || "",
        adviceBn: adviceBn || "",
        qrPayload,
        verifyUrl: shareUrl || verifyApi,
        shareUrl,
        shareToken,
        verifyCode,
      },
      prescriber: {
        name: doctor?.name || "Doctor",
        qualification: doctor?.qualification || "",
        bmdc: doctor?.bmdc || doctor?.bmdcNumber || "—",
        phone: doctor?.phone || "",
        signatureDataUrl: (function () {
          try {
            const raw = localStorage.getItem("cos.doctor.signature.v1");
            if (!raw) return "";
            const parsed = JSON.parse(raw);
            return parsed && parsed.dataUrl ? String(parsed.dataUrl) : "";
          } catch (_) {
            return "";
          }
        })(),
      },
      chamber: {
        name: chamber?.name || "Chamber",
        address: chamber?.address || "",
        phone: chamber?.phone || "",
        hours: chamber?.hours || "",
        logoUrl: chamber?.logoUrl || "",
        padAccent: accent,
        paperDefault: paperSize === "a4" ? "a4" : "a5",
      },
      patient: {
        id: patient?.id || "",
        displayId: (function shortId(raw) {
          const s = String(raw || "").trim();
          if (!s) return "";
          const hex = s.replace(/-/g, "");
          if (/^[0-9a-fA-F]{8,}$/.test(hex)) return hex.slice(0, 8).toLowerCase();
          if (s.length <= 10) return s;
          return s.slice(0, 4) + "…" + s.slice(-4);
        })(patient?.id),
        name: patient?.name || "",
        ageYears: patient?.ageYears,
        sex: patient?.sex || "",
        weightKg: patient?.weightKg,
        heightCm: patient?.heightCm,
        phone: patient?.phone || "",
        address: patient?.address || "",
        allergies: Array.isArray(patient?.allergies)
          ? patient.allergies.join(", ")
          : patient?.allergies || "",
      },
      visit: {
        serial: queueRow?.serial != null ? String(queueRow.serial) : "",
        fee: queueRow?.feeBdt ?? chamber?.fee ?? chamber?.feeBdt,
        vitals,
        vitalsSummary: vitalsSummary(vitals),
      },
      medications: (meds || []).map((m, i) => ({
        lineNo: i + 1,
        genericName: m.generic || "",
        brandName: m.brand || "",
        strength: m.strength || "",
        form: m.form || "",
        route: "Oral",
        dose: m.dose || "",
        frequency: m.frequency || "",
        duration: m.durationDays ? `${m.durationDays} days` : m.duration || "",
        quantity: "",
        instruction: m.instruction || "",
        instructionBn: m.instructionBn || "",
        prnMax: "",
        substitutionAllowed: true,
      })),
    };
  }

  async function ensureRenderer() {
    if (global.PadRender) return;
    const src = await loadAsset("print/shared/render.js");
    const s = document.createElement("script");
    s.text = src;
    document.head.appendChild(s);
    if (!global.PadRender) throw new Error("PadRender failed to load");
  }

  async function ensureCss() {
    if (cache.css) return cache.css;
    cache.css = await loadAsset("print/shared/pad.css");
    return cache.css;
  }

  async function ensureTemplate(tpl) {
    if (!cache.html[tpl]) {
      cache.html[tpl] = await loadAsset(`print/shared/${tpl}.body.html`);
    }
    return cache.html[tpl];
  }

  async function ensureLocale(locale) {
    const key = locale === "bn" ? "bn" : "en";
    if (!cache.locales[key]) {
      cache.locales[key] = await loadJson(`locales/${key}.json`);
    }
    return cache.locales[key].labels || cache.locales[key];
  }

  function ensureHost() {
    let host = document.getElementById("pad-print-host");
    if (host) return host;
    host = document.createElement("div");
    host.id = "pad-print-host";
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed;left:-10000px;top:0;width:148mm;background:#fff;z-index:-1;";
    host.dataset.paper = "a5";
    document.body.appendChild(host);

    if (!document.getElementById("pad-print-style")) {
      const style = document.createElement("style");
      style.id = "pad-print-style";
      style.textContent = `
        @media screen {
          #pad-print-host { visibility: hidden; }
        }
        @media print {
          body * { visibility: hidden !important; }
          #pad-print-host, #pad-print-host * { visibility: visible !important; }
          #pad-print-host {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            z-index: 9999 !important;
          }
          .app-header, .subhead, .toast, #toast-root, .wb-overlay { display: none !important; }
        }
      `;
      document.head.appendChild(style);
    }
    return host;
  }

  async function renderToHost(payload) {
    await ensureRenderer();
    const css = await ensureCss();
    if (!document.getElementById("pad-css-link")) {
      const tag = document.createElement("style");
      tag.id = "pad-css-link";
      tag.textContent = css;
      document.head.appendChild(tag);
    }

    const tpl = payload.meta?.templateId || "general";
    const locale = normalizeLocale(payload.meta?.locale || "en");
    const paper = payload.meta?.paper || "a5";
    const html = await ensureTemplate(tpl);
    const labelsEn = await ensureLocale("en");
    const labelsBn = locale === "both" || locale === "bn" ? await ensureLocale("bn") : null;
    const labels = locale === "bn" ? labelsBn : labelsEn;
    const host = ensureHost();
    host.dataset.paper = paper;
    host.style.width = paper === "a4" ? "210mm" : "148mm";
    PadRender.mount(host, html, payload, labels, {
      paper,
      locale,
      labelsBn: locale === "both" ? labelsBn : undefined,
    });
    const sheet = host.querySelector(".sheet");
    if (sheet) {
      sheet.classList.remove("a4", "a5");
      sheet.classList.add(paper);
      sheet.style.size = paper === "a4" ? "A4" : "A5";
    }
    return host;
  }

  async function print(ctx) {
    const payload = buildPayload(ctx);
    await renderToHost(payload);
    await new Promise((r) => setTimeout(r, 80));
    if (global.clinicalOSDesktop?.print) {
      await clinicalOSDesktop.print({ printBackground: true });
    } else {
      global.print();
    }
    return payload;
  }

  global.ClinicalOSPadPrint = {
    buildPayload,
    renderToHost,
    print,
    loadAsset,
    patientAppBase,
    patientShareUrl,
    normalizeLocale,
  };
})(window);
