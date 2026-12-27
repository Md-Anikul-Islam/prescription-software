import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { ProfileListCard, useProfileLists } from "./ProfileListCard";
import { SectionCard } from "./SectionCard";

/**
 * The pad: one or two columns of sections, from the doctor's screen layout.
 * The doctor's own list sections (from the default print profile) follow the
 * core sections of the column they print in.
 */
export const Pad = observer(function Pad({ chamberId }: { chamberId?: string | null }) {
  const { doc, ui } = useEditor();
  const columns = ui.columns((k) => doc.count(k) > 0);
  const lists = useProfileLists(chamberId);
  return (
    <div className={`rxe-pad cols-${columns.length}`}>
      {columns.map((keys, i) => (
        <div key={i} className="rxe-col">
          {keys.map((k) => (
            <SectionCard key={k} sectionKey={k} />
          ))}
          {lists
            .filter((l) => columns.length === 1 || l.column === i)
            .map((l) => (
              <ProfileListCard key={l.id} list={l} />
            ))}
        </div>
      ))}
    </div>
  );
});
