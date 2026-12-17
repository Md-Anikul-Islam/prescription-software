import { observer } from "mobx-react-lite";
import { useState } from "react";
import { groupStatus, summary, type GroupContent } from "../../groups/apply";
import { deleteGroup, markGroupUsed, renameGroup, useDoctorGroups } from "../../groups/store";
import { useToast } from "../../lib/toast";
import { GroupCard, type GroupView } from "../components/groups/GroupCard";
import { useEditor } from "../store/context";
import { Modal } from "./Modal";

/**
 * Whole-prescription templates: a group whose section is "all" (see
 * groups/apply.ts). Kept with the doctor's groups, so they work offline and
 * follow the doctor to their other computers.
 */

/** Pick a template: add it to what is written, or replace the prescription with it. */
export const TemplatesDialog = observer(function TemplatesDialog() {
  const { visit, doc } = useEditor();
  const { toast } = useToast();
  const { list, ready } = useDoctorGroups();
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const templates: GroupView[] = list
    .filter((g) => g.section === "all")
    .map((g) => ({ id: g.id, name: g.name, owner: "mine" as const, content: g.content, useCount: g.useCount }));
  const needle = q.trim().toLowerCase();
  const shown = templates.filter((t) => `${t.name} ${summary(t.content)}`.toLowerCase().includes(needle));

  const apply = (t: GroupView, content: GroupContent, replace: boolean) => {
    if (replace && !doc.isEmpty && !window.confirm(`Replace what is written now with “${t.name}”? Vitals and report values stay.`)) return;
    const n = doc.applyGroup(t.name, content, { replace: replace ? "all" : undefined, groupId: t.id });
    markGroupUsed(t.id);
    toast(n ? `“${t.name}” applied: ${n} item${n === 1 ? "" : "s"}. Undo is in the bottom bar.` : `Everything in “${t.name}” is already written`, n ? "ok" : "info");
    visit.close();
  };

  return (
    <Modal title="My templates" onClose={visit.close} wide>
      <div className="rxe-panel-stack">
        <div className="rxe-groups-top">
          {templates.length > 0 && (
            <input className="rxe-input" type="search" autoFocus value={q} placeholder="Search templates" onChange={(e) => setQ(e.target.value)} />
          )}
          <button type="button" className="rxe-btn is-primary" onClick={() => visit.openBuilder({ section: "all", name: q.trim() || undefined })}>
            + New template
          </button>
        </div>
        {templates.length === 0 ? (
          <div className="rxe-empty-box">
            <p>{ready ? "No templates yet." : "Loading templates…"}</p>
            <p className="rxe-muted">
              A template is a whole prescription you often write: complaints, diagnosis, medicines, advice and follow-up. Build one with “New
              template”, or write a prescription and press “Save as template” at the bottom.
            </p>
          </div>
        ) : (
          <>
            <ul className="rxe-gcards">
              {shown.map((t) => (
                <GroupCard
                  key={t.id}
                  group={t}
                  open={openId === t.id}
                  onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                  addLabel="Add to prescription"
                  replaceLabel="Replace prescription"
                  status={groupStatus(doc.content, t.content)}
                  onApply={(content, replace) => apply(t, content, replace)}
                  onRemove={() => {
                    const n = doc.removeGroup(t.name, t.content, t.id);
                    toast(`“${t.name}” removed${n ? `: ${n} item${n === 1 ? "" : "s"}` : ""}. Undo is in the bottom bar.`, "ok");
                  }}
                  onEdit={() => visit.openBuilder({ section: "all", id: t.id, name: t.name, content: t.content })}
                  onRename={(name) => renameGroup(t.id, name)}
                  onDelete={() => window.confirm(`Delete template “${t.name}”?`) && deleteGroup(t.id)}
                />
              ))}
            </ul>
            {!shown.length && <p className="rxe-muted">No template matches “{q.trim()}”.</p>}
          </>
        )}
      </div>
    </Modal>
  );
});
