import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { rxAlerts, type RxAlert } from "./rxSafety";

/**
 * Safety alerts for the medicines written, at the top of the Rx editor: red
 * blocks saving until overridden with a reason, amber is asked about at save.
 */
export const RxSafety = observer(function RxSafety() {
  const { doc, visit } = useEditor();
  const alerts = rxAlerts(visit.patient, doc.content).filter((a) => a.severity !== "info");
  if (!alerts.length) return null;

  const override = (a: RxAlert) => {
    if (a.line == null) return;
    const reason = window.prompt(`${a.message}\n\nWhy is it safe to give? (kept in the prescription)`, "");
    if (reason?.trim()) doc.updateItem("rx", a.line, { allergyOverride: reason.trim() });
  };

  return (
    <ul className="rxe-safety" aria-label="Medicine safety alerts">
      {alerts.map((a) => (
        <li key={a.id} className={`is-${a.overridden ? "overridden" : a.severity}`}>
          <span>
            {a.message}
            {a.overridden && <small> · Overridden: {a.overridden}</small>}
          </span>
          {a.severity === "high" && a.line != null && (
            a.overridden ? (
              <button type="button" className="rxe-link" onClick={() => doc.updateItem("rx", a.line!, { allergyOverride: undefined })}>
                Undo override
              </button>
            ) : (
              <span className="rxe-safety-actions">
                <button type="button" className="rxe-link is-danger" onClick={() => doc.removeItem("rx", a.line!)}>
                  Remove medicine
                </button>
                <button type="button" className="rxe-link" onClick={() => override(a)}>
                  Give anyway…
                </button>
              </span>
            )
          )}
        </li>
      ))}
    </ul>
  );
});
