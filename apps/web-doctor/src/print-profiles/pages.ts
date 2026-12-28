import { fitPictures } from "./fit";

/** Never cut in two. The list of notes under an examination picture may be, when it is longer than a page. */
const WHOLE = "svg, img, figure:not(.is-picture), tr, .pp-space, .pp-lines, .pp-sign, .pp-teeth";
/** May continue on the next page between two of its children. Anything else is cut only when it is longer than a page. */
const CONTINUES = ".pp-section, .pp-list, .pp-runon, .pp-diagrams, .pp-extra, .pp-extra > tbody, .pp-rich, .pp-rich > ul, .pp-rich > ol, .is-picture figcaption, .is-picture ol";
/** Not content by itself: stays with what follows. */
const LEADS = ".pp-title, thead";

const PX_PER_MM = 96 / 25.4;

/** One column of one page while it is being filled. */
type Column = { fits: () => boolean; /** Nothing but titles so far. */ empty: boolean; /** Everything placed is inside the page. */ ok: boolean };

/**
 * Lays a prescription out on as many pages as it needs. `root` holds one
 * laid-out sheet (render.ts); a longer one becomes several, each with the same
 * header, patient strip and footer, and each column continues in its own place.
 * Print and preview both use this, so they break at the same line.
 *
 * Returns false when something does not fit even on a page of its own.
 */
export function layoutPages(root: HTMLElement, heightMm: number): boolean {
  // Slightly smaller pictures are better than a second page.
  if (fitPictures(root, heightMm)) return true;
  const first = root.querySelector<HTMLElement>(".pp-sheet");
  const body = first?.querySelector<HTMLElement>(".pp-body");
  if (!first || !body) return false;
  first.style.removeProperty("--pp-picture");

  const rest = columnsOf(first).map((col) => {
    const holder = col.cloneNode(false) as HTMLElement;
    holder.append(...col.childNodes);
    return holder;
  });
  // "Page 1 of 2", above the footer and not in it: a pre-printed pad's footer does not print.
  const pageNo = document.createElement("div");
  pageNo.className = "pp-page-no";
  pageNo.textContent = "Page 1 of 1";
  body.after(pageNo);
  // With the columns empty the body is all the room there is. Two pixels for rounding.
  const room = body.clientHeight - parseFloat(getComputedStyle(body).paddingTop) - 2;
  if (first.offsetHeight > heightMm * PX_PER_MM + 1 || room < 10 * PX_PER_MM) {
    pageNo.remove();
    columnsOf(first).forEach((col, i) => col.append(...rest[i].childNodes));
    return false;
  }
  exactHeight(first, heightMm);
  const blank = first.cloneNode(true) as HTMLElement;

  let ok = true;
  let before: HTMLElement[] = [];
  for (let page = first; ; ) {
    const columns = columnsOf(page);
    columns.forEach((el, i) => {
      // Its own height, not the row's: the second column stretches for the divider.
      el.style.alignSelf = "start";
      const col: Column = { fits: () => el.offsetHeight <= room, empty: true, ok: true };
      fill(rest[i], el, col);
      if (before[i]) companySignature(before[i], el, col);
      el.style.alignSelf = "";
      ok &&= col.ok;
    });
    if (!rest.some((r) => r.childElementCount)) break;
    const next = blank.cloneNode(true) as HTMLElement;
    page.after(next);
    page = next;
    before = columns;
  }
  const numbers = root.querySelectorAll(".pp-page-no");
  numbers.forEach((el, i) => (el.textContent = `Page ${i + 1} of ${numbers.length}`));
  return ok;
}

const columnsOf = (sheet: HTMLElement) => [...sheet.querySelectorAll<HTMLElement>(".pp-body > .pp-col")];

/** One page exactly, with the footer at its end whatever the body holds. */
function exactHeight(sheet: HTMLElement, heightMm: number) {
  Object.assign(sheet.style, { height: `${heightMm}mm`, minHeight: "0", overflow: "hidden" });
  const inner = sheet.querySelector<HTMLElement>(".pp-inner")!;
  inner.style.height = inner.style.minHeight;
  sheet.querySelector<HTMLElement>(".pp-body")!.style.minHeight = "0";
}

const isContent = (n: Node) => (n instanceof Element ? !n.matches(LEADS) : !!n.textContent?.trim());

/** Moves the start of `from` to the end of `to`, as much as the column takes. */
function fill(from: Element, to: Element, col: Column) {
  while (from.firstChild) {
    const node = from.firstChild;
    to.append(node);
    const el = node instanceof Element ? node : null;
    const leads = !!el?.matches(LEADS);
    if (col.fits()) {
      if (isContent(node)) col.empty = false;
      continue;
    }
    if (!el) {
      from.prepend(node);
      if (col.empty) splitText(node as Text, to, col);
      return;
    }
    if (el.matches(WHOLE) || leads) {
      if (!col.empty) {
        from.prepend(el);
        return;
      }
      // First on its page and still too tall: more pages do not help.
      col.empty = false;
      col.ok = false;
      continue;
    }
    from.prepend(el);
    if (col.empty || el.matches(CONTINUES)) splitElement(el, to, col);
    return;
  }
}

/**
 * A page never opens with the signature: a signed sheet with nothing on it is
 * not a prescription. The end of the page before comes along: a short section
 * whole, or the last item of a long list.
 */
function companySignature(before: HTMLElement, el: HTMLElement, col: Column) {
  const sign = el.firstElementChild;
  const last = before.lastElementChild;
  if (!sign?.querySelector(":scope > .pp-sign") || !last) return;
  const list = last.querySelector<HTMLElement>(":scope > .pp-list:last-child");
  if (before.childElementCount > 1 && (list?.childElementCount ?? 0) <= 3) {
    sign.before(last);
    if (col.fits()) return;
    before.append(last);
  }
  if (!list || list.childElementCount < 2) return;
  const section = last.cloneNode(false) as HTMLElement;
  const items = list.cloneNode(false) as HTMLElement;
  section.style.marginTop = "0";
  if (items instanceof HTMLOListElement) items.start += list.childElementCount - 1;
  items.append(list.lastElementChild!);
  section.append(items);
  sign.before(section);
  if (col.fits()) return;
  list.append(...items.childNodes);
  section.remove();
}

/** Puts the start of `el` in `to` and leaves the rest where it is. */
function splitElement(el: Element, to: Element, col: Column) {
  const start = el.cloneNode(false) as HTMLElement;
  to.append(start);
  fill(el, start, col);
  const placed = [...start.childNodes].some(isContent);
  if (!placed) {
    // Only a title, or nothing: it goes to the next page with the rest.
    el.prepend(...start.childNodes);
    start.remove();
    return;
  }
  const head = start.querySelector(":scope > thead");
  if (head) el.prepend(head.cloneNode(true));
  if (el.firstElementChild?.matches(".pp-sep")) el.firstElementChild.remove();
  if (el instanceof HTMLOListElement) {
    // An item cut in two is still one item.
    const cut = el.firstElementChild?.hasAttribute("data-continued") ? 1 : 0;
    el.start += start.childElementCount - cut;
  }
  if (el instanceof HTMLLIElement) {
    el.setAttribute("data-continued", "");
    el.style.listStyleType = "none";
  }
  if (el.matches(".pp-section")) (el as HTMLElement).style.marginTop = "0";
}

/** Cuts a text that is longer than a page between two words. */
function splitText(text: Text, to: Element, col: Column) {
  const words = text.data.split(/(?<=\s)/);
  const start = document.createTextNode("");
  to.append(start);
  let lo = 1;
  let hi = words.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    start.data = words.slice(0, mid).join("");
    if (col.fits()) lo = mid;
    else hi = mid - 1;
  }
  start.data = words.slice(0, lo).join("");
  if (!col.fits()) col.ok = false;
  col.empty = false;
  text.data = words.slice(lo).join("");
  if (!text.data) text.remove();
}
