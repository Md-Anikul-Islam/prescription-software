/** Catalogue form ("Tablet", "Syrup"…) to the pad's short form key. */
export function normalizeForm(form: string): string {
  const f = form.trim().toLowerCase();
  if (!f) return "";
  if (f.startsWith("tab")) return "tab";
  if (f.startsWith("cap")) return "cap";
  if (f.startsWith("syr")) return "syrup";
  if (f.startsWith("susp")) return "susp";
  if (f.startsWith("inj")) return "inj";
  if (f.includes("drop")) return "drop";
  if (f.startsWith("cream")) return "cream";
  if (f.startsWith("oint")) return "oint";
  if (f.includes("inhal")) return "inhaler";
  if (f.startsWith("supp")) return "supp";
  return f;
}

/** The dose unit that goes with a form. */
export function unitForForm(form: string): string {
  switch (form) {
    case "syrup":
    case "susp":
      return "teaspoon";
    case "drop":
      return "drop";
    case "inhaler":
      return "puff";
    case "inj":
    case "cream":
    case "oint":
      return "";
    default:
      return "tablet";
  }
}
