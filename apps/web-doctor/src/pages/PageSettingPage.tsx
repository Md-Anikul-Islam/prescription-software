import { useEffect, useMemo, useRef, useState } from "react";
import { SectionTip } from "../components/SectionTip";
import { useAuth } from "../lib/auth";
import { onSignal } from "../lib/realtime";
import { useLocale, useT } from "../lib/i18n";
import { buildPayload, renderToHost } from "../lib/padPrint";
import {
  BIND_LABELS,
  BLOCK_LABELS,
  arrangeFooterSlotsForColumns,
  defaultPadLayout,
  hydratePadLayoutFromServer,
  newSlotId,
  savePadLayout,
  type PadBindPath,
  type PadBlockId,
  type PadLayoutV1,
  type PadSlot,
} from "../lib/padLayout";
import { useToast } from "../lib/toast";

const BIND_OPTIONS = Object.keys(BIND_LABELS) as PadBindPath[];

function SlotEditor({
  title,
  tipId,
  zone,
  onChange,
  locale,
}: {
  title: string;
  tipId: "pad" | "sign";
  zone: PadLayoutV1["header"];
  onChange: (next: PadLayoutV1["header"]) => void;
  locale: "en" | "bn";
}) {
  const setColumns = (columns: 2 | 3) => {
    const clamped = zone.slots.map((s) => ({
      ...s,
      column: Math.min(columns - 1, s.column) as 0 | 1 | 2,
    }));
    onChange({
      ...zone,
      columns,
      slots:
        title === "Footer" ? arrangeFooterSlotsForColumns(clamped, columns) : clamped,
    });
  };

  const updateSlot = (id: string, patch: Partial<PadSlot>) => {
    onChange({
      ...zone,
      slots: zone.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const removeSlot = (id: string) => {
    onChange({ ...zone, slots: zone.slots.filter((s) => s.id !== id) });
  };

  const addSlot = (kind: "bound" | "custom") => {
    const slot: PadSlot =
      kind === "custom"
        ? {
            id: newSlotId(),
            column: 0,
            kind: "custom",
            text: locale === "bn" ? "নতুন লাইন" : "New line",
            visible: true,
          }
        : {
            id: newSlotId(),
            column: 0,
            kind: "bound",
            bind: "prescriber.name",
            visible: true,
          };
    onChange({ ...zone, slots: [...zone.slots, slot] });
  };

  return (
    <section className="page-set-card">
      <div className="page-set-card-head">
        <h3>
          {title} <SectionTip tipId={tipId} locale={locale} />
        </h3>
        <div className="seg-group" role="group" aria-label={`${title} columns`}>
          <button
            type="button"
            className={`chip ${zone.columns === 2 ? "active" : ""}`}
            onClick={() => setColumns(2)}
          >
            2 columns
          </button>
          <button
            type="button"
            className={`chip ${zone.columns === 3 ? "active" : ""}`}
            onClick={() => setColumns(3)}
          >
            3 columns
          </button>
        </div>
      </div>
      <ul className="page-set-slots">
        {zone.slots.map((s) => (
          <li key={s.id} className="page-set-slot">
            <label className="field-check">
              <span className="field-check-control">
                <input
                  type="checkbox"
                  checked={s.visible}
                  onChange={(e) => updateSlot(s.id, { visible: e.target.checked })}
                />
                <span className="field-check-caption">Show</span>
              </span>
            </label>
            <select
              className="header-select"
              value={s.column}
              onChange={(e) =>
                updateSlot(s.id, {
                  column: Number(e.target.value) as 0 | 1 | 2,
                })
              }
              aria-label="Column"
            >
              {Array.from({ length: zone.columns }, (_, i) => (
                <option key={i} value={i}>
                  Col {i + 1}
                </option>
              ))}
            </select>
            <select
              className="header-select"
              value={s.kind}
              onChange={(e) => {
                const kind = e.target.value as "bound" | "custom";
                updateSlot(
                  s.id,
                  kind === "custom"
                    ? { kind, text: s.text || "", bind: undefined }
                    : { kind, bind: s.bind || "prescriber.name", text: undefined }
                );
              }}
            >
              <option value="bound">Bound field</option>
              <option value="custom">Custom text</option>
            </select>
            {s.kind === "bound" ? (
              <select
                className="header-select"
                value={s.bind || "prescriber.name"}
                onChange={(e) => updateSlot(s.id, { bind: e.target.value as PadBindPath })}
              >
                {BIND_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {BIND_LABELS[b]}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="chip-inline-input"
                style={{ flex: 1, maxWidth: "none", minWidth: "12rem" }}
                value={s.text || ""}
                onChange={(e) => updateSlot(s.id, { text: e.target.value })}
                placeholder="Custom line"
              />
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeSlot(s.id)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <div className="actions-row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => addSlot("bound")}>
          + Bound field
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => addSlot("custom")}>
          + Custom line
        </button>
      </div>
    </section>
  );
}

export function PageSettingPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const { locale } = useLocale();
  const tr = useT();
  const chamber = session?.chambers.find((c) => c.id === session.activeChamberId) || session?.chambers[0];
  const [layout, setLayout] = useState<PadLayoutV1>(() => defaultPadLayout());
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState<PadBlockId | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const loadedLayout = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let sequence = 0;
    const load = () => {
      const mine = ++sequence;
      void hydratePadLayoutFromServer().then((next) => {
        if (cancelled || mine !== sequence) return;
        const previous = loadedLayout.current;
        loadedLayout.current = JSON.stringify(next);
        setLayout((current) => {
          // Preserve edits the doctor has not saved on this page.
          if (previous !== null && JSON.stringify(current) !== previous) return current;
          return next;
        });
      });
    };
    load();
    const stop = onSignal(["layout"], load);
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const samplePayload = useMemo(() => {
    return buildPayload({
      patient: {
        id: "P-10088",
        name: "Karim Hossain",
        ageYears: 42,
        sex: "male",
        weightKg: 72,
        phone: "+8801811000000",
        allergies: "Penicillin",
      },
      meds: [
        {
          generic: "Azithromycin",
          brand: "Azithrocin",
          strength: "500 mg",
          form: "Tablet",
          dose: "1 tablet",
          frequency: "Once daily",
          durationDays: 3,
          instruction: "Take 1 hour before meal",
          instructionBn: "",
        },
      ],
      diagnosis: "Acute pharyngitis",
      complaint: "Sore throat, mild fever for 2 days",
      clinicalHistory: "HTN · Type 2 DM on metformin",
      onExamination: "Throat congested",
      investigations: "CBC, RBS",
      advice: "Warm saline gargle. Continue metformin.",
      adviceBn: "",
      followUp: "2026-12-07",
      chamber: chamber as unknown as Record<string, unknown>,
      doctor: session?.doctor as unknown as Record<string, unknown>,
      queueRow: { serial: "47", vitals: { bp: "128/82", pulse: "84", tempC: 37.8, spo2: 98 } },
      rxMeta: { id: "RX-PREVIEW", version: 1, verifyCode: "DEMO01" },
      paper: "a5",
      locale: "en",
      padLayout: layout,
    });
  }, [layout, chamber, session?.doctor]);

  useEffect(() => {
    const host = previewRef.current;
    if (!host) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void renderToHost(samplePayload)
        .then((printHost) => {
          if (cancelled || !previewRef.current) return;
          previewRef.current.innerHTML = "";
          const sheet = printHost.querySelector(".sheet");
          if (sheet) previewRef.current.appendChild(sheet.cloneNode(true));
        })
        .catch(() => {
          /* preview best-effort */
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [samplePayload]);

  const moveBlock = (id: PadBlockId, to: "left" | "right", beforeId?: PadBlockId | null) => {
    setLayout((prev) => {
      const left = prev.body.leftBlocks.filter((b) => b !== id);
      const right = prev.body.rightBlocks.filter((b) => b !== id);
      const target = to === "left" ? left : right;
      const idx = beforeId ? target.indexOf(beforeId) : -1;
      if (idx >= 0) target.splice(idx, 0, id);
      else target.push(id);
      return {
        ...prev,
        body: {
          ...prev.body,
          leftBlocks: to === "left" ? target : left,
          rightBlocks: to === "right" ? target : right,
        },
      };
    });
  };

  const onDropList = (to: "left" | "right", beforeId?: PadBlockId | null) => {
    if (!dragId) return;
    moveBlock(dragId, to, beforeId);
    setDragId(null);
  };

  const onSave = async () => {
    setSaving(true);
    try {
      const next = await savePadLayout(layout);
      loadedLayout.current = JSON.stringify(next);
      setLayout(next);
      toast("Page setting saved", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Save failed", "err");
    } finally {
      setSaving(false);
    }
  };

  const onReset = async () => {
    const next = defaultPadLayout();
    setLayout(next);
    const saved = await savePadLayout(next);
    loadedLayout.current = JSON.stringify(saved);
    toast("Reset to default BD pad layout", "ok");
  };

  const stripFields = layout.patientStrip.fields;

  return (
    <div className="page-set">
      <header className="page-set-hero">
        <div>
          <p className="lib-kicker">Prescription pad</p>
          <h1>
            {tr("pageSetting")} <SectionTip tipId="pad" locale={locale} />
          </h1>
          <p className="muted">
            Customize header, patient strip, body columns, and footer. Changes apply to Sign+print on
            web and desktop.
          </p>
        </div>
        <div className="actions-row">
          <button type="button" className="btn btn-secondary" onClick={() => void onReset()}>
            Reset default
          </button>
          <button type="button" className="btn" disabled={saving} onClick={() => void onSave()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </header>

      <div className="page-set-grid">
        <div className="page-set-editors">
          <SlotEditor
            title="Header"
            tipId="pad"
            zone={layout.header}
            locale={locale}
            onChange={(header) => setLayout((p) => ({ ...p, header }))}
          />

          <section className="page-set-card">
            <div className="page-set-card-head">
              <h3>
                {tr("patientStrip")} <SectionTip tipId="patient" locale={locale} />
              </h3>
            </div>
            <div className="page-set-checks">
              {(
                [
                  ["name", "Name"],
                  ["id", "Patient ID"],
                  ["age", "Age"],
                  ["sex", "Sex"],
                  ["weight", "Weight"],
                  ["date", "Date"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="field-check">
                  <span className="field-check-control">
                    <input
                      type="checkbox"
                      checked={stripFields[key]}
                      onChange={(e) =>
                        setLayout((p) => ({
                          ...p,
                          patientStrip: {
                            fields: { ...p.patientStrip.fields, [key]: e.target.checked },
                          },
                        }))
                      }
                    />
                    <span className="field-check-caption">{label}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="page-set-card">
            <div className="page-set-card-head">
              <h3>
                {tr("bodyColumns")} <SectionTip tipId="complaint" locale={locale} />
              </h3>
            </div>
            <label className="field">
              <span>
                Left width {Math.round(layout.body.leftRatio * 100)}% (clinical sidebar)
              </span>
              <input
                type="range"
                min={25}
                max={45}
                value={Math.round(layout.body.leftRatio * 100)}
                onChange={(e) =>
                  setLayout((p) => ({
                    ...p,
                    body: { ...p.body, leftRatio: Number(e.target.value) / 100 },
                  }))
                }
              />
            </label>
            <div className="page-set-dnd">
              <div
                className="page-set-dnd-col"
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDropList("left")}
              >
                <h4>Left (clinical)</h4>
                {layout.body.leftBlocks.map((id) => (
                  <div
                    key={id}
                    className="page-set-dnd-item"
                    draggable
                    onDragStart={() => setDragId(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.stopPropagation();
                      onDropList("left", id);
                    }}
                  >
                    ⋮⋮ {BLOCK_LABELS[id]}
                  </div>
                ))}
                {!layout.body.leftBlocks.length ? (
                  <p className="muted small">Drop sections here</p>
                ) : null}
              </div>
              <div
                className="page-set-dnd-col"
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDropList("right")}
              >
                <h4>Right (under Rx)</h4>
                <div className="page-set-dnd-item is-locked" title="Rx stays fixed at the top">
                  Rx (medicines) — fixed
                </div>
                {layout.body.rightBlocks.map((id) => (
                  <div
                    key={id}
                    className="page-set-dnd-item"
                    draggable
                    onDragStart={() => setDragId(id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.stopPropagation();
                      onDropList("right", id);
                    }}
                  >
                    ⋮⋮ {BLOCK_LABELS[id]}
                  </div>
                ))}
                {!layout.body.rightBlocks.length ? (
                  <p className="muted small">Drop sections here</p>
                ) : null}
              </div>
            </div>
            <p className="muted small">
              Drag any section except Rx between columns or reorder within a column. Rx stays pinned
              under the medicines list.
            </p>
          </section>

          <SlotEditor
            title="Footer"
            tipId="sign"
            zone={layout.footer}
            locale={locale}
            onChange={(footer) => setLayout((p) => ({ ...p, footer }))}
          />
        </div>

        <aside className="page-set-preview">
          <h3>Live preview (A5)</h3>
          <p className="muted small">Sample patient — matches Sign+print layout.</p>
          <div className="page-set-preview-host" ref={previewRef} />
        </aside>
      </div>
    </div>
  );
}
