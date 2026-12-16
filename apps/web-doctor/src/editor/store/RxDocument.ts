import { makeAutoObservable, toJS } from "mobx";
import { emptyContent, type RxContentV2 } from "../content";
import type { SectionKey } from "../sections";

/**
 * The prescription being edited. Holds data in the `RxContentV2` shape, so
 * saving needs no mapping (STATE_MANAGEMENT.md §4). Item-editing actions
 * arrive with the section editors (E-03 onward).
 */
export class RxDocument {
  content: RxContentV2;

  constructor(initial?: RxContentV2) {
    this.content = initial ? structuredClone(initial) : emptyContent();
    makeAutoObservable(this, {}, { autoBind: true });
  }

  /** Item count for a section header. Reads only that section. */
  count(key: SectionKey): number {
    const c = this.content;
    switch (key) {
      case "oe": {
        const hasVitals = Object.values(c.oe.vitals).some(Boolean);
        return c.oe.findings.length + (hasVitals ? 1 : 0);
      }
      case "fu":
        return c.fu && (c.fu.date || c.fu.days || c.fu.texts.length) ? 1 : 0;
      default:
        return c[key].length;
    }
  }

  get total(): number {
    return (["cc", "hx", "oe", "inv", "dx", "rx", "plan", "adv", "fu"] as const).reduce(
      (n, k) => n + this.count(k),
      0,
    );
  }

  replace(content: RxContentV2) {
    this.content = structuredClone(content);
  }

  /** Plain snapshot for save, autosave and print. */
  toContent(): RxContentV2 {
    return toJS(this.content);
  }
}
