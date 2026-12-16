import { observer } from "mobx-react-lite";
import { useState } from "react";
import { applyGroup, contentForGroup, countItems, summary, type GroupContent, type GroupSection } from "../../../groups/apply";
import { deleteGroup, markGroupUsed, saveGroup, useDoctorGroups } from "../../../groups/store";
import { useToast } from "../../../lib/toast";
import { emptyContent } from "../../content";
import { CORE_SECTIONS, getModule, type SectionKey } from "../../sections";
import { EditorScope, useEditor } from "../../store/context";
import { EditorRoot } from "../../store/EditorRoot";
import type { BuilderInit } from "../../store/VisitStore";
import { Modal } from "../../visit/Modal";

/** The sections a group of each kind is built from. */
function builderSections(section: GroupSection): SectionKey[] {
  if (section === "all") return CORE_SECTIONS.map((m) => m.def.key);
  if (section === "rx") return ["rx", "adv", "fu"];
  return [section];
}

const kindName = (section: GroupSection) => (section === "all" ? "template" : `${getModule(section).def.title.toLowerCase()} group`);

/**
 * Builds or edits a group or a template without touching the prescription
 * (FEATURE_PLAN §3.4). It runs the real section editors (search, presets,
 * dose and duration) on a scratch prescription of its own, so a group is made
 * the same way a prescription is written.
 */
export const GroupBuilder = observer(function GroupBuilder({ init }: { init: BuilderInit }) {
  const main = useEditor();
  const { toast } = useToast();
  const { list } = useDoctorGroups();
  const sections = builderSections(init.section);
  const [scratch] = useState(() => {
    const start = init.content ? applyGroup(emptyContent(), init.content).content : emptyContent();
    const root = new EditorRoot({ doctorId: main.doctorId, content: start });
    root.ui.open(sections[0], "list");
    return root;
  });
  const [tab, setTab] = useState<SectionKey>(sections[0]);
  const [name, setName] = useState(init.name ?? "");

  const content: GroupContent = contentForGroup(scratch.doc.content, init.section, { withExtras: true });
  const n = countItems(content);
  const kind = kindName(init.section);
  const clash = list.find((g) => g.section === init.section && g.id !== init.id && g.name.trim().toLowerCase() === name.trim().toLowerCase());
  const editing = !!init.id;
  const canSave = !!name.trim() && n > 0;
  const Editor = getModule(tab).Editor;

  const pick = (key: SectionKey) => {
    setTab(key);
    scratch.ui.open(key, "list");
  };

  const save = (andApply: boolean) => {
    if (!canSave) return;
    if (clash && !window.confirm(`A ${kind} named “${clash.name}” exists. Replace it?`)) return;
    const id = init.id ?? clash?.id;
    if (init.id && clash) deleteGroup(clash.id);
    const g = saveGroup({ id, section: init.section, name, content });
    if (andApply) {
      const added = main.doc.applyGroup(g.name, content, { groupId: g.id });
      markGroupUsed(g.id);
      toast(`“${g.name}” saved and ${added} item${added === 1 ? "" : "s"} added`, "ok");
    } else {
      toast(`${init.section === "all" ? "Template" : "Group"} “${g.name}” ${editing ? "updated" : "saved"}`, "ok");
    }
    main.visit.close();
  };

  const cancel = () => {
    if (n > 0 && !editing && !window.confirm(`Close without saving this ${kind}?`)) return;
    main.visit.close();
  };

  return (
    <Modal
      title={`${editing ? "Edit" : "New"} ${kind}`}
      onClose={cancel}
      full
      dismissable={false}
      footer={
        <>
          <span className="rxe-muted">{n ? `Keeps: ${summary(content)}` : `Add the items this ${kind} should hold.`}</span>
          <button type="button" className="rxe-btn" onClick={cancel}>
            Cancel
          </button>
          {!editing && (
            <button type="button" className="rxe-btn" disabled={!canSave} onClick={() => save(true)}>
              Save and add to prescription
            </button>
          )}
          <button type="button" className="rxe-btn is-primary" disabled={!canSave} onClick={() => save(false)}>
            {editing ? "Save changes" : `Save ${init.section === "all" ? "template" : "group"}`}
          </button>
        </>
      }
    >
      <div className="rxe-builder">
        <label className="rxe-field rxe-builder-name">
          <span>Name</span>
          <input
            className="rxe-input rxe-input-lg"
            autoFocus={!name}
            value={name}
            placeholder={init.section === "all" ? "e.g. Viral fever adult" : "e.g. Viral fever"}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save(false)}
          />
          {clash && <small className="rxe-warn">A {kind} with this name exists; saving replaces it.</small>}
        </label>

        <div className={`rxe-builder-main${sections.length > 1 ? " has-nav" : ""}`}>
          {sections.length > 1 && (
            <nav className="rxe-builder-nav" aria-label="Sections">
              {sections.map((key) => {
                const count = scratch.doc.count(key);
                return (
                  <button key={key} type="button" className={`rxe-builder-tab${tab === key ? " is-on" : ""}`} aria-current={tab === key} onClick={() => pick(key)}>
                    <span>{getModule(key).def.title}</span>
                    {count > 0 && <span className="rxe-tab-count">{count}</span>}
                  </button>
                );
              })}
            </nav>
          )}
          <section className="rxe-builder-editor" aria-label={getModule(tab).def.title}>
            <EditorScope root={scratch}>
              <Editor doc={scratch.doc} ui={scratch.ui} />
            </EditorScope>
          </section>
        </div>
        {init.section === "all" && <p className="rxe-muted rxe-builder-note">Vitals, report values and a follow-up date are not kept in a template: they belong to each visit.</p>}
      </div>
    </Modal>
  );
});
