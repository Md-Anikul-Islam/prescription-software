import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { SectionCard } from "./SectionCard";

/** The pad: one or two columns of sections, from the doctor's screen layout. */
export const Pad = observer(function Pad() {
  const { ui } = useEditor();
  const columns = ui.columns;
  return (
    <div className={`rxe-pad cols-${columns.length}`}>
      {columns.map((keys, i) => (
        <div key={i} className="rxe-col">
          {keys.map((k) => (
            <SectionCard key={k} sectionKey={k} />
          ))}
        </div>
      ))}
    </div>
  );
});
