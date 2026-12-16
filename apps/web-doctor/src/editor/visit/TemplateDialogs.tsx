import { observer } from "mobx-react-lite";
import { useState } from "react";
import { contentForGroup, countItems, summary, type GroupContent } from "../../groups/apply";
import { deleteGroup, markGroupUsed, renameGroup, saveGroup, useDoctorGroups } from "../../groups/store";
import { useToast } from "../../lib/toast";
import { GroupCard, type GroupView } from "../components/groups/GroupCard";
import { useEditor } from "../store/context";
import { Modal } from "./Modal";

/**
 * Whole-prescription templates: a group whose section is "all" (see
 * groups/apply.ts). Kept with the doctor's groups, so they work offline and
 * follow the doctor to their other computers.
 */

/** Name the current prescription and keep it as a template. */
export const SaveTemplateDialog = observer(function SaveTemplateDialog() {
  const { visit, doc } = useEditor();
  const { toast } = useToast();
  const { list } = useDoctorGroups();
  const [name, setName] = useState(doc.content.dx[0]?.label ?? "");
  const content = contentForGroup(doc.content, "all");
  const n = countItems(content);
  const same = list.find((g) => g.section === "all" && g.name.toLowerCase() === name.trim().toLowerCase());

  const save = () => {
    if (!name.trim() || !n) return;
    saveGroup({ id: same?.id, section: "all", name, content });
    toast(`Template “${name.trim()}” saved`, "ok");
    visit.close();
  };

  return (
    <Modal
      title="Save as template"
      onClose={visit.close}
      footer={
        <>
          <button type="button" className="rxe-btn" onClick={visit.close}>
            Cancel
          </button>
          <button type="button" className="rxe-btn is-primary" disabled={!name.trim() || !n} onClick={save}>
            {same ? "Replace template" : "Save template"}
          </button>
        </>
      }
    >
      <div className="rxe-panel-stack">
        {!n ? (
          <p className="rxe-error">Write the prescription first, then save it as a template.</p>
        ) : (
          <>
            <label className="rxe-field">
              <span>Template name</span>
              <input
                className="rxe-input rxe-input-lg"
                autoFocus
                value={name}
                placeholder="e.g. Viral fever adult"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && save()}
              />
            </label>
            <p className="rxe-muted">Keeps: {summary(content)}. This visit's vitals, report values and follow-up date are left out.</p>
            {same && <p className="rxe-warn">A template with this name exists and will be replaced.</p>}
          </>
        )}
      </div>
    </Modal>
  );
});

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
        {templates.length === 0 ? (
          <div className="rxe-empty-box">
            <p>{ready ? "No templates yet." : "Loading templates…"}</p>
            <p className="rxe-muted">Write a prescription you use often, then press “Save as template” at the bottom.</p>
          </div>
        ) : (
          <>
            <input className="rxe-input" type="search" autoFocus value={q} placeholder="Search templates" onChange={(e) => setQ(e.target.value)} />
            <ul className="rxe-gcards">
              {shown.map((t) => (
                <GroupCard
                  key={t.id}
                  group={t}
                  open={openId === t.id}
                  onToggle={() => setOpenId(openId === t.id ? null : t.id)}
                  addLabel="Add to prescription"
                  replaceLabel="Replace prescription"
                  onApply={(content, replace) => apply(t, content, replace)}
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
