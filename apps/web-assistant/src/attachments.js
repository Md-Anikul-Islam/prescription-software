/** A patient's files at the desk: upload reports and scans, view or download them, remove one's own. */

const TEXT = {
  en: {
    files: "Files", choose: "Select a patient first.", upload: "Upload files", uploading: "Uploading…", none: "No files yet.", view: "View", download: "Download", remove: "Delete", close: "Close", back: "Back to files",
    sure: "Delete this file? It cannot be brought back.", big: "larger than 20 MB", hint: "Photos, PDF or office files, up to 20 MB each.", kind: "Kind of file", loading: "Loading…",
    report: "Test report", imaging: "X-ray or scan", prescription: "Old prescription", other: "Other",
  },
  bn: {
    files: "ফাইল", choose: "আগে রোগী নির্বাচন করুন।", upload: "ফাইল আপলোড", uploading: "আপলোড হচ্ছে…", none: "এখনও কোনো ফাইল নেই।", view: "দেখুন", download: "ডাউনলোড", remove: "মুছুন", close: "বন্ধ করুন", back: "ফাইলের তালিকা",
    sure: "ফাইলটি মুছবেন? আর ফেরত আনা যাবে না।", big: "২০ MB-এর বেশি", hint: "ছবি, PDF বা অফিস ফাইল, প্রতিটি সর্বোচ্চ ২০ MB।", kind: "ফাইলের ধরন", loading: "লোড হচ্ছে…",
    report: "পরীক্ষার রিপোর্ট", imaging: "এক্স-রে বা স্ক্যান", prescription: "পুরোনো প্রেসক্রিপশন", other: "অন্যান্য",
  },
};
const KINDS = ["report", "imaging", "prescription", "other"];
const MAX = 20 * 1024 * 1024;
const VIEWABLE = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/;

const CSS = `
.pf { width: min(640px, calc(100vw - 24px)); max-height: calc(100vh - 32px); padding: 0; border: 1px solid #d7e2dd; border-radius: 10px; }
.pf::backdrop { background: rgba(15, 28, 24, 0.4); }
.pf-body { display: grid; gap: 12px; padding: 16px; }
.pf-head, .pf-add, .pf li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.pf h2 { flex: 1; margin: 0; font-size: 1rem; }
.pf ul { margin: 0; padding: 0; list-style: none; }
.pf li { padding: 8px 0; border-top: 1px solid #d7e2dd; }
.pf li > span { flex: 1 1 200px; min-width: 0; overflow-wrap: anywhere; }
.pf small { display: block; color: #5f7169; }
.pf p { margin: 0; }
.pf .pf-error { color: #b42318; }
.pf select { width: auto; }
.pf img, .pf iframe { display: block; max-width: 100%; margin: 0 auto; border: 0; }
.pf iframe { width: 100%; height: 65vh; }
`;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function createFilesDialog({ apiBase, getToken, getUserId, getLocale }) {
  document.head.append(el("style", { textContent: CSS }));
  const t = (key) => (TEXT[getLocale()] || TEXT.en)[key];

  async function call(path, options = {}) {
    const res = await fetch(`${apiBase()}${path}`, { ...options, headers: { Authorization: `Bearer ${getToken()}` }, cache: "no-store" });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(res.status === 413 ? t("big") : [].concat(err?.message || res.statusText).join(", "));
    }
    return res;
  }

  async function open(patient) {
    const error = el("p", { className: "pf-error" });
    error.setAttribute("role", "alert");
    const main = el("div");
    const dialog = el("dialog", { className: "pf" });
    dialog.setAttribute("aria-label", `${t("files")} · ${patient.name}`);
    const close = el("button", { type: "button", className: "secondary", textContent: t("close"), onclick: () => dialog.close() });
    dialog.append(el("div", { className: "pf-body" }, el("div", { className: "pf-head" }, el("h2", { textContent: `${t("files")} · ${patient.name}` }), close), error, main));
    let url = "";
    const freeUrl = () => {
      if (url) URL.revokeObjectURL(url);
      url = "";
    };
    dialog.addEventListener("close", () => {
      freeUrl();
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();

    const attempt = async (job) => {
      error.textContent = "";
      try {
        await job();
      } catch (e) {
        error.textContent = e instanceof Error ? e.message : String(e);
      }
    };
    const blobOf = async (f) => (await call(`/attachments/${f.id}/file`)).blob();
    const download = (f) =>
      attempt(async () => {
        const link = el("a", { href: URL.createObjectURL(await blobOf(f)), download: f.fileName });
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      });
    const view = (f) =>
      attempt(async () => {
        const blob = await blobOf(f);
        if (!dialog.isConnected) return;
        freeUrl();
        url = URL.createObjectURL(blob);
        const back = el("button", { type: "button", className: "secondary", textContent: t("back"), onclick: () => attempt(list) });
        main.replaceChildren(back, f.mime === "application/pdf" ? el("iframe", { src: url, title: f.title }) : el("img", { src: url, alt: f.title }));
      });
    const button = (text, onclick) => el("button", { type: "button", className: "secondary", textContent: text, onclick });

    async function list() {
      freeUrl();
      const files = await (await call(`/patients/${patient.id}/attachments`)).json();
      const kind = el("select", {}, ...KINDS.map((k) => el("option", { value: k, textContent: t(k) })));
      kind.setAttribute("aria-label", t("kind"));
      const input = el("input", { type: "file", multiple: true, hidden: true });
      const add = el("button", { type: "button", textContent: t("upload"), onclick: () => input.click() });
      input.addEventListener("change", async () => {
        add.disabled = true;
        add.textContent = t("uploading");
        const failed = [];
        for (const file of input.files) {
          try {
            if (file.size > MAX) throw new Error(t("big"));
            const body = new FormData();
            body.append("kind", kind.value);
            body.append("file", file);
            await call(`/patients/${patient.id}/attachments`, { method: "POST", body });
          } catch (e) {
            failed.push(`${file.name}: ${e instanceof Error ? e.message : e}`);
          }
        }
        await attempt(list);
        if (failed.length) error.textContent = failed.join("\n");
      });
      const rows = files.map((f) => {
        const info = [t(KINDS.includes(f.kind) ? f.kind : "other"), new Date(f.createdAt).toLocaleDateString("en-GB"), f.uploadedBy?.fullName].filter(Boolean).join(" · ");
        const row = el("li", {}, el("span", {}, f.title, el("small", { textContent: info })));
        if (VIEWABLE.test(f.mime)) row.append(button(t("view"), () => view(f)));
        row.append(button(t("download"), () => download(f)));
        // The server allows the same: an assistant removes only their own uploads.
        if (f.uploadedBy?.id === getUserId()) {
          row.append(
            button(t("remove"), () => {
              if (window.confirm(t("sure"))) attempt(async () => (await call(`/attachments/${f.id}`, { method: "DELETE" }), list()));
            }),
          );
        }
        return row;
      });
      main.replaceChildren(el("div", { className: "pf-add" }, kind, add, input, el("small", { textContent: t("hint") })), rows.length ? el("ul", {}, ...rows) : el("p", { textContent: t("none") }));
    }
    main.textContent = t("loading");
    await attempt(list);
  }

  return { open, label: () => t("files"), chooseText: () => t("choose") };
}
