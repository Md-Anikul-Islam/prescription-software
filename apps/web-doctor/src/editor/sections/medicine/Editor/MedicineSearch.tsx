import { Planned } from "../../shared/Planned";

/**
 * Medicine search, grouped by generic: brand / form / strength / company,
 * usual brand first, allergy marker, frequent chips, no-guess Enter.
 */
export function MedicineSearch() {
  return (
    <div className="rxe-search">
      <input type="search" placeholder="Search medicine or generic…" disabled aria-label="Search medicine" />
      <Planned task="E-11">Results grouped by generic, usual brand first, allergy marker, frequent chips.</Planned>
    </div>
  );
}
