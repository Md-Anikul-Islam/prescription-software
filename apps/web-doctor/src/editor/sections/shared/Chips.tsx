/** A row of toggle chips. */
export function Chips<T extends string | number>({
  options,
  value,
  onPick,
  lang,
}: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onPick: (v: T | undefined) => void;
  lang?: string;
}) {
  return (
    <div className="rxe-chips">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            className={`rxe-chip${on ? " is-on" : ""}`}
            aria-pressed={on}
            lang={lang}
            onClick={() => onPick(on ? undefined : o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
