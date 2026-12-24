import { useId, type KeyboardEvent, type ReactNode } from "react";
import type { PartDef } from "../defaults";
import { changedKeys } from "../style";
import type { ElementStyle, Len, PartStyle } from "../types";
import { BoxControls, TextStyleControls, Toggle } from "./fields";

export type StyleTarget = PartDef & {
  /** Can be left out of the print (a tick box). */
  canHide?: boolean;
  /** Has a fixed-width input. */
  width?: boolean;
  align?: boolean;
  /** This tab's own settings (title text, list marker…), shown above its style. */
  extra?: ReactNode;
  /** false: the tab has settings only, no font or box style (e.g. the signature image). */
  styled?: boolean;
};

/**
 * One tab per part (Section, Title, List, Item, Note…). The open tab shows every
 * option of that part at once: font, Bangla font, size, style, alignment, font
 * and highlighter colour, width, margin, padding, border, fill and rounded
 * corners. Hovering a tab marks that part in the preview. A dot on a tab means
 * the part is changed at this level.
 */
export function StyleEditor({
  targets,
  selected,
  onSelect,
  value,
  changed,
  onChange,
  onShow,
  onWidth,
  onReset,
  resetLabel,
  onHover,
  refMm,
  inheritFont,
}: {
  targets: StyleTarget[];
  selected: string;
  onSelect: (key: string) => void;
  /** The part's look as it prints (undefined for a tab with no style). */
  value: (key: string) => PartStyle | undefined;
  changed: (key: string) => boolean;
  /** Only the fields that changed. */
  onChange: (key: string, patch: Partial<ElementStyle>) => void;
  onShow?: (key: string, show: boolean) => void;
  onWidth?: (key: string, width: Len | null) => void;
  onReset: (key: string) => void;
  resetLabel: string;
  onHover?: (key: string | null) => void;
  refMm: number;
  /** What an empty font means for this editor. */
  inheritFont: string;
}) {
  const tabsId = useId();
  const t = targets.find((x) => x.key === selected) ?? targets[0];
  if (!t) return null;
  const v = value(t.key);
  const isBox = t.kind === "box";
  const styled = t.styled !== false && !!v;

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = targets.findIndex((x) => x.key === t.key);
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const next = targets[(n + targets.length) % targets.length];
    onSelect(next.key);
    document.getElementById(`${tabsId}-${next.key}`)?.focus();
  };

  return (
    <div className="pp-se">
      <div className="pp-se-tabs" role="tablist" aria-label="Part to style" onMouseLeave={() => onHover?.(null)} onKeyDown={onTabKey}>
        {targets.map((x) => {
          const on = x.key === t.key;
          return (
            <button
              key={x.key}
              id={`${tabsId}-${x.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`${tabsId}-panel`}
              tabIndex={on ? 0 : -1}
              className={`pp-se-tab${on ? " is-on" : ""}${value(x.key)?.show === false ? " is-off" : ""}`}
              title={x.hint}
              onClick={() => onSelect(x.key)}
              onMouseEnter={() => onHover?.(x.key)}
              onFocus={() => onHover?.(x.key)}
              onBlur={() => onHover?.(null)}
            >
              {x.label}
              {changed(x.key) && <span className="pp-se-dot" aria-label="(changed)" />}
            </button>
          );
        })}
      </div>

      <div className="pp-se-panel" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${t.key}`}>
        <div className="pp-se-head">
          <strong>{t.label}</strong>
          {t.canHide && onShow && v && <Toggle label="Print it" checked={v.show} onChange={(s) => onShow(t.key, s)} />}
          <span className="pp-grow" />
          {styled && changed(t.key) && (
            <button type="button" className="pp-link-btn" onClick={() => onReset(t.key)}>
              {resetLabel}
            </button>
          )}
        </div>
        {t.hint && !t.extra && <p className="pp-hint">{t.hint}</p>}
        {t.extra && <div className="pp-se-extra">{t.extra}</div>}
        {styled && v && (
          <>
        <TextStyleControls
          name={t.label}
          value={v}
          cascade={isBox}
          align={t.align}
          width={t.width && !!onWidth}
          refMm={refMm}
          inherit={inheritFont}
          onChange={(nv) => {
            if (onWidth && nv.width !== v.width) onWidth(t.key, nv.width);
            const patch = changedKeys(nv, v);
            if (Object.keys(patch).length) onChange(t.key, patch);
          }}
        />
        <BoxControls name={t.label} value={v} refMm={refMm} onChange={(patch) => onChange(t.key, patch)} />
          </>
        )}
      </div>
    </div>
  );
}
