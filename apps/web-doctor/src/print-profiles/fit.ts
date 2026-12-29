/** Smallest the examination pictures get, as a share of their usual size: their labels must stay readable. */
const SMALLEST = 0.55;

/**
 * Shrinks the examination pictures until the prescription fits one page.
 * Returns false when it is still too long: it then takes more pages
 * (pages.ts). `root` holds a laid-out sheet (render.ts).
 */
export function fitPictures(root: HTMLElement, heightMm: number): boolean {
  const sheet = root.querySelector<HTMLElement>(".pp-sheet");
  if (!sheet) return true;
  // offsetHeight ignores the preview's scaling. One pixel for rounding.
  const fits = () => sheet.offsetHeight <= (heightMm * 96) / 25.4 + 1;
  sheet.style.removeProperty("--pp-picture");
  if (fits()) return true;
  if (!sheet.querySelector(".pp-diagrams .is-picture")) return false;
  for (let size = 0.95; size >= SMALLEST - 0.001; size -= 0.05) {
    sheet.style.setProperty("--pp-picture", size.toFixed(2));
    if (fits()) return true;
  }
  return false;
}
