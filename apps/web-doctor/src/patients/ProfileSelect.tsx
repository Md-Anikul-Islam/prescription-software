import type { ProfileChoice } from "./pastSheet";

/** "Print profile: [Saved default ▾]". Choosing one here does not change the saved default. */
export function ProfileSelect({ value }: { value: ProfileChoice }) {
  const { profiles, chambers, choice, setChoice } = value;
  const groups = chambers.map((c) => ({ c, list: profiles.filter((p) => p.chamberId === c.id) })).filter((g) => g.list.length);
  const options = (list: typeof profiles) =>
    list.map((p) => (
      <option key={p.id} value={p.id}>
        {p.name}
      </option>
    ));
  return (
    <label className="pt-profile">
      Print profile
      <select className="pt-select" value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="">Saved default</option>
        {groups.length === 1
          ? options(groups[0].list)
          : groups.map((g) => (
              <optgroup key={g.c.id} label={g.c.name}>
                {options(g.list)}
              </optgroup>
            ))}
      </select>
    </label>
  );
}
