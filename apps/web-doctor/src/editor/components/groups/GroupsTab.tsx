import { observer } from "mobx-react-lite";
import { useMemo, useState } from "react";
import { useCatalog } from "../../../catalog/catalog";
import type { TermSection } from "../../../catalog/search";
import { contentForGroup, contentFromLabels, countItems, groupItems, type GroupContent } from "../../../groups/apply";
import { deleteGroup, markGroupUsed, renameGroup, saveGroup, useDoctorGroups } from "../../../groups/store";
import { useToast } from "../../../lib/toast";
import { getModule, type SectionKey } from "../../sections";
import { useEditor } from "../../store/context";
import { GroupCard, type GroupView } from "./GroupCard";

/** Editor sections that have platform preset groups in the catalogue. */
const PRESET_SECTION: Partial<Record<SectionKey, TermSection>> = {
  cc: "cc",
  hx: "hx",
  oe: "oe",
  inv: "inv",
  dx: "dx",
  plan: "plan",
  adv: "adv",
  fu: "fu",
};

type Owner = "all" | "mine" | "preset";

/**
 * The Groups tab of a section (FEATURE_PLAN §3.4): the doctor's own groups for
 * this section (most used first), then the platform's preset groups for their
 * specialty. Save what is in the section as a new group at the top.
 */
export const GroupsTab = observer(function GroupsTab({ section }: { section: SectionKey }) {
  const { doc } = useEditor();
  const { toast } = useToast();
  const { list: mine, ready } = useDoctorGroups();
  const { index } = useCatalog();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState<Owner>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const title = getModule(section).def.title;

  const own: GroupView[] = useMemo(
    () => mine.filter((g) => g.section === section).map((g) => ({ id: g.id, name: g.name, owner: "mine" as const, content: g.content, useCount: g.useCount })),
    [mine, section],
  );
  const presets: GroupView[] = useMemo(() => {
    const cat = PRESET_SECTION[section];
    if (!cat || !index) return [];
    return index
      .groupsFor(cat, 200)
      .map((g) => ({ id: g.id, name: g.name, owner: "preset" as const, content: contentFromLabels(section, g.items), specialty: g.specialty || undefined }))
      .filter((g) => countItems(g.content) > 0);
  }, [index, section]);

  const needle = q.trim().toLowerCase();
  const matches = (g: GroupView) =>
    !needle || g.name.toLowerCase().includes(needle) || groupItems(g.content).some((i) => i.text.toLowerCase().includes(needle));
  const shown = [...(owner === "preset" ? [] : own), ...(owner === "mine" ? [] : presets)].filter(matches);

  const apply = (g: GroupView, content: GroupContent, replace: boolean) => {
    if (replace && doc.count(section) > 0 && !window.confirm(`Replace the ${doc.count(section)} item(s) in ${title} with “${g.name}”?`)) return;
    const n = doc.applyGroup(g.name, content, { replace: replace ? section : undefined, groupId: g.id });
    if (g.owner === "mine") markGroupUsed(g.id);
    toast(n ? `“${g.name}”: ${n} added to ${title}` : `Everything in “${g.name}” is already written`, n ? "ok" : "info");
  };

  return (
    <div className="rxe-panel-stack rxe-groups">
      <SaveGroupForm section={section} existing={own} />

      {own.length + presets.length > 0 && (
        <div className="rxe-groups-filter">
          <input className="rxe-input" type="search" value={q} placeholder={`Search ${title.toLowerCase()} groups`} aria-label="Search groups" onChange={(e) => setQ(e.target.value)} />
          {own.length > 0 && presets.length > 0 && (
            <div className="rxe-chips" role="radiogroup" aria-label="Whose groups">
              {(["all", "mine", "preset"] as const).map((o) => (
                <button key={o} type="button" role="radio" aria-checked={owner === o} className={`rxe-chip${owner === o ? " is-on" : ""}`} onClick={() => setOwner(o)}>
                  {o === "all" ? `All ${own.length + presets.length}` : o === "mine" ? `Mine ${own.length}` : `Presets ${presets.length}`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {shown.length > 0 ? (
        <ul className="rxe-gcards">
          {shown.map((g) => (
            <GroupCard
              key={`${g.owner}:${g.id}`}
              group={g}
              open={openId === g.id}
              onToggle={() => setOpenId(openId === g.id ? null : g.id)}
              replaceLabel={`Replace ${title.toLowerCase()}`}
              onApply={(content, replace) => apply(g, content, replace)}
              onRename={g.owner === "mine" ? (name) => renameGroup(g.id, name) : undefined}
              onDelete={g.owner === "mine" ? () => window.confirm(`Delete the group “${g.name}”?`) && deleteGroup(g.id) : undefined}
            />
          ))}
        </ul>
      ) : (
        <div className="rxe-empty-box">
          {needle ? (
            <p>No group matches “{q.trim()}”.</p>
          ) : (
            <>
              <p>{ready ? `No ${title.toLowerCase()} groups yet.` : "Loading groups…"}</p>
              <p className="rxe-muted">Add the items you often write together in the {title} tab, then save them here as a group. Next time one click adds them all.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
});

/** "Save these N items as a group": names the section's current items and keeps them. */
const SaveGroupForm = observer(function SaveGroupForm({ section, existing }: { section: SectionKey; existing: GroupView[] }) {
  const { doc } = useEditor();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [withExtras, setWithExtras] = useState(false);
  const title = getModule(section).def.title;
  const content = contentForGroup(doc.content, section, { withExtras });
  const n = countItems(content);
  const same = existing.find((g) => g.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (doc.count(section) === 0) return null;

  const save = () => {
    if (!name.trim() || !n) return;
    if (same && !window.confirm(`A group named “${same.name}” exists. Replace it?`)) return;
    saveGroup({ id: same?.id, section, name, content });
    toast(`Group “${name.trim()}” saved`, "ok");
    setName("");
  };

  return (
    <form
      className="rxe-gsave"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="rxe-field">
        <span>
          Save the {n} item{n === 1 ? "" : "s"} in {title} as a group
        </span>
        <span className="rxe-gsave-row">
          <input className="rxe-input" value={name} placeholder="Group name, e.g. Viral fever" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="rxe-btn is-primary" disabled={!name.trim() || !n}>
            {same ? "Replace" : "Save"}
          </button>
        </span>
      </label>
      {section === "rx" && (doc.content.adv.length > 0 || !!doc.content.fu) && (
        <label className="rxe-check">
          <input type="checkbox" checked={withExtras} onChange={(e) => setWithExtras(e.target.checked)} />
          <span>Also keep the advice and follow-up with these medicines</span>
        </label>
      )}
    </form>
  );
});
