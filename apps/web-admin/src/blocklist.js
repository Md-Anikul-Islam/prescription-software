/** Super controls → Search blocklist: catalogue search, suggestions, and a dropdown of blocked items. */

const MAX = 100;

const COPY = {
  en: {
    blurb: "Doctors cannot find or prescribe these medicines, online or offline.",
    how: "1. Search a generic, brand or company and click Block. 2. Open the Blocked items list to review them, and click × to unblock one. Blocked medicines are left out of search, typed names, Generic mode, suggestions, groups, templates and repeated prescriptions.",
    search: "Find a medicine to block",
    searchPh: "Search generic, brand or company…",
    suggested: "Suggested",
    selected: "Blocked items",
    kinds: { generic: "Generic", brand: "Brand", company: "Company", term: "Text match" },
    groups: { generic: "Generics", brand: "Brands", company: "Companies", term: "Anything else" },
    about: {
      generic: "Every brand with this ingredient, combinations included",
      combo: "Every brand with this exact combination",
      brand: "This brand in every strength and form",
      company: "Every medicine of this company",
      term: "Any medicine containing “{name}”",
    },
    count: "{n} products",
    countOne: "1 product",
    block: "Block",
    blocked: "Blocked",
    covered: "Blocked by {name}",
    unblock: "Remove {name} from the blocklist",
    none: "Nothing blocked",
    total: "{n} blocked",
    empty: "Nothing is blocked. Doctors can use every medicine.",
    searching: "Searching…",
    short: "Type at least 2 letters.",
    noMatch: "No medicine in the catalogue matches “{name}”.",
    failed: "Could not search the catalogue: {error}",
    retry: "Try again",
    added: "{name} is blocked.",
    removed: "{name} is no longer blocked.",
    full: "The blocklist holds up to {n} items. Remove one first.",
    oldServer: "Update the API to pick medicines here. Until then, remove items or add text matches.",
  },
  bn: {
    blurb: "ডাক্তাররা অনলাইনে বা অফলাইনে এই ওষুধগুলো খুঁজে পাবেন না বা প্রেসক্রাইব করতে পারবেন না।",
    how: "১. জেনেরিক, ব্র্যান্ড বা কোম্পানি খুঁজে ব্লক চাপুন। ২. ব্লক করা তালিকা খুলে দেখুন, আর × চেপে কোনোটি সরান। ব্লক করা ওষুধ সার্চ, টাইপ করা নাম, জেনেরিক মোড, সাজেশন, গ্রুপ, টেমপ্লেট ও পুরোনো প্রেসক্রিপশনের কপি থেকে বাদ যায়।",
    search: "ব্লক করার জন্য ওষুধ খুঁজুন",
    searchPh: "জেনেরিক, ব্র্যান্ড বা কোম্পানি খুঁজুন…",
    suggested: "সাজেশন",
    selected: "ব্লক করা তালিকা",
    kinds: { generic: "জেনেরিক", brand: "ব্র্যান্ড", company: "কোম্পানি", term: "লেখা মিল" },
    groups: { generic: "জেনেরিক", brand: "ব্র্যান্ড", company: "কোম্পানি", term: "অন্য কিছু" },
    about: {
      generic: "এই উপাদানের সব ব্র্যান্ড, কম্বিনেশনসহ",
      combo: "এই কম্বিনেশনের সব ব্র্যান্ড",
      brand: "এই ব্র্যান্ডের সব মাত্রা ও ধরন",
      company: "এই কোম্পানির সব ওষুধ",
      term: "যেকোনো ওষুধ যাতে “{name}” আছে",
    },
    count: "{n}টি পণ্য",
    countOne: "১টি পণ্য",
    block: "ব্লক",
    blocked: "ব্লক করা",
    covered: "{name} দিয়ে ব্লক",
    unblock: "{name} ব্লকলিস্ট থেকে সরান",
    none: "কিছু ব্লক করা নেই",
    total: "{n}টি ব্লক করা",
    empty: "কিছু ব্লক করা নেই। ডাক্তাররা সব ওষুধ ব্যবহার করতে পারেন।",
    searching: "খোঁজা হচ্ছে…",
    short: "অন্তত ২টি অক্ষর লিখুন।",
    noMatch: "ক্যাটালগে “{name}”-এর সাথে কোনো ওষুধ মেলেনি।",
    failed: "ক্যাটালগ খোঁজা যায়নি: {error}",
    retry: "আবার চেষ্টা করুন",
    added: "{name} ব্লক করা হয়েছে।",
    removed: "{name} আর ব্লক করা নেই।",
    full: "ব্লকলিস্টে সর্বোচ্চ {n}টি রাখা যায়। আগে একটি সরান।",
    oldServer: "এখান থেকে ওষুধ বাছতে API আপডেট করুন। ততক্ষণ কিছু সরাতে বা লেখা মিল যোগ করতে পারবেন।",
  },
};

const copyOf = (lang) => COPY[lang] || COPY.en;
const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (all, k) => (k in values ? String(values[k]) : all));
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const keyOf = (r) => `${r.kind}:${r.value.toLowerCase()}`;
const words = (s) => ` ${String(s || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;
/** The blocked generic or company that already covers this brand. */
const coverOf = (rules, r) =>
  r.kind === "brand" &&
  rules.find((x) => (x.kind === "generic" || x.kind === "company") && x.value.split("+").every((p) => words(r[x.kind]).includes(words(p))));

export function blocklistHtml(lang, title, how) {
  const t = copyOf(lang);
  return `<section class="ctrl-section blocklist" id="ctrl-blocklist" aria-labelledby="blocklist-title">
      <header class="ctrl-section-head"><div class="rel-title"><h3 id="blocklist-title">${esc(title)}</h3>${how(t.how)}</div><p>${esc(t.blurb)}</p></header>
      <div class="blocklist-cols">
        <div class="blocklist-col">
          <label class="field"><span>${esc(t.search)}</span>
            <input type="search" data-bl-q maxlength="80" autocomplete="off" spellcheck="false" placeholder="${esc(t.searchPh)}" aria-controls="blocklist-results" />
          </label>
          <div class="blocklist-suggest" data-bl-suggest hidden></div>
          <div class="blocklist-results" id="blocklist-results" data-bl-results hidden></div>
        </div>
        <div class="blocklist-col">
          <div class="field">
            <span id="blocklist-picked-label">${esc(t.selected)}</span>
            <button type="button" class="blocklist-toggle" data-bl-toggle aria-expanded="false" aria-controls="blocklist-picked" aria-labelledby="blocklist-picked-label blocklist-count blocklist-summary">
              <span class="blocklist-count" id="blocklist-count" data-bl-count></span>
              <span class="blocklist-summary" id="blocklist-summary"></span>
              <span class="blocklist-caret" aria-hidden="true"></span>
            </button>
            <ul class="blocklist-picked" id="blocklist-picked" data-bl-picked hidden></ul>
          </div>
          <p class="blocklist-note" data-bl-note role="status"></p>
        </div>
      </div>
    </section>`;
}

/** Returns `value()`, the body to save as `searchBlocklist`. Calls `onChange` after each edit. */
export function mountBlocklist(root, { api, controls, lang, onChange }) {
  const t = copyOf(lang);
  const $ = (name) => root.querySelector(`[data-bl-${name}]`);
  const input = $("q");
  const suggest = $("suggest");
  const results = $("results");
  const toggle = $("toggle");
  const picked = $("picked");
  const note = $("note");

  const modern = Array.isArray(controls.searchBlockRules);
  const max = modern ? MAX : 40;
  let rules = modern
    ? controls.searchBlockRules.map(({ kind, value }) => ({ kind, value }))
    : (controls.searchBlocklist || []).map((value) => ({ kind: "term", value: String(value) }));
  let suggestions = [];
  let found = null;
  let shown = [];
  let seq = 0;
  let timer = 0;

  // Typing a search is not an unsaved edit.
  for (const type of ["input", "change"]) root.addEventListener(type, (e) => e.stopPropagation());

  const say = (text, isError = false) => {
    note.textContent = text;
    note.classList.toggle("is-error", isError);
  };
  const has = (r) => rules.some((x) => keyOf(x) === keyOf(r));
  const about = (r) => fill(t.about[r.kind === "generic" && r.value.includes("+") ? "combo" : r.kind], { name: r.value });
  const badge = (r) => `<span class="blocklist-kind is-${esc(r.kind)}">${esc(t.kinds[r.kind])}</span>`;
  const fetchChoices = (q) => api(`/org/controls/blocklist-choices?q=${encodeURIComponent(q)}`);

  const paintPicked = () => {
    $("count").textContent = rules.length ? fill(t.total, { n: rules.length }) : t.none;
    root.querySelector("#blocklist-summary").textContent = rules.map((r) => r.value).join(", ") || t.empty;
    picked.innerHTML = rules.length
      ? rules
          .map(
            (r, i) => `<li>
              ${badge(r)}
              <span class="blocklist-text"><strong>${esc(r.value)}</strong><small>${esc(about(r))}</small></span>
              <button type="button" class="blocklist-x" data-bl-remove="${i}" aria-label="${esc(fill(t.unblock, { name: r.value }))}" title="${esc(fill(t.unblock, { name: r.value }))}">×</button>
            </li>`
          )
          .join("")
      : `<li class="blocklist-empty">${esc(t.empty)}</li>`;
  };

  const setOpen = (open) => {
    picked.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };

  const paintSuggest = () => {
    const list = suggestions.filter((s) => !has(s));
    suggest.hidden = !list.length || Boolean(input.value.trim());
    suggest.innerHTML =
      `<span>${esc(t.suggested)}</span>` +
      list.map((s) => `<button type="button" class="blocklist-chip" data-bl-fill="${esc(s.value)}">${esc(s.value)}</button>`).join("");
  };

  const message = (html) => {
    results.hidden = false;
    results.innerHTML = `<p class="blocklist-empty">${html}</p>`;
  };

  const detail = (r) => {
    if (r.kind === "term") return about(r);
    const count = r.count === 1 ? t.countOne : fill(t.count, { n: r.count.toLocaleString() });
    if (r.kind !== "brand") return `${count} · ${about(r)}`;
    const forms = (r.forms || []).join(", ") + (r.count > (r.forms || []).length ? "…" : "");
    return [r.generic, r.company, forms].filter(Boolean).join(" · ") || count;
  };

  const row = (r) => {
    const i = shown.push(r) - 1;
    const cover = !has(r) && coverOf(rules, r);
    const on = has(r) || cover;
    return `<li class="${on ? "is-blocked" : ""}">
        <span class="blocklist-text"><strong>${esc(r.value)}</strong><small>${esc(detail(r))}</small></span>
        ${
          on
            ? `<span class="blocklist-done">✓ ${esc(cover ? fill(t.covered, { name: cover.value }) : t.blocked)}</span>`
            : `<button type="button" class="secondary blocklist-add" data-bl-add="${i}" aria-label="${esc(`${t.block}: ${r.value} (${t.kinds[r.kind]})`)}">${esc(t.block)}</button>`
        }
      </li>`;
  };

  const paintResults = () => {
    const q = input.value.replace(/\s+/g, " ").trim();
    shown = [];
    results.hidden = !q;
    if (!q) return;
    if (q.length < 2) return message(esc(t.short));
    const groups = found
      ? [["generic", found.generics], ["brand", found.brands], ["company", found.companies]].filter(([, l]) => l?.length)
      : [];
    // The group with the closest match leads.
    const low = q.toLowerCase();
    const rank = ([k, l]) => {
      const v = l[0].value.toLowerCase();
      return v === low ? 0 : v.startsWith(low) ? (k === "company" ? 1 : 2) : 3;
    };
    groups.sort((a, b) => rank(a) - rank(b));
    const none = found && !groups.length ? `<p class="blocklist-empty">${esc(fill(t.noMatch, { name: q }))}</p>` : "";
    // A stray two letters would hide half the catalogue.
    if (q.length >= 3) groups.push(["term", [{ kind: "term", value: q }]]);
    results.innerHTML =
      none + groups.map(([k, l]) => `<h4>${esc(t.groups[k])}</h4><ul>${l.map(row).join("")}</ul>`).join("");
  };

  const search = async () => {
    window.clearTimeout(timer);
    const n = ++seq;
    const q = input.value.trim();
    found = null;
    paintSuggest();
    if (q.length < 2 || !modern) return paintResults();
    message(esc(t.searching));
    try {
      const body = await fetchChoices(q);
      if (n !== seq) return;
      found = body;
      paintResults();
      results.scrollTop = 0;
    } catch (err) {
      if (n !== seq) return;
      message(`${esc(fill(t.failed, { error: err.message || "" }))} <button type="button" class="secondary" data-bl-retry>${esc(t.retry)}</button>`);
    }
  };

  const edit = (next, text) => {
    rules = next;
    paintPicked();
    paintSuggest();
    // Keep the scroll position and leave a pending or failed search alone.
    if (results.querySelector("ul")) paintResults();
    say(text);
    onChange();
  };

  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    seq++;
    found = null;
    shown = [];
    const q = input.value.trim();
    paintSuggest();
    if (q.length < 2 || !modern) return paintResults();
    message(esc(t.searching));
    timer = window.setTimeout(search, 250);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void search();
    } else if (e.key === "ArrowDown" && results.querySelector("button")) {
      e.preventDefault();
      results.querySelector("button").focus();
    }
  });
  results.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...results.querySelectorAll("button")];
    (all[all.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1)] || input).focus();
  });

  root.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (b === toggle) setOpen(picked.hidden);
    else if ("blRetry" in d) void search();
    else if (d.blFill) {
      input.value = d.blFill;
      input.focus();
      void search();
    } else if (d.blAdd) {
      const r = shown[Number(d.blAdd)];
      if (!r || has(r)) return;
      if (rules.length >= max) return say(fill(t.full, { n: max }), true);
      const at = [...results.querySelectorAll("[data-bl-add]")].indexOf(b);
      edit([{ kind: r.kind, value: r.value }, ...rules], fill(t.added, { name: r.value }));
      const left = results.querySelectorAll("[data-bl-add]");
      (left[Math.min(at, left.length - 1)] || input).focus({ preventScroll: true });
    } else if (d.blRemove) {
      const i = Number(d.blRemove);
      const r = rules[i];
      edit(rules.filter((x) => x !== r), fill(t.removed, { name: r.value }));
      const left = picked.querySelectorAll("[data-bl-remove]");
      (left[Math.min(i, left.length - 1)] || toggle).focus();
    }
  });
  root.querySelectorAll(".blocklist-col")[1].addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || picked.hidden) return;
    setOpen(false);
    toggle.focus();
  });

  paintPicked();
  if (modern) {
    fetchChoices("")
      .then((body) => {
        suggestions = body.generics || [];
        paintSuggest();
      })
      .catch(() => undefined);
  } else say(t.oldServer);

  return { value: () => (modern ? { rules } : { terms: rules.map((r) => r.value) }) };
}
