import { observer } from "mobx-react-lite";
import { useMemo, useState } from "react";
import { useCatalog } from "../../../catalog/catalog";
import { allowedContent, leftOutText } from "../../../catalog/blocklist";
import { contentForGroup, countItems, groupItems, groupStatus, type GroupContent } from "../../../groups/apply";
import { deleteGroup, markGroupUsed, renameGroup, useDoctorGroups } from "../../../groups/store";
import { useToast } from "../../../lib/toast";
import { getOrgPublicCached } from "../../../lib/orgControls";
import { confirmSameGenericAdds } from "../../sections/medicine/confirmSameGeneric";
import { getModule, type SectionKey } from "../../sections";
import { useEditor } from "../../store/context";
import { GroupCard, type GroupView } from "./GroupCard";
import { ownView, presetViews } from "./useTemplates";

type Owner = "all" | "mine" | "preset";

/**
 * The Groups tab of a section (FEATURE_PLAN §3.4): the doctor's own groups for
 * this section (most used first), then the platform's preset groups for their
 * specialty. A group can be made from nothing (the builder) or from what is
 * written; each one shows how much of it is written, and adds or removes.
 */
export const GroupsTab = observer(function GroupsTab({ section }: { section: SectionKey }) {
  const { doc, visit } = useEditor();
  const { toast } = useToast();
  const { list: mine, ready } = useDoctorGroups();
  const { index } = useCatalog();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState<Owner>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const title = getModule(section).def.title;
  const lower = title.toLowerCase();

  const own = useMemo(() => mine.filter((g) => g.section === section).map(ownView), [mine, section]);
  const presets = useMemo(() => presetViews(index, section), [index, section]);

  const needle = q.trim().toLowerCase();
  const matches = (g: GroupView) =>
    !needle || g.name.toLowerCase().includes(needle) || groupItems(g.content).some((i) => i.text.toLowerCase().includes(needle));
  const shown = [...(owner === "preset" ? [] : own), ...(owner === "mine" ? [] : presets)].filter(matches);
  const written = doc.count(section);

  const create = (fromWritten: boolean) =>
    visit.openBuilder({
      section,
      name: fromWritten ? undefined : q.trim() || undefined,
      content: fromWritten ? contentForGroup(doc.content, section) : undefined,
    });

  const apply = async (g: GroupView, chosen: GroupContent, replace: boolean) => {
    const { content, dropped } = allowedContent(chosen);
    if (dropped.length && !countItems(content)) {
      toast(`“${g.name}” was not added. ${leftOutText(dropped)}`, "err");
      return;
    }
    if (replace && written > 0 && !window.confirm(`Replace the ${written} item(s) in ${title} with “${g.name}”?`)) return;
    if (!(await confirmSameGenericAdds(replace && section === "rx" ? [] : doc.content.rx, content.rx))) return;
    const n = doc.applyGroup(g.name, content, { replace: replace ? section : undefined, groupId: g.id });
    if (g.owner === "mine") markGroupUsed(g.id);
    const said = n ? `“${g.name}”: ${n} added to ${title}` : `Everything ${dropped.length ? "else " : ""}in “${g.name}” is already written`;
    if (dropped.length) toast(`${said}. ${leftOutText(dropped)}`, "err");
    else toast(said, n ? "ok" : "info");
  };

  const remove = (g: GroupView) => {
    const n = doc.removeGroup(g.name, g.content, g.id);
    toast(n ? `“${g.name}”: ${n} removed from ${title}. Undo is in the bottom bar.` : `Nothing of “${g.name}” is written`, n ? "ok" : "info");
  };

  return (
    <div className="rxe-panel-stack rxe-groups">
      <div className="rxe-groups-top">
        {own.length + presets.length > 0 && (
          <input className="rxe-input" type="search" value={q} placeholder={`Search ${lower} groups`} aria-label="Search groups" onChange={(e) => setQ(e.target.value)} />
        )}
        {getOrgPublicCached().features.doctorItems !== false ? (
          <>
            <button type="button" className="rxe-btn is-primary" onClick={() => create(false)}>
              + New group
            </button>
            {written > 0 && (
              <button type="button" className="rxe-btn" onClick={() => create(true)} title={`Make a group of the ${written} item(s) written in ${title}`}>
                Save the {written} written as group
              </button>
            )}
          </>
        ) : null}
      </div>

      {own.length > 0 && presets.length > 0 && (
        <div className="rxe-chips" role="radiogroup" aria-label="Whose groups">
          {(["all", "mine", "preset"] as const).map((o) => (
            <button key={o} type="button" role="radio" aria-checked={owner === o} className={`rxe-chip${owner === o ? " is-on" : ""}`} onClick={() => setOwner(o)}>
              {o === "all" ? `All ${own.length + presets.length}` : o === "mine" ? `Mine ${own.length}` : `Presets ${presets.length}`}
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 ? (
        <ul className="rxe-gcards">
          {shown.map((g) => (
            <GroupCard
              key={`${g.owner}:${g.id}`}
              group={g}
              open={openId === g.id}
              status={groupStatus(doc.content, allowedContent(g.content).content)}
              onToggle={() => setOpenId(openId === g.id ? null : g.id)}
              replaceLabel={`Replace ${lower}`}
              onApply={(content, replace) => apply(g, content, replace)}
              onRemove={() => remove(g)}
              onEdit={
                getOrgPublicCached().features.doctorItems === false
                  ? undefined
                  : () =>
                      visit.openBuilder(
                        g.owner === "mine" ? { section, id: g.id, name: g.name, content: g.content } : { section, name: g.name, content: g.content },
                      )
              }
              onRename={g.owner === "mine" && getOrgPublicCached().features.doctorItems !== false ? (name) => renameGroup(g.id, name) : undefined}
              onDelete={
                g.owner === "mine" && getOrgPublicCached().features.doctorItems !== false
                  ? () => window.confirm(`Delete the group “${g.name}”?`) && deleteGroup(g.id)
                  : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <div className="rxe-empty-box rxe-groups-empty">
          {needle ? (
            <>
              <p>No group matches “{q.trim()}”.</p>
              {getOrgPublicCached().features.doctorItems !== false ? (
                <button type="button" className="rxe-btn is-primary" onClick={() => create(false)}>
                  + Create group “{q.trim()}”
                </button>
              ) : null}
            </>
          ) : (
            <>
              <p>{ready ? `No ${lower} groups yet.` : "Loading groups…"}</p>
              <p className="rxe-muted">
                A group is a set of {lower} items you often write together, such as everything for viral fever. One click adds them all.
              </p>
              {getOrgPublicCached().features.doctorItems !== false ? (
              <div className="rxe-groups-empty-actions">
                <button type="button" className="rxe-btn is-primary" onClick={() => create(false)}>
                  + Create {lower} group
                </button>
                {written > 0 && (
                  <button type="button" className="rxe-btn" onClick={() => create(true)}>
                    Make a group of the {written} written
                  </button>
                )}
              </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
});
