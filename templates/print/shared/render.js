/**
 * Unbound template renderer — vanilla JS, zero dependencies.
 * Swap this for Handlebars/Liquid/React later; placeholders stay the same.
 *
 * Usage:
 *   const html = PadRender.render(templateHtml, data, labels, options)
 *   PadRender.mount(element, templateHtml, data, labels, options)
 *
 * Locale: "en" | "bn" | "both" (bilingual — no hide-en/hide-bn; dual advice/instructions)
 */
(function (global) {
  const get = (obj, path) => {
    if (!path) return undefined;
    return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  };

  const escapeHtml = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const normalizeLocale = (locale) => {
    const v = String(locale || "en").toLowerCase();
    if (v === "bn" || v === "both") return v;
    return "en";
  };

  const formatDate = (iso, locale) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return escapeHtml(iso);
    try {
      const primary = locale === "bn" ? "bn-BD" : "en-GB";
      const primaryStr = new Intl.DateTimeFormat(primary, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
      if (locale !== "both") return primaryStr;
      const bnStr = new Intl.DateTimeFormat("bn-BD", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
      return primaryStr === bnStr ? primaryStr : `${primaryStr} / ${bnStr}`;
    } catch {
      return d.toLocaleString();
    }
  };

  const formatDateOnly = (iso, locale) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      const s = String(iso);
      return escapeHtml(s.length >= 10 ? s.slice(0, 10) : s);
    }
    try {
      const primary = locale === "bn" ? "bn-BD" : "en-GB";
      return new Intl.DateTimeFormat(primary, {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);
    } catch {
      return d.toLocaleDateString();
    }
  };

  const isBlank = (val) => {
    if (val == null) return true;
    if (Array.isArray(val)) return val.length === 0 || val.every((x) => isBlank(x));
    if (typeof val === "object") {
      return Object.values(val).every((x) => isBlank(x));
    }
    return String(val).trim() === "";
  };

  const sexLabel = (sex, labels) => labels[sex] || sex || "";

  /** Compact pad ID — UUID → first 8 hex chars (e.g. 51107fd5). */
  const shortPatientId = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return "";
    const hex = s.replace(/-/g, "");
    if (/^[0-9a-fA-F]{8,}$/.test(hex)) return hex.slice(0, 8).toLowerCase();
    if (s.length <= 10) return s;
    return `${s.slice(0, 4)}…${s.slice(-4)}`;
  };

  function mergeBilingualLabels(enLabels, bnLabels) {
    const en = enLabels || {};
    const bn = bnLabels || {};
    const keys = new Set([...Object.keys(en), ...Object.keys(bn)]);
    const out = {};
    keys.forEach((k) => {
      const a = en[k];
      const b = bn[k];
      if (a && b && a !== b) out[k] = `${a} / ${b}`;
      else out[k] = a || b || k;
    });
    return out;
  }

  function medInstructionHtml(m, locale) {
    let instrBlock = "";
    if (locale === "both") {
      const en = m.instruction || "";
      const bn = m.instructionBn || "";
      if (en) instrBlock += `<div class="med-sig i18n-en-only">${escapeHtml(en)}</div>`;
      if (bn && bn !== en) {
        instrBlock += `<div class="med-bn i18n-bn-only">${escapeHtml(bn)}</div>`;
      } else if (!en && bn) {
        instrBlock += `<div class="med-bn i18n-bn-only">${escapeHtml(bn)}</div>`;
      }
    } else {
      const instr =
        locale === "bn"
          ? m.instructionBn || m.instruction || ""
          : m.instruction || m.instructionBn || "";
      if (instr) instrBlock += `<div class="med-sig">${escapeHtml(instr)}</div>`;
      if (locale === "en" && m.instructionBn && m.instructionBn !== m.instruction) {
        instrBlock += `<span class="med-bn i18n-bn-only">${escapeHtml(m.instructionBn)}</span>`;
      }
    }
    return instrBlock;
  }

  function medTitle(m) {
    const brand = m.brandName ? escapeHtml(m.brandName) : "";
    const generic = escapeHtml(m.genericName || "");
    const strength = escapeHtml(m.strength || "");
    const form = escapeHtml(m.form || "");
    const name = brand || generic;
    const bits = [form, name, strength].filter(Boolean);
    // Alternate brands follow the name: "Tab Napa 500 mg / Tab. Ace 500 mg".
    const alts = (m.alternates || []).map((a) => escapeHtml(a));
    return [bits.join(" "), ...alts].join(" / ");
  }

  /** The joiner that ends the first dose row when later doses follow: ", এরপর,". */
  function medThen(m, hasSig) {
    const then = String(m.then || "").trim();
    if (!m.steps || !m.steps.length || !then) return "";
    return `${hasSig ? ", " : ""}${escapeHtml(then)},`;
  }

  /** Later doses, one row each: a step's own medicine (bold), or a dose. */
  function medStepsHtml(m) {
    return (m.steps || [])
      .map((r) =>
        r.kind === "med"
          ? `<div class="med-name med-step">${escapeHtml(r.text)}</div>`
          : `<div class="med-sig med-step">${escapeHtml(r.text)}</div>`
      )
      .join("");
  }

  function medRows(meds, labels, locale) {
    return (meds || [])
      .map((m) => {
        const instrBlock = medInstructionHtml(m, locale);
        return `<tr>
          <td>${escapeHtml(m.lineNo)}</td>
          <td>
            <div class="med-name">${escapeHtml(m.genericName)} ${escapeHtml(m.strength)}</div>
            <div class="med-brand">${escapeHtml(m.form)}${m.brandName ? " · " + escapeHtml(m.brandName) : ""}${(m.alternates || []).map((a) => " / " + escapeHtml(a)).join("")}</div>
            <div class="med-sig">${escapeHtml(m.dose)} · ${escapeHtml(m.frequency)} · ${escapeHtml(m.duration)}${m.route ? " · " + escapeHtml(m.route) : ""}${medThen(m, !!(m.dose || m.frequency || m.duration || m.route))}</div>
            ${instrBlock}
            ${medStepsHtml(m)}
            ${m.prnMax ? `<div class="med-sig muted">${escapeHtml(m.prnMax)}</div>` : ""}
          </td>
          <td>${escapeHtml(m.quantity || "")}</td>
        </tr>`;
      })
      .join("");
  }

  function medListItems(meds, locale) {
    return (meds || [])
      .map((m) => {
        const freq = escapeHtml(m.frequency || m.dose || "");
        const dose = m.dose && m.frequency && m.dose !== m.frequency ? escapeHtml(m.dose) : "";
        const duration = escapeHtml(m.duration || "");
        let instr = "";
        if (locale === "both") {
          const en = m.instruction || "";
          const bn = m.instructionBn || "";
          if (en) instr += `<span class="med-instr i18n-en-only">${escapeHtml(en)}</span>`;
          if (bn && bn !== en) instr += `<span class="med-instr i18n-bn-only">${escapeHtml(bn)}</span>`;
          else if (!en && bn) instr += `<span class="med-instr i18n-bn-only">${escapeHtml(bn)}</span>`;
        } else {
          const text =
            locale === "bn"
              ? m.instructionBn || m.instruction || ""
              : m.instruction || m.instructionBn || "";
          if (text) instr = `<span class="med-instr">${escapeHtml(text)}</span>`;
        }
        const subtitle =
          m.brandName && m.genericName
            ? `<div class="med-brand muted small">${escapeHtml(m.genericName)}</div>`
            : "";
        const thenText = medThen(m, !!(dose || freq || duration || instr));
        return `<li>
          <div>
            <div class="med-name">${medTitle(m)}</div>
            ${subtitle}
            <div class="med-sig-row">
              ${dose ? `<span class="med-dose">${dose}</span>` : ""}
              ${freq ? `<span class="med-freq">${freq}</span>` : ""}
              ${duration ? `<span class="med-duration">${duration}</span>` : ""}
              ${instr}${thenText ? `<span class="med-then">${thenText}</span>` : ""}
            </div>
            ${medStepsHtml(m)}
          </div>
        </li>`;
      })
      .join("");
  }

  function applyAccent(root, data) {
    const accent = get(data, "chamber.padAccent");
    if (accent) root.style.setProperty("--pad-accent", accent);
  }

  function qrMarkup(payload) {
    if (!payload) {
      return `<div class="qr-fallback" style="width:68px;height:68px;font-size:8px;line-height:1.2;display:flex;align-items:center;justify-content:center;text-align:center;padding:4px;border:1px solid #ccc;background:#fafafa">No share link</div>`;
    }
    const safe = encodeURIComponent(payload);
    const short = escapeHtml(payload.length > 48 ? payload.slice(0, 45) + "…" : payload);
    // Online QR image; onerror → offline text fallback (URL still in title).
    return `<img src="https://api.qrserver.com/v1/create-qr-code/?size=136x136&amp;margin=8&amp;data=${safe}" width="68" height="68" alt="QR" title="${escapeHtml(payload)}" onerror="this.style.display='none';this.nextElementSibling&&(this.nextElementSibling.hidden=false)" /><div class="qr-fallback" hidden style="width:68px;height:68px;font-size:7px;line-height:1.2;word-break:break-all;padding:4px;border:1px solid #ccc;background:#fafafa">${short}</div>`;
  }

  function defaultPadLayout() {
    return {
      version: 1,
      header: {
        columns: 2,
        slots: [
          { id: "h-name", column: 0, kind: "bound", bind: "prescriber.name", visible: true },
          { id: "h-qual", column: 0, kind: "bound", bind: "prescriber.qualification", visible: true },
          { id: "h-bmdc", column: 0, kind: "bound", bind: "prescriber.bmdc", visible: true },
          { id: "h-phone", column: 0, kind: "bound", bind: "prescriber.phone", visible: true },
          { id: "h-chamber", column: 1, kind: "bound", bind: "chamber.name", visible: true },
          { id: "h-addr", column: 1, kind: "bound", bind: "chamber.address", visible: true },
          { id: "h-verify", column: 1, kind: "bound", bind: "rx.verifyCode", visible: true },
        ],
      },
      patientStrip: {
        fields: { name: true, id: true, age: true, sex: true, weight: true, date: true },
      },
      body: {
        leftRatio: 0.34,
        leftBlocks: [
          "chiefComplaint",
          "history",
          "onExamination",
          "diagnosis",
          "investigation",
        ],
        rightBlocks: ["advice", "followUp"],
      },
      footer: {
        columns: 2,
        slots: [
          { id: "f-chamber", column: 0, kind: "bound", bind: "chamber.name", visible: true },
          { id: "f-addr", column: 0, kind: "bound", bind: "chamber.address", visible: true },
          { id: "f-phone", column: 0, kind: "bound", bind: "chamber.phone", visible: true },
          { id: "f-hours", column: 0, kind: "bound", bind: "chamber.hours", visible: true },
          { id: "f-rxid", column: 0, kind: "bound", bind: "rx.id", visible: true },
          { id: "f-qr", column: 0, kind: "bound", bind: "qr", visible: true },
          { id: "f-sig", column: 1, kind: "bound", bind: "signature", visible: true },
        ],
      },
    };
  }

  /** Footer: 3-col → chamber | QR | signature; 2-col → chamber+QR | signature. */
  function arrangeFooterSlots(slots, cols) {
    const list = Array.isArray(slots) ? slots : [];
    return list.map((s) => {
      if (!s) return s;
      if (s.bind === "qr") return Object.assign({}, s, { column: cols === 3 ? 1 : 0 });
      if (s.bind === "signature") return Object.assign({}, s, { column: cols === 3 ? 2 : 1 });
      let col = Number(s.column) || 0;
      if (cols === 3 && col === 1) col = 0;
      if (cols === 2 && col > 1) col = 0;
      return Object.assign({}, s, { column: Math.min(cols - 1, Math.max(0, col)) });
    });
  }

  function fillZoneSlots(zoneEl, layoutPart, root, zoneKind) {
    if (!zoneEl || !layoutPart) return;
    const cols = Number(layoutPart.columns) === 3 ? 3 : 2;
    zoneEl.classList.toggle("cols-3", cols === 3);
    zoneEl.classList.toggle("cols-2", cols !== 3);
    zoneEl.querySelectorAll("[data-pad-col]").forEach((col) => {
      const idx = Number(col.getAttribute("data-pad-col"));
      col.innerHTML = "";
      col.hidden = idx >= cols;
    });
    const slots =
      zoneKind === "footer" ? arrangeFooterSlots(layoutPart.slots || [], cols) : layoutPart.slots || [];
    slots.forEach((slot) => {
      if (!slot || slot.visible === false) return;
      const colIdx = Math.min(cols - 1, Math.max(0, Number(slot.column) || 0));
      const col = zoneEl.querySelector(`[data-pad-col="${colIdx}"]`);
      if (!col) return;
      if (slot.kind === "custom") {
        const div = document.createElement("div");
        div.className = "pad-custom-line small";
        div.textContent = String(slot.text || "");
        col.appendChild(div);
        return;
      }
      const tpl = root.querySelector(`template[data-slot-bind="${slot.bind}"]`);
      if (!tpl) return;
      col.appendChild(tpl.content.cloneNode(true));
    });
  }

  function applyPadLayout(root, layoutIn) {
    const layout = layoutIn && typeof layoutIn === "object" ? layoutIn : defaultPadLayout();
    fillZoneSlots(
      root.querySelector("[data-pad-header]"),
      layout.header || defaultPadLayout().header,
      root,
      "header"
    );
    fillZoneSlots(
      root.querySelector("[data-pad-footer]"),
      layout.footer || defaultPadLayout().footer,
      root,
      "footer"
    );

    const fields = (layout.patientStrip && layout.patientStrip.fields) || {};
    root.querySelectorAll("[data-strip-field]").forEach((el) => {
      const key = el.getAttribute("data-strip-field");
      const on = fields[key] !== false;
      el.classList.toggle("is-layout-hidden", !on);
      if (!on) el.setAttribute("hidden", "");
      else el.removeAttribute("hidden");
    });

    const body = layout.body || defaultPadLayout().body;
    const ratio = Math.min(0.45, Math.max(0.25, Number(body.leftRatio) || 0.34));
    const padBody = root.querySelector("[data-pad-body]");
    if (padBody) {
      padBody.style.setProperty("--pad-left-ratio", String(ratio));
    }

    const leftHost = root.querySelector("[data-pad-left]");
    const rightHost = root.querySelector("[data-pad-right-blocks]");
    if (leftHost && rightHost) {
      const leftIds = Array.isArray(body.leftBlocks) ? body.leftBlocks : [];
      const rightIds = Array.isArray(body.rightBlocks) ? body.rightBlocks : [];
      leftIds.forEach((id) => {
        const el = root.querySelector(`[data-pad-block="${id}"]`);
        if (!el) return;
        el.hidden = false;
        leftHost.appendChild(el);
      });
      rightIds.forEach((id) => {
        const el = root.querySelector(`[data-pad-block="${id}"]`);
        if (!el) return;
        el.hidden = false;
        rightHost.appendChild(el);
      });
    }
  }

  function fill(root, data, labels, options) {
    const locale = normalizeLocale(options.locale || get(data, "meta.locale") || "en");
    const paper = options.paper || get(data, "meta.paper") || "a5";
    const resolvedLabels =
      locale === "both" && options.labelsBn
        ? mergeBilingualLabels(labels, options.labelsBn)
        : labels;

    root.classList.remove("a4", "a5", "hide-bn", "hide-en", "locale-both", "locale-en", "locale-bn");
    root.classList.add(paper);
    root.classList.add(`locale-${locale}`);
    if (locale === "bn") root.classList.add("hide-en");
    else if (locale === "en") root.classList.add("hide-bn");
    // "both" → neither hide class
    applyAccent(root, data);

    applyPadLayout(root, get(data, "meta.padLayout") || options.padLayout);

    root.querySelectorAll("[data-text]").forEach((el) => {
      const path = el.getAttribute("data-text");
      let val = get(data, path);
      if (path === "rx.authoredOn") val = formatDate(val, locale);
      if (path === "patient.sex") val = sexLabel(val, resolvedLabels);
      if (path === "patient.allergies" && !val) val = resolvedLabels.no_allergy;
      if (path === "patient.displayId") {
        val = val || shortPatientId(get(data, "patient.id"));
      }
      el.textContent = val == null ? "" : String(val);
    });

    root.querySelectorAll("[data-date]").forEach((el) => {
      const path = el.getAttribute("data-date");
      el.textContent = formatDateOnly(get(data, path), locale);
    });

    root.querySelectorAll("[data-label]").forEach((el) => {
      const key = el.getAttribute("data-label");
      el.textContent = resolvedLabels[key] || key;
    });

    root.querySelectorAll("[data-attr]").forEach((el) => {
      const spec = el.getAttribute("data-attr"); // e.g. href:rx.verifyUrl
      const [attr, path] = spec.split(":");
      const val = get(data, path);
      if (val != null) el.setAttribute(attr, String(val));
    });

    root.querySelectorAll("[data-logo]").forEach((el) => {
      const path = el.getAttribute("data-logo");
      const url = get(data, path);
      if (url) {
        el.setAttribute("src", String(url));
        el.hidden = false;
      } else {
        el.removeAttribute("src");
        el.hidden = true;
      }
    });

    const medBody = root.querySelector("[data-meds]");
    if (medBody) medBody.innerHTML = medRows(data.medications, resolvedLabels, locale);

    const medList = root.querySelector("[data-meds-list]");
    if (medList) medList.innerHTML = medListItems(data.medications, locale);

    const invEl = root.querySelector("[data-investigations]");
    if (invEl) {
      const raw = get(data, "rx.investigations");
      const items = Array.isArray(raw)
        ? raw.map((x) => String(x || "").trim()).filter(Boolean)
        : String(raw || "")
            .split(/[\n,;]+/)
            .map((x) => x.trim())
            .filter(Boolean);
      invEl.innerHTML = items.map((x) => `<li>${escapeHtml(x)}</li>`).join("");
    }

    root.querySelectorAll("[data-advice]").forEach((adviceEl) => {
      // Single lifestyle advice field (medicine how-to lives on Rx lines).
      // Legacy adviceBn is only a fallback for older prescriptions.
      const advice =
        get(data, "rx.advice") || get(data, "rx.adviceBn") || "";
      adviceEl.textContent = advice;
    });

    root.querySelectorAll("[data-collapse-empty]").forEach((el) => {
      if (el.classList.contains("is-layout-hidden")) return;
      const spec = el.getAttribute("data-collapse-empty") || "";
      const paths = spec.split("|").map((p) => p.trim()).filter(Boolean);
      const empty = !paths.length || paths.every((p) => isBlank(get(data, p)));
      el.classList.toggle("is-empty", empty);
      if (empty) el.setAttribute("hidden", "");
      else el.removeAttribute("hidden");
    });

    root.querySelectorAll("[data-qr]").forEach((qr) => {
      const payload = get(data, "rx.qrPayload") || get(data, "rx.verifyUrl") || "";
      qr.setAttribute("title", payload);
      qr.innerHTML = qrMarkup(payload);
    });
  }

  function mount(host, templateHtml, data, labels, options = {}) {
    host.innerHTML = templateHtml;
    const root = host.querySelector(".sheet") || host.firstElementChild;
    fill(root, data, labels, options);
    return root;
  }

  global.PadRender = {
    mount,
    fill,
    get,
    escapeHtml,
    medRows,
    mergeBilingualLabels,
    normalizeLocale,
  };
})(typeof window !== "undefined" ? window : globalThis);
