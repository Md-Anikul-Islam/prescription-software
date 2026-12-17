import { useEffect, useState } from "react";
import * as api from "../api/client";
import type { Patient, QueueRow } from "../api/types";
import {
  doctorDoesOwnIntake,
  getChamberDeskStatus,
  loadAssistantPresentToday,
  loadChamberHasAssistant,
  refreshChamberDeskStatus,
  setAssistantPresentToday,
  subscribeChamberDesk,
  type ChamberAssistantMode,
} from "../lib/chamberAssistantPref";
import { getOrgPublicCached } from "../lib/orgControls";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";
import { DictationMic } from "./DictationMic";

type Props = {
  chamberId: string;
  locale: "en" | "bn";
  /** Tighter padding / shorter copy for collapsed workbench. */
  compact?: boolean;
  onQueued: (row: QueueRow) => void;
  onModeChange?: (mode: ChamberAssistantMode) => void;
};

function digitsOnlyPhone(raw: string): string {
  const bn = raw.replace(/[০-৯]/g, (ch) => String("০১২৩৪৫৬৭৮৯".indexOf(ch)));
  return bn.replace(/[^\d+]/g, "").trim();
}

export function SoloPatientIntake({
  chamberId,
  locale,
  compact = false,
  onQueued,
  onModeChange,
}: Props) {
  const tr = useT();
  const { toast } = useToast();
  const micLang = locale === "bn" ? ("bn-BD" as const) : ("en-US" as const);
  const [tick, setTick] = useState(0);
  const mode = loadChamberHasAssistant(chamberId);
  const presentToday = loadAssistantPresentToday(chamberId);
  const solo = doctorDoesOwnIntake(chamberId);
  const desk = getChamberDeskStatus(chamberId);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [ageYears, setAgeYears] = useState("");
  const [sex, setSex] = useState("");
  const [busy, setBusy] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<Patient[]>([]);
  const [pickId, setPickId] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);

  useEffect(() => subscribeChamberDesk(() => setTick((n) => n + 1)), []);

  useEffect(() => {
    if (!chamberId) return;
    void refreshChamberDeskStatus(chamberId).then((s) => {
      if (s) onModeChange?.(s.hasAssistant ? "yes" : "no");
    });
    // intentionally omit onModeChange — parent often passes an inline fn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chamberId]);

  useEffect(() => {
    onModeChange?.(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, chamberId, mode]);

  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) {
      setHits([]);
      setPickId("");
      return;
    }
    const t = window.setTimeout(() => {
      setSearchBusy(true);
      api
        .searchPatients(q, { take: 20, page: 1 })
        .then((res) => {
          setHits(res.items);
          if (!res.items.some((p) => p.id === pickId)) setPickId(res.items[0]?.id || "");
        })
        .catch(() => setHits([]))
        .finally(() => setSearchBusy(false));
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQ]);

  async function choosePresent(present: boolean) {
    if (!chamberId) {
      toast(tr("noChamber"), "err");
      return;
    }
    try {
      const s = await setAssistantPresentToday(chamberId, present);
      onModeChange?.(s?.hasAssistant ? "yes" : "no");
      toast(present ? "Assistant marked present today" : "Assistant marked absent today — intake unlocked", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not update presence", "err");
    }
  }

  async function createAndQueue() {
    if (!chamberId) {
      toast(tr("noChamber"), "err");
      return;
    }
    const features = getOrgPublicCached().features;
    if (features.patientRegister === false) {
      toast(tr("soloRegisterLocked"), "err");
      return;
    }
    if (features.queue === false) {
      toast(tr("soloQueueLocked"), "err");
      return;
    }
    const n = name.trim();
    if (!n) {
      toast(tr("soloNeedName"), "err");
      return;
    }
    setBusy(true);
    try {
      const ageN = ageYears.trim() ? Number(ageYears) : undefined;
      const created = await api.createPatient({
        name: n,
        phone: phone.trim() || undefined,
        ageYears: ageN != null && Number.isFinite(ageN) ? ageN : undefined,
        sex: sex || undefined,
        chamberId,
      });
      const row = await api.createQueueItem({ chamberId, patientId: created.id });
      setName("");
      setPhone("");
      setAgeYears("");
      setSex("");
      toast(`${tr("soloQueued")} #${row.serial} · ${created.name}`, "ok");
      onQueued(row);
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : tr("soloFailed"), "err");
    } finally {
      setBusy(false);
    }
  }

  async function queueExisting() {
    if (!chamberId) {
      toast(tr("noChamber"), "err");
      return;
    }
    if (getOrgPublicCached().features.queue === false) {
      toast(tr("soloQueueLocked"), "err");
      return;
    }
    if (!pickId) {
      toast(tr("soloNeedPick"), "err");
      return;
    }
    setBusy(true);
    try {
      const row = await api.createQueueItem({ chamberId, patientId: pickId });
      const label = hits.find((h) => h.id === pickId)?.name || tr("patient");
      setSearchQ("");
      setHits([]);
      setPickId("");
      toast(`${tr("soloQueued")} #${row.serial} · ${label}`, "ok");
      onQueued(row);
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : tr("soloFailed"), "err");
    } finally {
      setBusy(false);
    }
  }

  if (!chamberId) return null;

  return (
    <div className={`solo-intake${compact ? " solo-intake-compact" : ""}`}>
      <div className="chip-row" style={{ marginBottom: compact ? 4 : 8 }}>
        <span className="chip-label">{tr("soloAssistantQ")}</span>
        <span className={`badge ${mode === "yes" ? "ok" : "muted"}`}>
          {mode === "unset"
            ? "…"
            : mode === "yes"
              ? tr("soloHasAssistant")
              : tr("soloNoAssistant")}
        </span>
        {mode === "yes" ? (
          <span className={`badge ${presentToday === false ? "bad" : "ok"}`}>
            {presentToday === false ? "Absent today" : "Present today"}
          </span>
        ) : null}
      </div>

      {mode === "yes" ? (
        <div className="chip-row" style={{ marginBottom: compact ? 4 : 8 }}>
          <span className="chip-label">Override today</span>
          <div className="seg-group" role="group" aria-label="Assistant present today">
            <button
              type="button"
              className={`chip ${presentToday !== false ? "active" : ""}`}
              onClick={() => void choosePresent(true)}
            >
              Present
            </button>
            <button
              type="button"
              className={`chip ${presentToday === false ? "active" : ""}`}
              onClick={() => void choosePresent(false)}
            >
              Not present today
            </button>
          </div>
        </div>
      ) : null}

      {!compact && !solo ? (
        <p className="muted small" style={{ margin: "0 0 8px" }}>
          {mode === "unset"
            ? tr("soloPickHint")
            : desk?.hasAssistant
              ? "Assistant is at the desk — pick a waiting serial from today’s queue. Mark absent (here or on Assistant) to unlock register/search."
              : tr("soloUseAssistant")}
        </p>
      ) : null}

      {solo ? (
        <div className="solo-intake-forms">
          {!compact ? (
            <p className="muted small" style={{ margin: "0 0 8px" }}>
              {tr("soloIntakeHint")}
            </p>
          ) : null}
          <div className="solo-intake-grid">
            <label className="field solo-field">
              <div className="field-head solo-field-head">
                <span>{tr("soloName")}</span>
                <DictationMic
                  sttMode="intake"
                  value={name}
                  onTranscript={setName}
                  label="Dictate name"
                  preferLang={micLang}
                />
              </div>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("soloNamePh")}
                autoComplete="off"
              />
            </label>
            <label className="field solo-field">
              <div className="field-head solo-field-head">
                <span>{tr("phone")}</span>
                <DictationMic
                  sttMode="intake"
                  value={phone}
                  onTranscript={(t) => setPhone(digitsOnlyPhone(t) || t.trim())}
                  label="Dictate phone"
                  preferLang={micLang}
                />
              </div>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={tr("soloPhonePh")}
                inputMode="tel"
              />
            </label>
            <label className="field solo-field">
              <div className="field-head solo-field-head">
                <span>{tr("soloAge")}</span>
                <DictationMic
                  mode="number"
                  sttMode="intake"
                  value={ageYears}
                  onTranscript={setAgeYears}
                  label="Dictate age"
                  preferLang={micLang}
                />
              </div>
              <input
                value={ageYears}
                onChange={(e) => setAgeYears(e.target.value)}
                placeholder="e.g. 35"
                inputMode="numeric"
              />
            </label>
            <label className="field solo-field">
              <div className="field-head solo-field-head">
                <span>{tr("soloSex")}</span>
              </div>
              <select value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="">{tr("soloSexAny")}</option>
                <option value="male">{tr("sexMale")}</option>
                <option value="female">{tr("sexFemale")}</option>
                <option value="others">{tr("sexOthers")}</option>
              </select>
            </label>
          </div>
          <div className="actions-row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void createAndQueue()}
            >
              {busy ? tr("soloWorking") : tr("soloCreateQueue")}
            </button>
          </div>

          <div className="solo-intake-existing" style={{ marginTop: 12 }}>
            <div className="chip-row" style={{ marginBottom: 6 }}>
              <span className="chip-label">{tr("soloExisting")}</span>
              {searchBusy ? <span className="muted small">{tr("searching")}</span> : null}
            </div>
            <label className="field solo-field">
              <div className="field-head solo-field-head">
                <span>{tr("searchNamePhone")}</span>
                <DictationMic
                  sttMode="intake"
                  value={searchQ}
                  onTranscript={setSearchQ}
                  label="Dictate patient search"
                  preferLang={micLang}
                />
              </div>
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={tr("startTyping")}
              />
            </label>
            {hits.length ? (
              <label className="field" style={{ marginTop: 6 }}>
                <span>{tr("soloPickPatient")}</span>
                <select value={pickId} onChange={(e) => setPickId(e.target.value)}>
                  {hits.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.phone ? ` · ${p.phone}` : ""}
                      {p.ageYears != null ? ` · ${p.ageYears}y` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="actions-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy || !pickId}
                onClick={() => void queueExisting()}
              >
                {tr("soloAddQueue")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
