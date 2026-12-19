import { Link, NavLink, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import { startCatalog } from "../catalog/catalog";
import { startGroups } from "../groups/store";
import { startItems } from "../doctorData/items";
import { useAuth } from "../lib/auth";
import {
  clearGeoChamberManualPause,
  isGeoChamberAutoEnabled,
  setGeoChamberAutoEnabled,
} from "../lib/chamberGeo";
import { isDesktop } from "../lib/desktop";
import { useLocale, useT } from "../lib/i18n";
import { getOrgPublicCached, loadOrgPublic, type OrgPublic } from "../lib/orgControls";
import { hydratePrefsFromServer } from "../lib/prefs";
import { useToast } from "../lib/toast";
import { useChamberGeoAuto } from "../lib/useChamberGeoAuto";
import {
  flush,
  getStatus,
  labelForChip,
  start as startSync,
  subscribe,
  type SyncStatus,
} from "../sync/engine";
import { HelperDock } from "./HelperDock";
import { RouteErrorBoundary } from "./RouteErrorBoundary";

export function AppShell() {
  const { session, logout, setChamber, refresh } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const { locale, setLocale } = useLocale();
  const [sync, setSync] = useState<SyncStatus>(() => getStatus());
  const [org, setOrg] = useState<OrgPublic>(() => getOrgPublicCached());
  const [geoOn, setGeoOn] = useState(() => isGeoChamberAutoEnabled());

  const geo = useChamberGeoAuto({
    chambers: session?.chambers || [],
    activeChamberId: session?.activeChamberId || null,
    setChamber,
    enabled: Boolean(session),
    onAutoSwitch: (chamber, distanceM) => {
      const km = distanceM < 1000 ? `${Math.round(distanceM)} m` : `${(distanceM / 1000).toFixed(1)} km`;
      toast(`Chamber · ${chamber.name} (${km})`, "ok");
    },
  });

  // Presets and medicines into IndexedDB for instant, offline search in the editor.
  const doctorSpecialty = session?.doctor?.specialty;
  useEffect(() => {
    if (session) void startCatalog(doctorSpecialty);
  }, [Boolean(session), doctorSpecialty]); // eslint-disable-line react-hooks/exhaustive-deps

  // The doctor's own groups and templates, offline first.
  const doctorId = session?.doctor?.id;
  useEffect(() => {
    if (doctorId) {
      void startGroups(doctorId);
      void startItems(doctorId);
    }
  }, [doctorId]);

  useEffect(() => {
    const stop = startSync(8000);
    const unsub = subscribe(setSync);
    return () => {
      stop();
      unsub();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pull = () => {
      void loadOrgPublic().then((next) => {
        if (!cancelled) setOrg(next);
      });
    };
    pull();
    void hydratePrefsFromServer();
    // Super Admin can flip spotlight / banners / locks while the desktop stays open.
    const timer = window.setInterval(pull, 2000);
    const onFocus = () => pull();
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  if (!session) return null;

  const chipClass =
    sync.state === "online" && sync.pendingOps === 0
      ? "online"
      : sync.state === "offline"
        ? "offline"
        : "";

  const bannerText =
    org.bannerMessage ||
    (org.maintenanceMode
      ? "Clinic maintenance mode is on — some actions may be locked by Super Admin."
      : "");

  return (
    <div className="app-shell">
      {bannerText ? (
        <div
          className={`org-banner ${org.maintenanceMode ? "org-banner-maint" : ""}`}
          role="status"
        >
          {bannerText}
        </div>
      ) : null}
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={32} height={32} />
          </div>
          <div className="brand-text">
            <strong>{tr("brand")}</strong>
            <span>{isDesktop() ? tr("brandDesktop") : tr("brandWeb")}</span>
          </div>
        </div>
        <nav className="app-nav">
          <NavLink to="/rx-editor" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navRxEditor")}
          </NavLink>
          {org.features.library ? (
            <NavLink to="/library" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navLibrary")}
            </NavLink>
          ) : null}
          <NavLink to="/print-profiles" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navPrintProfiles")}
          </NavLink>
          <NavLink to="/assistants" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navAssistants")}
          </NavLink>
          <NavLink to="/chambers" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navChambers")}
          </NavLink>
          <NavLink to="/profile" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navProfile")}
          </NavLink>
        </nav>
        <div className="header-spacer" />
        <div className="header-meta">
          <select
            className="header-select"
            aria-label={tr("language")}
            title={tr("language")}
            value={locale}
            onChange={(e) => setLocale(e.target.value === "bn" ? "bn" : "en")}
          >
            <option value="en">{tr("langEn")}</option>
            <option value="bn">{tr("langBn")}</option>
          </select>
          <span className={`sync-chip ${chipClass}`} title={sync.message}>
            {labelForChip(sync)}
          </span>
          <button
            className="btn btn-header"
            type="button"
            onClick={() => {
              void (async () => {
                toast("Syncing…", "ok");
                await refresh();
                const result = await flush();
                if (result.error) toast(result.error, "err");
                else if (result.remaining)
                  toast(`Still pending · ${result.remaining}`, "err");
                else {
                  const bits = [];
                  if (result.flushed) bits.push(`pushed ${result.flushed}`);
                  if (result.pull?.merged) bits.push(`pulled ${result.pull.merged}`);
                  toast(bits.length ? `Synced · ${bits.join(", ")}` : "Already in sync", "ok");
                }
              })();
            }}
          >
            {tr("syncNow")}
          </button>
          {session.chambers.length > 0 && (
            <select
              className="header-select"
              aria-label={tr("activeChamber")}
              value={session.activeChamberId || ""}
              disabled={geo.chamberSelectLocked}
              title={
                geo.chamberSelectLocked
                  ? "Location has you at this chamber. Turn off auto chamber to pick a different one."
                  : tr("activeChamber")
              }
              onChange={(e) => {
                const id = e.target.value;
                if (geo.chamberSelectLocked) {
                  toast(
                    "Auto chamber is on and you are at this location’s chamber. Turn auto off to choose another.",
                    "err"
                  );
                  return;
                }
                setChamber(id);
                const name =
                  session.chambers.find((c) => c.id === id)?.name || "Chamber";
                toast(
                  geoOn
                    ? `${name} selected (auto will update when your location matches another chamber)`
                    : `Chamber · ${name}`,
                  "ok"
                );
              }}
            >
              {session.chambers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <button
            className={`btn btn-header geo-chamber-chip${geoOn ? " is-on" : ""}`}
            type="button"
            title={
              geoOn
                ? "Location picks your chamber when you are inside its area. Click to turn off so you can choose freely."
                : "Turn on automatic chamber from device location (needs internet)."
            }
            onClick={() => {
              const next = !geoOn;
              setGeoChamberAutoEnabled(next);
              setGeoOn(next);
              clearGeoChamberManualPause();
              window.dispatchEvent(new Event("cos:geo-chamber-pref"));
              toast(
                next
                  ? "Auto chamber on — location sets your chamber when you are on site"
                  : "Auto chamber off — your chamber choice stays until you change it",
                "ok"
              );
            }}
          >
            {geo.label}
          </button>
          <Link
            to="/profile"
            className="header-avatar"
            title={`${session.doctor.name} · ${tr("navProfile")}`}
            aria-label={tr("navProfile")}
          >
            {session.doctor.avatarUrl ? (
              <img src={session.doctor.avatarUrl} alt="" />
            ) : (
              <span aria-hidden="true">
                {session.doctor.name
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase() || "")
                  .join("") || "?"}
              </span>
            )}
          </Link>
          <Link to="/profile" className="header-doctor" title={tr("navProfile")}>
            {session.doctor.name}
            <em>{session.doctor.bmdc}</em>
          </Link>
          <button className="btn btn-header" type="button" onClick={logout}>
            {tr("signOut")}
          </button>
        </div>
      </header>
      <main className="app-main">
        <RouteErrorBoundary>
          <Outlet />
        </RouteErrorBoundary>
      </main>
      {org.features.helper ? <HelperDock /> : null}
    </div>
  );
}
