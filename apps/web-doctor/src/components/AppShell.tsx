import { connectRealtime, onSignal, poll } from "../lib/realtime";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect, useState, type ReactNode } from "react";
import { refreshCatalogAfterChange, startCatalog } from "../catalog/catalog";
import { pullItemsAfterChange } from "../doctorData/items";
import { hydratePadLayoutFromServer } from "../lib/padLayout";
import { startGroups } from "../groups/store";
import { startItems } from "../doctorData/items";
import { useAuth } from "../lib/auth";
import {
  clearGeoChamberManualPause,
  isGeoChamberAutoEnabled,
  setGeoChamberAutoEnabled,
} from "../lib/chamberGeo";
import { useT } from "../lib/i18n";
import { getOrgPublicCached, loadOrgPublic, type OrgPublic } from "../lib/orgControls";
import { hydratePrefsFromServer } from "../lib/prefs";
import { useToast } from "../lib/toast";
import { useChamberGeoAuto } from "../lib/useChamberGeoAuto";
import {
  flush,
  getStatus,
  start as startSync,
  subscribe,
  type SyncStatus,
} from "../sync/engine";
import { ChamberMenu, DoctorMenu, SyncMenu } from "./HeaderMenus";
import { QueueMenu } from "../queue/QueueMenu";
import { watchQueue } from "../queue/store";
import { HelperDock } from "./HelperDock";
import { RouteErrorBoundary } from "./RouteErrorBoundary";

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <RouteErrorBoundary key={location.pathname}>{children}</RouteErrorBoundary>;
}

export function AppShell() {
  const { session, logout, setChamber, refresh } = useAuth();
  const location = useLocation();
  const { toast } = useToast();
  const tr = useT();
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
    if (!doctorId) return;
    void hydratePadLayoutFromServer();
    const stops = [
      onSignal(["catalog"], () => void refreshCatalogAfterChange()),
      onSignal(["layout"], () => {
        void pullItemsAfterChange();
        void hydratePadLayoutFromServer();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [doctorId]);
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
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "p") return;
      if (location.pathname === "/rx-editor") return;
      e.preventDefault();
      window.print();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [location.pathname]);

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
    const stops = [poll(pull, { live: 60_000, offline: 15_000 }), onSignal(["org"], pull)];
    const onFocus = () => pull();
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // Here, not on the queue page: calls are read aloud whatever page is open.
  const chamberId = session?.activeChamberId || session?.chambers[0]?.id || null;
  useEffect(() => watchQueue(chamberId), [chamberId]);
  const userId = session?.doctor.id;
  useEffect(() => (userId ? connectRealtime(chamberId) : undefined), [userId, chamberId]);

  if (!session) return null;

  const syncNow = async () => {
    await refresh();
    const result = await flush();
    if (result.error) toast(result.error, "err");
    else if (result.remaining) toast(`Still pending · ${result.remaining}`, "err");
    else {
      const bits = [];
      if (result.flushed) bits.push(`pushed ${result.flushed}`);
      if (result.pull?.merged) bits.push(`pulled ${result.pull.merged}`);
      toast(bits.length ? `Synced · ${bits.join(", ")}` : "Already in sync", "ok");
    }
  };

  const pickChamber = (id: string) => {
    setChamber(id);
    const name = session.chambers.find((c) => c.id === id)?.name || "Chamber";
    toast(geoOn ? `${name} selected (auto will update when your location matches another chamber)` : `Chamber · ${name}`, "ok");
  };

  const setAutoChamber = (on: boolean) => {
    setGeoChamberAutoEnabled(on);
    setGeoOn(on);
    clearGeoChamberManualPause();
    window.dispatchEvent(new Event("cos:geo-chamber-pref"));
  };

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
          <strong className="brand-text">{tr("brand")}</strong>
        </div>
        <nav className="app-nav">
          <NavLink to="/rx-editor" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navRxEditor")}
          </NavLink>
          <NavLink to="/queue" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navQueue")}
          </NavLink>
          {org.tourMode || org.features.appointments !== false ? (
            <NavLink to="/appointments" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navAppointments")}
            </NavLink>
          ) : null}
          <NavLink to="/patients" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navPatients")}
          </NavLink>
          <NavLink to="/reports" className={({ isActive }) => (isActive ? "active" : "")}>
            {tr("navReports")}
          </NavLink>
          {org.tourMode || org.features.library ? (
            <NavLink to="/library" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navLibrary")}
            </NavLink>
          ) : null}
          {org.tourMode || org.features.printProfiles !== false ? (
            <NavLink to="/print-profiles" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navPrintProfiles")}
            </NavLink>
          ) : null}
          {org.tourMode || org.features.assistants !== false ? (
            <NavLink to="/assistants" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navAssistants")}
            </NavLink>
          ) : null}
          {org.tourMode || org.features.chambers !== false ? (
            <NavLink to="/chambers" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navChambers")}
            </NavLink>
          ) : null}
          {org.tourMode || org.features.visitFees !== false ? (
            <NavLink to="/accounts" className={({ isActive }) => (isActive ? "active" : "")}>
              {tr("navAccounts")}
            </NavLink>
          ) : null}
        </nav>
        <div className="hdr-tools">
          <QueueMenu />
          <SyncMenu sync={sync} onSync={syncNow} />
          <ChamberMenu
            session={session}
            auto={geoOn}
            locked={geo.chamberSelectLocked}
            here={geo.matchedChamberId}
            locationLabel={geo.label}
            onPick={pickChamber}
            onAuto={setAutoChamber}
          />
          <DoctorMenu session={session} onSignOut={logout} />
        </div>
      </header>
      <main className="app-main">
        <RoutedErrorBoundary>
          <Outlet />
        </RoutedErrorBoundary>
      </main>
      {org.features.helper ? <HelperDock /> : null}
    </div>
  );
}
