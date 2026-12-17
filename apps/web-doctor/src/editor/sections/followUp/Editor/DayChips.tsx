import { observer } from "mobx-react-lite";
import { todayIso } from "../../shared/padFormat";
import type { SectionEditorProps } from "../../types";
import { afterDaysBn } from "../format";
import { FU_DAY_CHIPS } from "../meta";
import { addDays } from "../model";

/** Day chips: picking one sets the days and the computed date. */
export const DayChips = observer(function DayChips({ doc }: SectionEditorProps) {
  const fu = doc.content.fu;
  return (
    <div className="rxe-field">
      <span>Come back after</span>
      <div className="rxe-chips">
        {FU_DAY_CHIPS.map((d) => {
          const on = fu?.days === d;
          return (
            <button
              key={d}
              type="button"
              className={`rxe-chip${on ? " is-on" : ""}`}
              aria-pressed={on}
              lang="bn"
              onClick={() => doc.setFollowUp(on ? { days: undefined, date: undefined } : { days: d, date: addDays(todayIso(), d) })}
            >
              {afterDaysBn(d)}
            </button>
          );
        })}
      </div>
    </div>
  );
});
