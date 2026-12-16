import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatAdvice } from "../format";

/** Advice List tab: bilingual search (BN / EN / Banglish) and dictation. */
export const AdviceEditor = observer(function AdviceEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <Planned task="E-09">Search advice in Bangla, English or Banglish; mic for dictation.</Planned>
      <ItemRows format={formatAdvice} listKey="adv" {...props} />
    </div>
  );
});
