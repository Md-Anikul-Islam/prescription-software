import { observer } from "mobx-react-lite";
import { useState } from "react";
import { applyGroup, contentForGroup, countItems, groupItems, summary, type GroupContent, type GroupSection } from "../../../groups/apply";
import { deleteGroup, markGroupUsed, saveGroup, useDoctorGroups } from "../../../groups/store";
import { allowedContent, leftOutText } from "../../../catalog/blocklist";
import { useToast } from "../../../lib/toast";
import { getOrgPublicCached } from "../../../lib/orgControls";
import { emptyContent } from "../../content";
import { CORE_SECTIONS, getModule, type SectionKey } from "../../sections";
import { EditorScope, useEditor } from "../../store/context";
import { EditorRoot } from "../../store/EditorRoot";
import type { BuilderInit } from "../../store/VisitStore";
import { sectionLabel } from "./useTemplates";
import { confirmSameGenericAdds } from "../../sections/medicine/confirmSameGeneric";
import { Modal } from "../../visit/Modal";

/** The sections a group of each kind is built from. */
function builderSections(section: GroupSection, offered: SectionKey[], content?: GroupContent): SectionKey[] {
  if (section === "all") return offered;
  // A section's group holds that section only. Medicine groups saved earlier
  // with advice or a follow-up keep them.
  if (section === "rx") return ["rx", ...(content?.adv?.length ? (["adv"] as const) : []), ...(content?.fu ? (["fu"] as const) : [])];
  return [section];
}

const kindName = (section: GroupSection) => (section === "all" ? "template" : `${getModule(section).def.title.toLowerCase()} group`);

/**
 * Builds or edits a group or a template without touching the prescription
 * (FEATURE_PLAN §3.4). It runs the real section editors (search, presets,
 * dose and duration) on a scratch prescription of its own, so a group is made
 * the same way a prescription is written.
 *
 * Opened from a section, it builds that section's group and shows nothing
 * else. Opened as a new template, the doctor chooses what it fills: all
 * sections or one. A one-section template is that section's group, so it is
 * also in the section's Groups tab.
 */
export const GroupBuilder = observer(function GroupBuilder({ init }: { init: BuilderInit }) {
  const main = useEditor();
  const { toast } = useToast();
  const { list } = useDoctorGroups();
  const asTemplate = init.section === "all";
  const editing = !!init.id;
  const [section, setSection] = useState<GroupSection>(init.section);
  // Physiotherapy and diet only where the doctor uses them, or the template already has them.
  const offered = CORE_SECTIONS.filter(({ def }) => !def.noGroups && (!def.specialties || !main.ui.isHidden(def.key) || !!(init.content as Record<string, unknown[]> | undefined)?.[def.key]?.length)).map((m) => m.def.key);
  const sections = builderSections(section, offered, asTemplate ? undefined : init.content);
  const [scratch] = useState(() => {
    const start = init.content ? applyGroup(emptyContent(), init.content).content : emptyContent();
    const root = new EditorRoot({ doctorId: main.doctorId, content: start, specialty: main.specialty, forGroup: true });
    root.ui.open(sections[0], "list");
    return root;
  });
  const [tab, setTab] = useState<SectionKey>(sections[0]);
  const [name, setName] = useState(init.name ?? "");

  const content: GroupContent = contentForGroup(scratch.doc.content, section, { withExtras: !asTemplate });
  const n = countItems(content);
  const leftOut = asTemplate && section !== "all" ? groupItems(contentForGroup(scratch.doc.content, "all")).filter((i) => i.key !== section).length : 0;
  const kind = asTemplate ? "template" : kindName(section);
  const clash = list.find((g) => g.section === section && g.id !== init.id && g.name.trim().toLowerCase() === name.trim().toLowerCase());
  const canSave = !!name.trim() && n > 0;
  const Editor = getModule(tab).Editor;

  const pick = (key: SectionKey) => {
    setTab(key);
    scratch.ui.open(key, "list");
  };

  const choose = (s: GroupSection) => {
    setSection(s);
    if (s !== "all") pick(s);
  };

  const save = async (andApply: boolean) => {
    if (getOrgPublicCached().features.doctorItems === false) {
      toast("Templates, groups, and My items are locked by the administrator", "err");
      return;
    }
    if (!canSave) return;
    if (clash && !window.confirm(`A ${kind} named “${clash.name}” exists. Replace it?`)) return;
    const { content: allowed, dropped } = allowedContent(content);
    const applyNow = andApply && (await confirmSameGenericAdds(main.doc.content.rx, allowed.rx));
    const id = init.id ?? clash?.id;
    if (init.id && clash) deleteGroup(clash.id);
    const g = saveGroup({ id, section, name, content });
    if (applyNow) {
      const added = main.doc.applyGroup(g.name, allowed, { groupId: g.id });
      markGroupUsed(g.id);
      const said = `“${g.name}” saved and ${added} item${added === 1 ? "" : "s"} added`;
      toast(dropped.length ? `${said}. ${leftOutText(dropped)}` : said, dropped.length ? "err" : "ok");
    } else {
      toast(
        `${asTemplate ? "Template" : "Group"} “${g.name}” ${editing ? "updated" : "saved"}${asTemplate && section !== "all" ? `, also in ${getModule(section).def.title} groups` : ""}`,
        "ok",
      );
    }
    main.visit.close();
  };

  const remove = () => {
    if (!init.id || !window.confirm(`Delete the ${kind} “${init.name}”?`)) return;
    deleteGroup(init.id);
    toast(`“${init.name}” deleted`, "ok");
    main.visit.close();
  };

  const cancel = () => {
    if (n + leftOut > 0 && !editing && !window.confirm(`Close without saving this ${kind}?`)) return;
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
          {editing && (
            <button type="button" className="rxe-link is-danger" onClick={remove}>
              Delete {asTemplate ? "template" : "group"}
            </button>
          )}
          <button type="button" className="rxe-btn" onClick={cancel}>
            Cancel
          </button>
          {!editing && (
            <button type="button" className="rxe-btn" disabled={!canSave} onClick={() => save(true)}>
              Save and add to prescription
            </button>
          )}
          <button type="button" className="rxe-btn is-primary" disabled={!canSave} onClick={() => save(false)}>
            {editing ? "Save changes" : `Save ${asTemplate ? "template" : "group"}`}
          </button>
        </>
      }
    >
      <div className="rxe-builder">
        <div className="rxe-builder-top">
          <label className="rxe-field rxe-builder-name">
            <span>Name</span>
            <input
              className="rxe-input rxe-input-lg"
              autoFocus={!name}
              value={name}
              placeholder={section === "all" ? "e.g. Viral fever adult" : "e.g. Viral fever"}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save(false)}
            />
            {clash && <small className="rxe-warn">A {kind} with this name exists; saving replaces it.</small>}
          </label>
          {asTemplate && !editing && (
            <label className="rxe-field">
              <span>Template for</span>
              <select className="rxe-input rxe-input-lg" value={section} onChange={(e) => choose(e.target.value as GroupSection)}>
                <option value="all">All sections</option>
                {offered.map((key) => (
                  <option key={key} value={key}>
                    {getModule(key).def.title} only
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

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
        {leftOut > 0 && (
          <p className="rxe-warn rxe-builder-note">
            Only {sectionLabel(section)} is saved. {leftOut} item{leftOut === 1 ? "" : "s"} in other sections {leftOut === 1 ? "is" : "are"} left out.
          </p>
        )}
        {section === "all" && <p className="rxe-muted rxe-builder-note">Vitals, report values and a follow-up date are not kept in a template: they belong to each visit.</p>}
      </div>
    </Modal>
  );
});
