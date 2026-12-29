/** Pharma bind spotlights: one card per ad, each with its own image and doctors. */

const fieldsOf = (s) => ({
  // Only assigned doctors see a spotlight; an old one for everybody stays off.
  enabled: s.enabled === true && s.targetMode !== "all",
  eyebrow: String(s.eyebrow || "").trim(),
  title: String(s.title || "").trim(),
  caption: String(s.caption || "").trim(),
  linkUrl: String(s.linkUrl || "").trim(),
  targetMode: "selected",
  doctorIds: s.targetMode === "all" ? [] : [...(s.doctorIds || [])],
});

const toSpot = (s) => ({ id: s.id || "", ...fieldsOf(s), imageUrl: s.imageUrl || "" });

const LEGACY = {
  enabled: "sponsorEnabled",
  eyebrow: "sponsorEyebrow",
  title: "sponsorTitle",
  caption: "sponsorCaption",
  linkUrl: "sponsorLinkUrl",
  targetMode: "sponsorTargetMode",
  doctorIds: "sponsorDoctorIds",
};
const supportsMany = (c) => Array.isArray(c.spotlights);

/** Spotlights in an /org/controls answer, including from a server that has only one. */
export function spotlightsOf(c) {
  if (supportsMany(c)) return c.spotlights.map(toSpot);
  const one = { id: "legacy", imageUrl: c.sponsorImageUrl };
  for (const [k, old] of Object.entries(LEGACY)) one[k] = c[old];
  return [toSpot(one)];
}

function spotlightApi({ api, apiUpload }, c) {
  const put = (path, body) => api(path, { method: "PUT", body: JSON.stringify(body) });
  const form = (file) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    return fd;
  };
  if (!supportsMany(c)) {
    const state = { ...c };
    return {
      many: false,
      setMaster: async () => {},
      update: async (_id, body) => {
        const old = Object.fromEntries(Object.entries(body).map(([k, v]) => [LEGACY[k], v]));
        await put("/org/controls", old);
        Object.assign(state, old);
        return spotlightsOf(state)[0];
      },
      upload: async (_id, file) => {
        state.sponsorImageUrl = (await apiUpload("/org/controls/sponsor-image", form(file)))?.sponsorImageUrl || "";
        return state.sponsorImageUrl;
      },
      clear: async () => {
        await api("/org/controls/sponsor-image", { method: "DELETE" });
        Object.assign(state, { sponsorImageUrl: "", sponsorEnabled: false });
      },
    };
  }
  const path = (id) => `/org/spotlights/${encodeURIComponent(id)}`;
  return {
    many: true,
    setMaster: (on) => put("/org/controls", { spotlightsEnabled: on }),
    create: (body) => api("/org/spotlights", { method: "POST", body: JSON.stringify(body) }).then(toSpot),
    update: (id, body) => put(path(id), body).then(toSpot),
    remove: (id) => api(path(id), { method: "DELETE" }),
    upload: async (id, file) => (await apiUpload(`${path(id)}/image`, form(file)))?.imageUrl || "",
    clear: (id) => api(`${path(id)}/image`, { method: "DELETE" }),
  };
}

/** Only http(s) links open in the desktop app. */
function linkOk(link) {
  if (!link) return true;
  if (!/^https?:\/\/[^\s/?#]+\S*$/i.test(link)) return false;
  try {
    return Boolean(new URL(link).hostname);
  } catch {
    return false;
  }
}

const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (all, k) => (k in values ? String(values[k]) : all));

export function spotlightSectionHtml(h, c) {
  const { t, escHtml: esc } = h;
  const many = supportsMany(c);
  return `<form id="pharma-spotlight-form" class="bind-shell" novalidate>
      <div class="bind-panel bind-panel-spotlight">
        <div class="bind-toolbar">
          <div class="bind-step-row">
            <div class="bind-step">${esc(t.stepSpotlight)}</div>
            ${t.spotlightHow ? h.infoTipHtml(t.spotlightHowAria, esc(t.spotlightHow)) : ""}
          </div>
          <label class="bind-switch"${many ? "" : " hidden"}>
            <input name="spotlightsEnabled" type="checkbox" ${c.spotlightsEnabled !== false ? "checked" : ""} />
            <span>${esc(t.spotlightEnable)}</span>
          </label>
          <input type="search" class="bind-filter-input" id="pharma-spotlight-filter" maxlength="80" autocomplete="off" spellcheck="false"
            aria-label="${esc(t.filterSpotlight)}" placeholder="${esc(t.filterSpotlightPh)}" />
          <button type="button" id="pharma-add-spotlight"${many ? "" : " disabled"}>+ ${esc(t.addSpotlight)}</button>
        </div>
        <div id="pharma-spotlights" class="bind-card-grid bind-spot-grid" role="list" aria-label="${esc(t.stepSpotlight)}"></div>
        <p class="bind-filter-empty" id="pharma-spotlight-filter-empty" hidden></p>
        <footer class="bind-footer">
          <span id="pharma-spotlight-msg" class="bind-msg" role="status"></span>
          <span class="bind-filter-meta" id="pharma-spotlight-filter-meta"></span>
        </footer>
      </div>
      ${h.bindModalHtml(
        "pharma-spotlight-modal",
        "",
        t.spotlightLede,
        "",
        `<button type="button" class="bind-remove-btn" data-spot-remove>${esc(t.removeRule)}</button>`,
        `<span class="bind-msg" data-spot-msg role="status"></span><button type="button" data-spot-create>${esc(t.addSpotlight)}</button>`
      )}
    </form>`;
}

export function mountSpotlights(h, c) {
  const { t, escHtml: esc, queueSave, setMsg } = h;
  const server = spotlightApi(h, c);
  const $ = (id) => document.getElementById(id);
  const form = $("pharma-spotlight-form");
  const host = $("pharma-spotlights");
  const modal = $("pharma-spotlight-modal");
  const body = modal.querySelector(".bind-modal-body");
  const modalMsg = modal.querySelector("[data-spot-msg]");
  const removeBtn = modal.querySelector("[data-spot-remove]");
  const createBtn = modal.querySelector("[data-spot-create]");
  const doneBtn = modal.querySelector(".bind-modal-foot [data-bind-close]");
  const masterBox = form.querySelector('input[name="spotlightsEnabled"]');
  const filter = $("pharma-spotlight-filter");
  const addBtn = $("pharma-add-spotlight");

  let spots = spotlightsOf(c);
  const hint = server.many ? t.spotlightAutoSaveHint : t.spotlightOldServer;
  const say = (text, isError) => setMsg([$("pharma-spotlight-msg")], text, isError);
  const note = (text, isError) => setMsg([modalMsg], text, isError);
  const nameOf = (s) => s.title || t.spotlightTitle;
  const keep = (s) => {
    spots = spots.some((x) => x.id === s.id) ? spots.map((x) => (x.id === s.id ? s : x)) : [...spots, s];
    paint();
  };
  const find = (id) => spots.find((s) => s.id === id);
  const touched = () => form.dispatchEvent(new Event("input", { bubbles: true }));

  /** doctorId -> the other live spotlight that doctor has. */
  const takenFor = (id) => {
    const taken = new Map();
    for (const s of spots) {
      if (s.id !== id && s.enabled) s.doctorIds.forEach((d) => taken.set(d, s));
    }
    return taken;
  };

  /** Why this spotlight cannot be turned on; mirrors the server's rules. */
  const problemWith = (s, hasImage) => {
    if (!s.enabled) return "";
    if (!hasImage) return t.imageRequired;
    if (!s.doctorIds.length) return t.spotNeedDoctors;
    const taken = takenFor(s.id);
    const doc = s.doctorIds.find((d) => taken.has(d));
    return doc ? fill(t.spotDoctorTaken, { doctor: h.doctorNames([doc])[0], name: nameOf(taken.get(doc)) }) : "";
  };

  const audienceOf = (s) => (s.doctorIds.length ? h.assignedLabel("selected", s.doctorIds.length) : t.spotNoDoctors);

  const cardHtml = (s) => {
    const name = esc(nameOf(s));
    const src = h.sponsorImageSrc(s.imageUrl);
    const names = h.shortNames(s.targetMode, s.doctorIds);
    return `<article class="bind-card bind-spot-card${s.enabled ? "" : " is-paused"}" role="listitem" data-spot-id="${esc(s.id)}">
        <div class="bind-spot-thumb">${src ? `<img src="${esc(src)}" alt="" />` : `<span>${esc(t.noImage)}</span>`}</div>
        <div class="bind-spot-info">
          <p class="bind-spot-eyebrow">${esc(s.eyebrow || "Partner product")}</p>
          <h3 class="bind-card-title" title="${name}">${name}</h3>
          <p class="bind-card-sub" title="${esc(s.caption)}">${esc(s.caption || t.noCaption)}</p>
          ${s.linkUrl ? `<p class="bind-card-meta bind-spot-link" title="${esc(s.linkUrl)}">${esc(t.adLinkCard)} ${esc(s.linkUrl)}</p>` : ""}
          <div class="bind-card-audience bind-spot-audience">
            <p class="bind-rule-count">${esc(audienceOf(s))}</p>
            ${names ? `<p class="bind-card-meta" title="${esc(h.doctorNames(s.doctorIds).join(", "))}">${esc(names)}</p>` : ""}
          </div>
          <div class="bind-card-foot">
            <label class="bind-spot-toggle">
              <input type="checkbox" data-spot-toggle ${s.enabled ? "checked" : ""} aria-label="${esc(`${t.spotShow}: ${nameOf(s)}`)}" />
              <span>${esc(s.enabled ? t.statusOn : t.statusOff)}</span>
            </label>
            <button type="button" class="secondary bind-card-edit" data-spot-edit aria-label="${esc(`${t.edit}: ${nameOf(s)}`)}">${esc(t.edit)}</button>
          </div>
        </div>
      </article>`;
  };

  function paint() {
    const q = filter.value.trim().toLowerCase();
    const shown = spots.filter((s) =>
      h.matches(q, [s.eyebrow || "Partner product", nameOf(s), s.caption, s.linkUrl, audienceOf(s)], s.targetMode, s.doctorIds)
    );
    host.innerHTML = shown.map(cardHtml).join("");
    host.hidden = !shown.length;
    host.classList.toggle("is-off", !masterBox.checked);
    host.querySelectorAll("img").forEach((img) =>
      img.addEventListener("error", () => {
        img.parentElement.innerHTML = `<span>${esc(t.noImage)}</span>`;
      })
    );
    const empty = $("pharma-spotlight-filter-empty");
    empty.hidden = shown.length > 0;
    empty.textContent = spots.length ? t.filterSpotlightEmpty : t.noSpotlights;
    $("pharma-spotlight-filter-meta").textContent = fill(t.filterSpotlightMeta, {
      shown: shown.length,
      total: spots.length,
      on: spots.filter((s) => s.enabled).length,
    });
  }

  /* ---------- Editor ---------- */
  /** The ad in the modal. `draft.id` is empty until a new one is created. */
  let ed = null;
  const field = (key) => body.querySelector(`[data-spot-field="${key}"]`);
  /** Messages from a save that outlived its editor go to the page. */
  const report = (e, text, isError) => (ed === e ? note(text, isError) : say(text, isError));

  const paintFoot = () => {
    const isNew = ed.creating;
    removeBtn.dataset.confirm = "";
    removeBtn.textContent = t.removeRule;
    removeBtn.hidden = isNew || !server.many;
    createBtn.hidden = !isNew;
    createBtn.disabled = false;
    doneBtn.hidden = isNew;
  };

  const mountDoctors = (e) => {
    const list = body.querySelector("[data-spot-doctors-list]");
    list.innerHTML = h.doctorSearchPickHtml("sponsorDoctorIds", t.noDoctors, { ...h.pickCopy, searchHint: t.adDoctorsHint });
    h.mountDoctorSearchPick(list, {
      selected: h.selectedDocs(e.draft.doctorIds),
      nameAttr: "sponsorDoctorIds",
      emptyMsg: t.noDoctors,
      takenBy: (id) => {
        const other = takenFor(e.draft.id).get(id);
        return other ? { note: fill(t.spotTakenNote, { name: nameOf(other) }), blocked: e.draft.enabled } : null;
      },
      onChange: (docs) => {
        h.rememberDocs(docs);
        e.draft.doctorIds = docs.map((d) => d.id);
        touched();
        schedule(e);
      },
    });
  };

  const setDraftOn = (e, on) => {
    e.draft.enabled = on;
    if (ed === e) field("enabled").checked = on;
  };

  const cancelTimer = (e) => {
    if (!e.timer) return false;
    window.clearTimeout(e.timer);
    e.timer = 0;
    h.markPending(-1);
    return true;
  };

  const MAX_BYTES = 8 * 1024 * 1024;

  const savedText = (s) => (s.enabled && masterBox.checked ? t.spotlightSavedLive : t.spotSavedOff);
  const settled = (e, text) => (e.badLink ? report(e, t.adLinkInvalid, true) : report(e, text));

  const save = (e) =>
    queueSave(async () => {
      const { draft } = e;
      try {
        report(e, t.saving);
        if (e.file) {
          const file = e.file;
          e.file = null;
          draft.imageUrl = await server.upload(draft.id, file);
          keep({ ...find(draft.id), imageUrl: draft.imageUrl });
          if (ed === e) body.querySelector("[data-spotlight-clear]").hidden = false;
        }
        e.problem = problemWith(draft, Boolean(draft.imageUrl));
        if (e.problem) {
          report(e, e.problem, true);
          return;
        }
        const next = fieldsOf(draft);
        if (JSON.stringify(next) !== JSON.stringify(fieldsOf(find(draft.id)))) {
          keep(await server.update(draft.id, next));
        }
        e.failed = "";
        settled(e, savedText(find(draft.id)));
      } catch (err) {
        e.failed = err.message || "Save failed";
        report(e, e.failed, true);
      }
    });

  /** New ads wait for the Add button; saved ones autosave. */
  function schedule(e) {
    if (e.creating) {
      e.dirty = true;
      settled(e, t.spotNewHint);
      return;
    }
    cancelTimer(e);
    h.markPending(1);
    e.timer = window.setTimeout(() => {
      void save(e);
      cancelTimer(e);
    }, 350);
  }

  const commitLink = (e) => {
    const input = field("linkUrl");
    const link = input.value.trim();
    e.badLink = link !== e.draft.linkUrl && !linkOk(link);
    if (e.badLink) {
      input.setAttribute("aria-invalid", "true");
      note(t.adLinkInvalid, true);
      return false;
    }
    if (input.hasAttribute("aria-invalid")) {
      input.removeAttribute("aria-invalid");
      note(e.creating ? t.spotNewHint : t.spotlightAutoSaveHint);
    }
    if (link !== e.draft.linkUrl) {
      e.draft.linkUrl = link;
      schedule(e);
    }
    return true;
  };

  const create = async () => {
    const e = ed;
    if (!e?.creating || createBtn.disabled || !commitLink(e)) return;
    const { draft } = e;
    const problem = !draft.title ? t.spotNeedTitle : !e.file ? t.imageRequired : problemWith(draft, true);
    if (problem) {
      note(problem, true);
      return;
    }
    createBtn.disabled = true;
    note(t.saving);
    const want = fieldsOf(draft);
    const file = e.file;
    await queueSave(async () => {
      try {
        // The image needs an id, and going live needs the image.
        const made = await server.create({ ...want, enabled: false });
        Object.assign(draft, { id: made.id, enabled: false });
        e.file = null;
        e.creating = false;
        keep(made);
        if (ed === e) paintFoot();
        try {
          draft.imageUrl = await server.upload(made.id, file);
        } catch (err) {
          setDraftOn(e, false);
          if (ed === e) mountImage(e);
          throw err;
        }
        keep({ ...made, imageUrl: draft.imageUrl });
        if (want.enabled) {
          keep(await server.update(made.id, { enabled: true }));
          setDraftOn(e, true);
        }
        if (ed === e) closeQuiet(e);
        say(savedText(find(made.id)));
      } catch (err) {
        setDraftOn(e, draft.enabled);
        if (ed === e) createBtn.disabled = false;
        report(e, err.message || "Save failed", true);
      }
    });
  };

  const closeQuiet = (e) => {
    e.quiet = true;
    h.closeModal();
  };

  const afterClose = async (e) => {
    if (!e.quiet) commitLink(e);
    ed = null;
    body.innerHTML = "";
    if (e.quiet || e.creating) {
      if (e.creating && e.dirty) say(t.spotDiscardedNew);
      return;
    }
    const badLink = e.badLink;
    e.badLink = false;
    if (cancelTimer(e)) await save(e);
    else {
      await h.settled();
      if (e.failed) await save(e);
    }
    const saved = find(e.draft.id);
    if (e.problem && saved) {
      // Keep the text edits and drop only the audience change that could not be saved.
      const { title, eyebrow, caption, linkUrl } = e.draft;
      Object.assign(e.draft, toSpot(saved), { title, eyebrow, caption, linkUrl });
      await save(e);
      if (!e.failed) say(t.discardedEdit, true);
    } else if (badLink && !e.failed) {
      say(t.discardedLink, true);
    }
  };

  const mountImage = (e) => {
    const col = body.querySelector("[data-spot-image]");
    col.innerHTML = h.spotlightImageFieldHtml(t, e.draft.imageUrl);
    const clearBtn = col.querySelector("[data-spotlight-clear]");
    h.wireSpotlightImageField(col, t, {
      msg: () => modalMsg,
      clear: async () => {
        if (e.creating) {
          e.file = null;
          return;
        }
        await queueSave(async () => {
          await server.clear(e.draft.id);
          // The server turns the spotlight off when its image is removed.
          e.file = null;
          e.draft.imageUrl = "";
          setDraftOn(e, false);
          keep({ ...find(e.draft.id), imageUrl: "", enabled: false });
        });
      },
      onCleared: () => note(e.creating ? t.imageCleared : t.spotImageClearedOff),
    });
    const input = col.querySelector('input[name="sponsorImageFile"]');
    input.setAttribute("aria-label", t.imageUpload);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_BYTES || !/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) {
        e.file = null;
        if (ed === e) mountImage(e);
        note(t.spotBadImage, true);
        return;
      }
      e.file = file;
      if (e.creating) clearBtn.hidden = false;
      schedule(e);
    });
  };

  const inputHtml = (key, label, value, max, ph, extra = "") =>
    `<label class="field"><span>${esc(label)}</span>
      <input data-spot-field="${key}" type="text" maxlength="${max}" value="${esc(value)}" placeholder="${esc(ph)}" ${extra} /></label>`;

  const open = (id) => {
    const saved = find(id);
    const e = {
      draft: saved ? toSpot(saved) : { ...toSpot({}), enabled: true },
      creating: !saved,
      file: null,
      timer: 0,
      problem: "",
      failed: "",
      badLink: false,
      dirty: false,
      quiet: false,
    };
    const d = e.draft;
    $("pharma-spotlight-modal-title").textContent = saved ? fill(t.editProduct, { name: nameOf(saved) }) : t.addSpotlight;
    ed = e;
    paintFoot();
    note(e.creating ? t.spotNewHint : t.spotlightAutoSaveHint);
    body.innerHTML = `<div class="bind-spot-editor">
      <div class="bind-modal-col">
        ${inputHtml("title", t.adTitle, d.title, 120, "Seclo 20 mg", 'autocomplete="off"')}
        ${inputHtml("caption", t.adCaption, d.caption, 200, t.adCaptionPh)}
        ${inputHtml("eyebrow", t.adEyebrow, d.eyebrow, 80, "Partner product")}
        <div class="bind-doctors">
          <span class="field-label">${esc(t.adDoctors)}</span>
          <div data-spot-doctors-list></div>
        </div>
        ${inputHtml("linkUrl", t.adLink, d.linkUrl, 500, t.adLinkPh, 'name="sponsorLinkUrl" inputmode="url" autocomplete="off" spellcheck="false"')}
        <label class="bind-switch"><input type="checkbox" data-spot-field="enabled" ${d.enabled ? "checked" : ""} /><span>${esc(t.spotShow)}</span></label>
      </div>
      <div class="bind-modal-col" data-spot-image></div>
    </div>`;

    mountDoctors(e);
    mountImage(e);

    field("enabled").addEventListener("change", (ev) => {
      const on = ev.target.checked;
      const problem = on ? problemWith({ ...d, enabled: true }, Boolean(d.imageUrl || e.file || e.creating)) : "";
      if (problem) {
        ev.target.checked = false;
        note(problem, true);
        return;
      }
      d.enabled = on;
      schedule(e);
    });
    for (const key of ["title", "caption", "eyebrow"]) {
      field(key).addEventListener("input", (ev) => {
        d[key] = ev.target.value.trim();
        schedule(e);
      });
    }
    const link = field("linkUrl");
    // The link is committed on blur, so a half-typed address never goes live.
    link.addEventListener("input", () => {
      if (e.creating) e.dirty = true;
      if (!e.badLink || !linkOk(link.value.trim())) return;
      e.badLink = false;
      link.removeAttribute("aria-invalid");
      note(e.creating ? t.spotNewHint : t.spotlightAutoSaveHint);
    });
    link.addEventListener("blur", () => ed === e && commitLink(e));
    body.querySelector(".bind-spot-editor").addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" || !ev.target.matches?.("[data-spot-field]")) return;
      ev.preventDefault();
      if (e.creating) void create();
      else if (commitLink(e) && cancelTimer(e)) void save(e);
    });

    h.showModal(
      modal,
      () => host.querySelector(`[data-spot-id="${d.id}"] [data-spot-edit]`) || addBtn,
      () => void afterClose(e)
    );
  };

  /* ---------- Page actions ---------- */
  host.addEventListener("click", (ev) => {
    const card = ev.target.closest("[data-spot-id]");
    if (card && !ev.target.closest(".bind-spot-toggle")) open(card.dataset.spotId);
  });
  host.addEventListener("change", (ev) => {
    const box = ev.target.closest("[data-spot-toggle]");
    const s = box && find(box.closest("[data-spot-id]").dataset.spotId);
    if (!s) return;
    const enabled = box.checked;
    const problem = problemWith({ ...s, enabled }, Boolean(s.imageUrl));
    if (problem) {
      box.checked = s.enabled;
      if (!s.doctorIds.length) {
        open(s.id);
        note(t.spotNeedDoctors, true);
        return;
      }
      say(`${nameOf(s)}: ${problem}`, true);
      return;
    }
    box.disabled = true;
    say(t.saving);
    void queueSave(async () => {
      try {
        const next = await server.update(s.id, { enabled });
        keep(next);
        say(savedText(next));
      } catch (err) {
        box.checked = s.enabled;
        box.disabled = false;
        say(err.message || "Save failed", true);
      }
    });
  });
  masterBox.addEventListener("change", () => {
    const on = masterBox.checked;
    say(t.saving);
    void queueSave(async () => {
      try {
        await server.setMaster(on);
        say(on ? t.spotlightSavedLive : t.spotMasterOff);
      } catch (err) {
        masterBox.checked = !on;
        say(err.message || "Save failed", true);
      }
      paint();
    });
  });
  filter.addEventListener("input", paint);
  addBtn.addEventListener("click", () => {
    filter.value = "";
    paint();
    open("");
  });
  createBtn.addEventListener("click", () => void create());
  removeBtn.addEventListener("click", () => {
    const e = ed;
    if (!e?.draft.id) return;
    // Removing also deletes the image, so ask for a second click.
    if (removeBtn.dataset.confirm !== "1") {
      removeBtn.dataset.confirm = "1";
      removeBtn.textContent = t.confirmRemove;
      return;
    }
    cancelTimer(e);
    removeBtn.disabled = true;
    void queueSave(async () => {
      try {
        await server.remove(e.draft.id);
        spots = spots.filter((s) => s.id !== e.draft.id);
        touched();
        paint();
        cancelTimer(e);
        e.quiet = true;
        if (ed === e) h.closeModal();
        say(fill(t.spotRemoved, { name: nameOf(e.draft) }));
      } catch (err) {
        if (ed === e) paintFoot();
        report(e, err.message || "Save failed", true);
      } finally {
        removeBtn.disabled = false;
      }
    });
  });
  // Enter in the search or doctor field must not submit the page.
  form.addEventListener("submit", (ev) => ev.preventDefault());

  say(hint, !server.many);
  paint();
}
