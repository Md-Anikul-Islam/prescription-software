import { useMemo, useState, type ReactNode } from "react";
import {
  ACTIVITY_MULTIPLIERS,
  CALCULATOR_CATALOG,
  calcApgar,
  calcAsdas,
  calcBmi,
  calcBmr,
  calcBsa,
  calcCha2ds2Vasc,
  calcCorrectedQt,
  calcEgfr,
  calcGcs,
  calcIbw,
  calcMap,
  calcTdee,
  formatTnm,
  type CalcResult,
  type CalculatorId,
  type Sex,
} from "../lib/clinicalCalculators";
import {
  SPECIALTY_MODULES,
  buildSpecialtyPatch,
  mergePatchInto,
  specialtyById,
  type ChartPatch,
  type SpecialtyValues,
} from "../lib/specialtyModules";
import { useT } from "../lib/i18n";
import { SectionTip } from "./SectionTip";

type PatientLite = {
  ageYears?: number | null;
  sex?: string | null;
  weightKg?: number | null;
  heightCm?: number | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  patient: PatientLite | null;
  chart: ChartPatch;
  onApplyChart: (next: ChartPatch) => void;
  onToast: (msg: string, kind?: "ok" | "err") => void;
  locale?: "en" | "bn";
};

function normalizeSex(sex: string | null | undefined): Sex {
  const s = String(sex || "").toLowerCase();
  if (s.startsWith("f")) return "female";
  if (s.startsWith("m")) return "male";
  return "";
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="ct-field">
      <span className="ct-field-label">{label}</span>
      {children}
    </label>
  );
}

export function ClinicalToolsDock({
  open,
  onClose,
  patient,
  chart,
  onApplyChart,
  onToast,
  locale = "en",
}: Props) {
  const tr = useT();
  const [tab, setTab] = useState<"calc" | "specialty">("specialty");
  const [calcId, setCalcId] = useState<CalculatorId>("bmi");
  const [specId, setSpecId] = useState(SPECIALTY_MODULES[0]?.id || "cardiology");
  const [specValues, setSpecValues] = useState<SpecialtyValues>({});
  const [pickedInv, setPickedInv] = useState<string[]>([]);
  const [pickedDx, setPickedDx] = useState("");

  const sex = normalizeSex(patient?.sex);
  const age = patient?.ageYears ?? null;
  const weight = patient?.weightKg ?? null;
  const height = patient?.heightCm ?? null;

  const [wKg, setWKg] = useState("");
  const [hCm, setHCm] = useState("");
  const [ageIn, setAgeIn] = useState("");
  const [sexIn, setSexIn] = useState<Sex>("");
  const [activity, setActivity] = useState(1.375);
  const [sys, setSys] = useState("");
  const [dia, setDia] = useState("");
  const [cr, setCr] = useState("");
  const [cha, setCha] = useState({
    chf: false,
    htn: false,
    diabetes: false,
    stroke: false,
    vascular: false,
  });
  const [gcsE, setGcsE] = useState("4");
  const [gcsV, setGcsV] = useState("5");
  const [gcsM, setGcsM] = useState("6");
  const [apgar, setApgar] = useState({ a: "2", p: "2", g: "2", act: "2", r: "2" });
  const [asdas, setAsdas] = useState({ bp: "4", pp: "2", ms: "3", pg: "4", crp: "5" });
  const [tnm, setTnm] = useState({ t: "T2", n: "N0", m: "M0" });
  const [qt, setQt] = useState({ qt: "400", rr: "0.8" });
  const [lastResult, setLastResult] = useState<CalcResult | null>(null);

  const filled = useMemo(() => {
    return {
      w: Number(wKg || weight || "") || null,
      h: Number(hCm || height || "") || null,
      a: Number(ageIn || age || "") || null,
      s: (sexIn || sex) as Sex,
    };
  }, [wKg, hCm, ageIn, sexIn, weight, height, age, sex]);

  if (!open) return null;

  const mod = specialtyById(specId);

  function runCalc(): CalcResult | null {
    const { w, h, a, s } = filled;
    switch (calcId) {
      case "bmi":
        return w && h ? calcBmi(w, h) : null;
      case "bmr":
        return w && h && a ? calcBmr(w, h, a, s) : null;
      case "bsa":
        return w && h ? calcBsa(w, h) : null;
      case "tdee": {
        if (!w || !h || !a) return null;
        const bmr = calcBmr(w, h, a, s);
        if (!bmr) return null;
        const bmrN = Number(bmr.value.replace(/[^\d.]/g, ""));
        return calcTdee(bmrN, activity);
      }
      case "ibw":
        return h ? calcIbw(h, s) : null;
      case "map":
        return calcMap(Number(sys), Number(dia));
      case "egfr":
        return a ? calcEgfr(Number(cr), a, s) : null;
      case "cha2ds2":
        return a != null
          ? calcCha2ds2Vasc({
              ...cha,
              ageYears: a,
              sexFemale: s === "female",
            })
          : null;
      case "gcs":
        return calcGcs(Number(gcsE), Number(gcsV), Number(gcsM));
      case "apgar":
        return calcApgar(
          Number(apgar.a),
          Number(apgar.p),
          Number(apgar.g),
          Number(apgar.act),
          Number(apgar.r)
        );
      case "asdas":
        return calcAsdas(
          Number(asdas.bp),
          Number(asdas.pp),
          Number(asdas.ms),
          Number(asdas.pg),
          Number(asdas.crp)
        );
      case "tnm":
        return formatTnm(tnm);
      case "qtc":
        return calcCorrectedQt(Number(qt.qt), Number(qt.rr));
      default:
        return null;
    }
  }

  function onCompute() {
    const r = runCalc();
    setLastResult(r);
    if (!r) onToast("Need valid inputs (patient vitals help pre-fill)", "err");
  }

  function applyResultToChart(r: CalcResult) {
    const line = r.chartLine || `${r.label}: ${r.value}`;
    const next = mergePatchInto(chart, { onExamination: line });
    onApplyChart(next);
    onToast(`Added ${r.label} to O/E`, "ok");
  }

  function applySpecialty() {
    if (!mod) return;
    const patch = buildSpecialtyPatch(mod, specValues, {
      appendInvestigations: pickedInv,
      appendDiagnosis: pickedDx,
    });
    if (!Object.keys(patch).length) {
      onToast("Fill at least one specialty field", "err");
      return;
    }
    onApplyChart(mergePatchInto(chart, patch));
    onToast(`${mod.label} sheet applied to chart`, "ok");
  }

  function setSpecField(id: string, value: string) {
    setSpecValues((prev) => ({ ...prev, [id]: value }));
  }

  function toggleInv(inv: string) {
    setPickedInv((prev) =>
      prev.includes(inv) ? prev.filter((x) => x !== inv) : [...prev, inv]
    );
  }

  return (
    <div className="wb-overlay" role="dialog" aria-modal="true" aria-label={tr("clinicalTools")}>
      <div className="wb-overlay-card ct-dock">
        <div className="ct-dock-head">
          <div>
            <h2 className="ct-dock-title">
              {tr("clinicalTools")} <SectionTip tipId="clinicalTools" locale={locale} />
            </h2>
            <p className="muted small" style={{ margin: 0 }}>
              {tr("clinicalToolsSub")}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            {tr("close")}
          </button>
        </div>

        <div className="ct-tabs-row">
          <div className="seg-group ct-tabs" role="tablist" aria-label="Tool type">
            <button
              type="button"
              className={`chip ${tab === "specialty" ? "active" : ""}`}
              onClick={() => setTab("specialty")}
            >
              {tr("specialtyModules")}
            </button>
            <button
              type="button"
              className={`chip ${tab === "calc" ? "active" : ""}`}
              onClick={() => setTab("calc")}
            >
              {tr("calculators")}
            </button>
          </div>
          <SectionTip
            tipId={tab === "specialty" ? "specialtyModules" : "clinicalCalculators"}
            locale={locale}
          />
        </div>

        {tab === "specialty" ? (
          <div className="ct-body">
            <div className="ct-rail">
              {SPECIALTY_MODULES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`ct-rail-item ${specId === m.id ? "active" : ""}`}
                  onClick={() => {
                    setSpecId(m.id);
                    setSpecValues({});
                    setPickedInv([]);
                    setPickedDx("");
                  }}
                >
                  {m.short}
                </button>
              ))}
            </div>
            <div className="ct-main">
              {mod ? (
                <div className="ct-sheet">
                  <h3 className="ct-section-title">
                    {mod.label} <SectionTip tipId="specialtyModules" locale={locale} />
                  </h3>
                  <div className="ct-grid">
                    {mod.fields.map((f) => (
                      <Field key={f.id} label={f.label}>
                        {f.kind === "select" ? (
                          <select
                            className="header-select"
                            value={specValues[f.id] || ""}
                            onChange={(e) => setSpecField(f.id, e.target.value)}
                          >
                            <option value="">—</option>
                            {(f.options || []).map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            className="header-select"
                            type={f.kind === "number" ? "number" : "text"}
                            placeholder={f.placeholder || ""}
                            value={specValues[f.id] || ""}
                            onChange={(e) => setSpecField(f.id, e.target.value)}
                          />
                        )}
                      </Field>
                    ))}
                  </div>

                  {mod.diagnoses?.length ? (
                    <div className="ct-block">
                      <span className="chip-label">{tr("diagnosisChips")}</span>
                      <div className="seg-group" role="group">
                        {mod.diagnoses.map((d) => (
                          <button
                            key={d}
                            type="button"
                            className={`chip ${pickedDx === d ? "active" : ""}`}
                            onClick={() => setPickedDx(pickedDx === d ? "" : d)}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {mod.investigations?.length ? (
                    <div className="ct-block">
                      <span className="chip-label">Investigations</span>
                      <div className="seg-group" role="group">
                        {mod.investigations.map((inv) => (
                          <button
                            key={inv}
                            type="button"
                            className={`chip ${pickedInv.includes(inv) ? "active" : ""}`}
                            onClick={() => toggleInv(inv)}
                          >
                            {inv}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="actions-row ct-actions">
                    <button type="button" className="btn btn-primary" onClick={applySpecialty}>
                      Apply to chart
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSpecValues({});
                        setPickedInv([]);
                        setPickedDx("");
                      }}
                    >
                      Clear sheet
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="ct-body">
            <div className="ct-rail">
              {CALCULATOR_CATALOG.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`ct-rail-item ${calcId === c.id ? "active" : ""}`}
                  onClick={() => {
                    setCalcId(c.id);
                    setLastResult(null);
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="ct-main">
              <div className="ct-sheet">
                <div className="ct-sheet-intro">
                  <h3 className="ct-section-title">
                    {CALCULATOR_CATALOG.find((c) => c.id === calcId)?.label}{" "}
                    <SectionTip tipId="clinicalCalculators" locale={locale} />
                  </h3>
                  <p className="muted small" style={{ margin: 0 }}>
                    Prefills from patient weight/height/age/sex when available. Confirm before
                    applying.
                  </p>
                </div>

                {["bmi", "bmr", "bsa", "tdee", "ibw", "egfr", "cha2ds2"].includes(calcId) ? (
                  <div className="ct-grid">
                    <Field label="Weight (kg)">
                      <input
                        className="header-select"
                        value={wKg}
                        placeholder={weight != null ? String(weight) : ""}
                        onChange={(e) => setWKg(e.target.value)}
                      />
                    </Field>
                    {calcId !== "egfr" && calcId !== "cha2ds2" ? (
                      <Field label="Height (cm)">
                        <input
                          className="header-select"
                          value={hCm}
                          placeholder={height != null ? String(height) : ""}
                          onChange={(e) => setHCm(e.target.value)}
                        />
                      </Field>
                    ) : null}
                    {["bmr", "tdee", "egfr", "cha2ds2"].includes(calcId) ? (
                      <Field label="Age (y)">
                        <input
                          className="header-select"
                          value={ageIn}
                          placeholder={age != null ? String(age) : ""}
                          onChange={(e) => setAgeIn(e.target.value)}
                        />
                      </Field>
                    ) : null}
                    {["bmr", "tdee", "ibw", "egfr", "cha2ds2"].includes(calcId) ? (
                      <Field label="Sex">
                        <select
                          className="header-select"
                          value={sexIn || sex}
                          onChange={(e) => setSexIn(e.target.value as Sex)}
                        >
                          <option value="">—</option>
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                        </select>
                      </Field>
                    ) : null}
                  </div>
                ) : null}

                {calcId === "tdee" ? (
                  <div className="ct-block">
                    <Field label="Activity">
                      <select
                        className="header-select"
                        value={String(activity)}
                        onChange={(e) => setActivity(Number(e.target.value))}
                      >
                        {ACTIVITY_MULTIPLIERS.map((a) => (
                          <option key={a.id} value={a.factor}>
                            {a.label} (×{a.factor})
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                ) : null}

                {calcId === "map" ? (
                  <div className="ct-grid">
                    <Field label="Systolic">
                      <input
                        className="header-select"
                        value={sys}
                        onChange={(e) => setSys(e.target.value)}
                      />
                    </Field>
                    <Field label="Diastolic">
                      <input
                        className="header-select"
                        value={dia}
                        onChange={(e) => setDia(e.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}

                {calcId === "egfr" ? (
                  <div className="ct-block">
                    <Field label="Creatinine (mg/dL)">
                      <input
                        className="header-select"
                        value={cr}
                        onChange={(e) => setCr(e.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}

                {calcId === "cha2ds2" ? (
                  <div className="ct-block">
                    <span className="chip-label">Risk factors</span>
                    <div className="seg-group" role="group" aria-label="CHA2DS2 factors">
                      {(
                        [
                          ["chf", "CHF"],
                          ["htn", "HTN"],
                          ["diabetes", "Diabetes"],
                          ["stroke", "Stroke/TIA"],
                          ["vascular", "Vascular"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`chip ${cha[key] ? "active" : ""}`}
                          onClick={() => setCha((p) => ({ ...p, [key]: !p[key] }))}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {calcId === "gcs" ? (
                  <div className="ct-grid">
                    <Field label="Eye (1–4)">
                      <input
                        className="header-select"
                        value={gcsE}
                        onChange={(e) => setGcsE(e.target.value)}
                      />
                    </Field>
                    <Field label="Verbal (1–5)">
                      <input
                        className="header-select"
                        value={gcsV}
                        onChange={(e) => setGcsV(e.target.value)}
                      />
                    </Field>
                    <Field label="Motor (1–6)">
                      <input
                        className="header-select"
                        value={gcsM}
                        onChange={(e) => setGcsM(e.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}

                {calcId === "apgar" ? (
                  <div className="ct-grid">
                    {(
                      [
                        ["a", "Appearance"],
                        ["p", "Pulse"],
                        ["g", "Grimace"],
                        ["act", "Activity"],
                        ["r", "Respiration"],
                      ] as const
                    ).map(([key, label]) => (
                      <Field key={key} label={`${label} (0–2)`}>
                        <input
                          className="header-select"
                          value={apgar[key]}
                          onChange={(e) => setApgar((p) => ({ ...p, [key]: e.target.value }))}
                        />
                      </Field>
                    ))}
                  </div>
                ) : null}

                {calcId === "asdas" ? (
                  <div className="ct-grid">
                    {(
                      [
                        ["bp", "Back pain 0–10"],
                        ["pp", "Peripheral 0–10"],
                        ["ms", "Morning stiff 0–10"],
                        ["pg", "Patient global 0–10"],
                        ["crp", "CRP mg/L"],
                      ] as const
                    ).map(([key, label]) => (
                      <Field key={key} label={label}>
                        <input
                          className="header-select"
                          value={asdas[key]}
                          onChange={(e) => setAsdas((p) => ({ ...p, [key]: e.target.value }))}
                        />
                      </Field>
                    ))}
                  </div>
                ) : null}

                {calcId === "tnm" ? (
                  <div className="ct-grid">
                    <Field label="T">
                      <input
                        className="header-select"
                        value={tnm.t}
                        onChange={(e) => setTnm((p) => ({ ...p, t: e.target.value }))}
                      />
                    </Field>
                    <Field label="N">
                      <input
                        className="header-select"
                        value={tnm.n}
                        onChange={(e) => setTnm((p) => ({ ...p, n: e.target.value }))}
                      />
                    </Field>
                    <Field label="M">
                      <input
                        className="header-select"
                        value={tnm.m}
                        onChange={(e) => setTnm((p) => ({ ...p, m: e.target.value }))}
                      />
                    </Field>
                  </div>
                ) : null}

                {calcId === "qtc" ? (
                  <div className="ct-grid">
                    <Field label="QT (ms)">
                      <input
                        className="header-select"
                        value={qt.qt}
                        onChange={(e) => setQt((p) => ({ ...p, qt: e.target.value }))}
                      />
                    </Field>
                    <Field label="RR (sec)">
                      <input
                        className="header-select"
                        value={qt.rr}
                        onChange={(e) => setQt((p) => ({ ...p, rr: e.target.value }))}
                      />
                    </Field>
                  </div>
                ) : null}

                <div className="actions-row ct-actions">
                  <button type="button" className="btn btn-secondary" onClick={onCompute}>
                    Compute
                  </button>
                  {lastResult ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => applyResultToChart(lastResult)}
                    >
                      Apply to O/E
                    </button>
                  ) : null}
                </div>

                {lastResult ? (
                  <div className="ct-result">
                    <strong>{lastResult.label}</strong>
                    <div className="ct-result-value">{lastResult.value}</div>
                    <p className="muted small" style={{ margin: 0 }}>
                      {lastResult.detail}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
