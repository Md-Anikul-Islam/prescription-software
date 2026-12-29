import { observer } from "mobx-react-lite";
import { useEditor } from "../../../store/context";
import { DIAGRAMS } from "../diagrams";
import { figures } from "../forms";
import { markedSvg } from "./pictures";

/** A little under the printed size, which is 3.78 px to the mm. */
const PX_PER_MM = 3.2;

/** The pictures that will print, with their marks, under the findings on the pad. A click opens the picture. */
export const PadPictures = observer(function PadPictures() {
  const { doc, ui } = useEditor();
  const list = figures(doc.content);
  if (!list.length) return null;
  return (
    <div className="rxe-pad-pics">
      {list.map(({ id, mm, marks, formId, index }) => {
        const { title, wide } = DIAGRAMS[id];
        return (
          <button
            key={id}
            type="button"
            className={index != null && ui.isHighlighted("oe", index) ? "is-highlighted" : undefined}
            style={{ width: Math.round((mm ?? (wide ? 40 : 24)) * PX_PER_MM) }}
            title={`Edit ${title}`}
            aria-label={`Edit picture: ${title}`}
            onClick={() => ui.open("oe", `form:${formId}`, index)}
          >
            {/* Constant markup and numbers only: markedSvg never takes typed text. */}
            <span dangerouslySetInnerHTML={{ __html: markedSvg(id, marks, mm) }} />
          </button>
        );
      })}
    </div>
  );
});
