import { observer } from "mobx-react-lite";
import { useClinicalSettings } from "../../../../catalog/clinical";
import { todayIso } from "../../shared/padFormat";
import type { SectionEditorProps } from "../../types";
import { afterDaysBn } from "../format";
import { FU_DAY_CHIPS } from "../meta";
import { addDays } from "../model";

/** Day chips: picking one sets the days and the computed date. The list comes from admin settings. */
export const DayChips = observer(function DayChips({ doc }: SectionEditorProps) {
  const { followUpDays } = useClinicalSettings();
  const fu = doc.content.fu;
  const days = followUpDays.length ? followUpDays : FU_DAY_CHIPS;
  return (
    <div className="rxe-field">
      <span>Come back after</span>
      <div className="rxe-chips">
        {days.map((d) => {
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
