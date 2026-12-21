/** Desktop assistant visit-fee POS. Hidden in the browser panel. */

function isElectronShell() {
  return !!window.clinicalOSDesktop;
}

function money(n) {
  return `৳${Number(n || 0).toLocaleString("en-BD")}`;
}

function receiptHtml(row) {
  const paid = new Date(row.paidAt);
  return `<!DOCTYPE html><html><head><meta charset="UTF-8" /><title>${row.invoiceNo}</title>
    <style>body{font-family:sans-serif;margin:16px} td{padding:6px 0;border-bottom:1px solid #ddd} table{width:100%}</style>
    </head><body>
    <h1>${row.chamber?.name || "Chamber"}</h1>
    <p>Visit fee invoice · ${row.invoiceNo}</p>
    <p>${row.doctor?.fullName || ""}</p>
    <table>
      <tr><td>Patient</td><td>${row.patient?.name || ""}</td></tr>
      <tr><td>Serial</td><td>${row.serial ?? "—"}</td></tr>
      <tr><td>Visit fee</td><td>${money(row.feeBdt)}</td></tr>
      <tr><td>Cash received</td><td>${money(row.tenderedBdt)}</td></tr>
      <tr><td>Change returned</td><td>${money(row.changeBdt)}</td></tr>
      <tr><td>Collected by</td><td>${row.collectedBy?.fullName || ""}</td></tr>
      <tr><td>Time</td><td>${paid.toLocaleString()}</td></tr>
    </table>
    </body></html>`;
}

function printReceipt(row) {
  const w = window.open("", "_blank", "noopener,noreferrer,width=420,height=640");
  if (!w) return;
  w.document.write(receiptHtml(row));
  w.document.close();
  w.focus();
  w.print();
}

export function mountAssistantAccounts({ api, getChamberId, getLocale, t }) {
  const card = document.getElementById("accounts-pos");
  if (!card) return { refresh: async () => {} };
  if (!isElectronShell()) {
    card.hidden = true;
    return { refresh: async () => {} };
  }

  const state = { desk: null, doctorId: "", picked: null };

  const els = {
    banner: document.getElementById("pos-banner"),
    doctor: document.getElementById("pos-doctor"),
    queue: document.getElementById("pos-queue"),
    fee: document.getElementById("pos-fee"),
    tendered: document.getElementById("pos-tendered"),
    change: document.getElementById("pos-change"),
    collect: document.getElementById("pos-collect"),
    close: document.getElementById("pos-close"),
    totals: document.getElementById("pos-totals"),
    patient: document.getElementById("pos-patient"),
  };

  function paintChange() {
    const fee = Number(els.fee?.value);
    const tendered = Number(els.tendered?.value);
    if (!els.change) return;
    if (!Number.isFinite(fee) || !Number.isFinite(tendered) || tendered < fee) {
      els.change.textContent = "—";
      return;
    }
    els.change.textContent = money(tendered - fee);
  }

  function pick(row) {
    state.picked = row;
    if (els.patient) els.patient.textContent = row ? `#${row.serial} · ${row.patient.name}` : t(getLocale(), "posPick");
    if (els.fee) els.fee.value = String(row?.feeBdt ?? 0);
    if (els.tendered) els.tendered.value = row && !row.paid ? String(row.feeBdt ?? 0) : "";
    if (els.collect) {
      els.collect.disabled = !state.desk?.canCollect || !row || row.paid;
      els.collect.textContent = row?.paid ? t(getLocale(), "posPaid") : t(getLocale(), "posCollect");
    }
    paintChange();
    renderQueue();
  }

  function renderQueue() {
    if (!els.queue || !state.desk) return;
    els.queue.innerHTML = state.desk.queue
      .map(
        (r) => `<tr class="${state.picked?.queueItemId === r.queueItemId ? "is-on" : ""}">
        <td>${r.serial}</td>
        <td>${r.patient.name}</td>
        <td>${money(r.feeBdt)}</td>
        <td>${r.paid ? r.invoiceNo : t(getLocale(), "posUnpaid")}</td>
        <td><button type="button" class="secondary" data-qid="${r.queueItemId}">${t(getLocale(), "posOpen")}</button></td>
      </tr>`,
      )
      .join("");
    els.queue.querySelectorAll("button[data-qid]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const row = state.desk.queue.find((q) => q.queueItemId === btn.dataset.qid);
        if (row) pick(row);
      });
    });
  }

  async function refresh() {
    const chamberId = getChamberId();
    if (!chamberId || !card) return;
    card.hidden = false;
    try {
      const settings = await api(`/visit-fees/settings?chamberId=${encodeURIComponent(chamberId)}`);
      const doctors = settings.doctors || [];
      if (els.doctor) {
        els.doctor.innerHTML = doctors
          .map((d) => `<option value="${d.doctorId}">${d.doctorName}</option>`)
          .join("");
        if (state.doctorId && doctors.some((d) => d.doctorId === state.doctorId)) {
          els.doctor.value = state.doctorId;
        } else if (doctors[0]) {
          state.doctorId = doctors[0].doctorId;
          els.doctor.value = state.doctorId;
        }
      }
      const q = new URLSearchParams({ chamberId });
      if (state.doctorId) q.set("doctorId", state.doctorId);
      state.desk = await api(`/visit-fees/desk?${q}`);
      const manager = state.desk.manager;
      if (els.banner) {
        if (state.desk.dayClosed) {
          els.banner.textContent = t(getLocale(), "posDayClosed");
        } else if (manager !== "ASSISTANT") {
          els.banner.textContent = t(getLocale(), "posDoctorCollects");
        } else {
          els.banner.textContent = t(getLocale(), "posAssistantCollects");
        }
      }
      if (els.totals) {
        els.totals.textContent = `${state.desk.totals.receiptCount} · ${money(state.desk.totals.feeTotalBdt)}`;
      }
      if (els.close) els.close.disabled = !!state.desk.dayClosed || manager !== "ASSISTANT";
      const keep = state.picked && state.desk.queue.find((r) => r.queueItemId === state.picked.queueItemId);
      pick(keep || state.desk.queue.find((r) => !r.paid) || state.desk.queue[0] || null);
    } catch (ex) {
      if (els.banner) els.banner.textContent = ex instanceof Error ? ex.message : "Accounts unavailable";
    }
  }

  els.fee?.addEventListener("input", paintChange);
  els.tendered?.addEventListener("input", paintChange);
  els.doctor?.addEventListener("change", () => {
    state.doctorId = els.doctor.value;
    void refresh();
  });
  els.collect?.addEventListener("click", async () => {
    const chamberId = getChamberId();
    if (!chamberId || !state.picked) return;
    try {
      const receipt = await api("/visit-fees/collect", {
        method: "POST",
        body: JSON.stringify({
          chamberId,
          queueItemId: state.picked.queueItemId,
          doctorId: state.doctorId || undefined,
          feeBdt: Number(els.fee.value),
          tenderedBdt: Number(els.tendered.value),
        }),
      });
      printReceipt(receipt);
      await refresh();
    } catch (ex) {
      alert(ex instanceof Error ? ex.message : "Could not collect fee");
    }
  });
  els.close?.addEventListener("click", async () => {
    const chamberId = getChamberId();
    if (!chamberId) return;
    if (!confirm(t(getLocale(), "posCloseConfirm"))) return;
    try {
      await api("/visit-fees/day-close", {
        method: "POST",
        body: JSON.stringify({ chamberId, doctorId: state.doctorId || undefined }),
      });
      await refresh();
    } catch (ex) {
      alert(ex instanceof Error ? ex.message : "Could not close day");
    }
  });

  return { refresh };
}
