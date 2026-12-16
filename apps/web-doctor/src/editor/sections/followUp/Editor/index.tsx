import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { daysBetween, todayIso } from "../../shared/padFormat";
import type { SectionEditorProps } from "../../types";
import { formatFollowUp } from "../format";
import { FU_TEXTS } from "../suggestions";
import { DayChips } from "./DayChips";

/** Follow-up: day chips or a date, and phrases such as “রিপোর্ট সহ আসবেন”. */
export const FollowUpEditor = observer(function FollowUpEditor(props: SectionEditorProps) {
  const { doc } = props;
  const fu = doc.content.fu;
  const texts = fu?.texts ?? [];
  return (
    <div className="rxe-panel-stack">
      <DayChips {...props} />
      <label className="rxe-field">
        <span>Or pick a date</span>
        <input
          className="rxe-input"
          type="date"
          min={todayIso()}
          value={fu?.date ?? ""}
          onChange={(e) => {
            const date = e.target.value || undefined;
            const days = date ? daysBetween(todayIso(), date) : undefined;
            doc.setFollowUp({ date, days: days && days > 0 ? days : undefined });
          }}
        />
      </label>
      <div className="rxe-field">
        <span>Add a line</span>
        <div className="rxe-chips">
          {FU_TEXTS.map((t) => {
            const on = texts.includes(t);
            return (
              <button
                key={t}
                type="button"
                lang="bn"
                className={`rxe-chip${on ? " is-on" : ""}`}
                aria-pressed={on}
                onClick={() => doc.setFollowUp({ texts: on ? texts.filter((x) => x !== t) : [...texts, t] })}
              >
                {t}
              </button>
            );
          })}
        </div>
      </div>
      <ItemRows format={formatFollowUp} {...props} empty="No follow-up yet." />
      {fu && (
        <button type="button" className="rxe-link" onClick={() => doc.setFollowUp({ date: undefined, days: undefined, texts: [] })}>
          Clear follow-up
        </button>
      )}
    </div>
  );
});
