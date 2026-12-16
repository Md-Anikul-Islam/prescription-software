import { configure, reaction } from "mobx";
import type { RxContentV2 } from "../content";
import { loadPrefs, savePrefs } from "./editorPrefs";
import { EditorUi } from "./EditorUi";
import { RxDocument } from "./RxDocument";
import { VisitStore } from "./VisitStore";

// Every state change goes through an action (STATE_MANAGEMENT.md §4).
configure({ enforceActions: "observed" });

export type EditorRootInit = {
  doctorId: string;
  content?: RxContentV2;
};

/**
 * One store tree per open prescription. Create it when the visit opens,
 * call `start()` from an effect, and call the returned disposer on unmount.
 */
export class EditorRoot {
  readonly doctorId: string;
  readonly doc: RxDocument;
  readonly ui: EditorUi;
  readonly visit = new VisitStore();

  constructor(init: EditorRootInit) {
    this.doctorId = init.doctorId;
    this.doc = new RxDocument(init.content);
    this.ui = new EditorUi(loadPrefs(init.doctorId));
  }

  /** Starts side effects (prefs persistence; draft autosave comes with O-05). */
  start(): () => void {
    const stopPrefs = reaction(
      () => this.ui.prefs,
      (prefs) => savePrefs(this.doctorId, prefs),
      { delay: 300 },
    );
    return () => {
      stopPrefs();
    };
  }
}
