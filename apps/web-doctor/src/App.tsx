import type { ReactNode } from "react";
import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { FeatureGate } from "./components/FeatureGate";
import { AuthProvider, useAuth } from "./lib/auth";
import { DialogProvider } from "./lib/dialog";
import { LocaleProvider, useT } from "./lib/i18n";
import { loadOrgPublic } from "./lib/orgControls";
import { ToastProvider } from "./lib/toast";
import { AssistantsPage } from "./pages/AssistantsPage";
import { ChambersPage } from "./pages/ChambersPage";
import { LibraryPage } from "./pages/LibraryPage";
import { LoginPage } from "./pages/LoginPage";
import { BillingPage } from "./pages/BillingPage";
import { AccountsPage } from "./pages/AccountsPage";
import { MyItemsPage } from "./my-items/MyItemsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RxEditorPage } from "./editor/RxEditorPage";
import { PatientPage } from "./patients/PatientPage";
import { PatientsPage } from "./patients/PatientsPage";
import { AppointmentsPage } from "./appointments/AppointmentsPage";
import { QueuePage } from "./queue/QueuePage";
import { QueueSetupPage } from "./queue/QueueSetupPage";
import { ScreenPage } from "./queue/ScreenPage";
import { ReportsPage } from "./reports/ReportsPage";
import { PrintProfilesPage } from "./print-profiles/pages/PrintProfilesPage";

// The profile editor carries TipTap; load it only when opened.
const PrintProfileEditorPage = lazy(() =>
  import("./print-profiles/pages/PrintProfileEditorPage").then((m) => ({ default: m.PrintProfileEditorPage })),
);

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const tr = useT();
  if (loading) {
    return (
      <div className="login-panel">
        <p className="muted">{tr("restoring")}</p>
      </div>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  useEffect(() => {
    void loadOrgPublic();
  }, []);

  return (
    <ToastProvider>
      <DialogProvider>
        <LocaleProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              {/* Waiting-room TV: opened by its link, without a login. */}
              <Route path="/screen/:key" element={<ScreenPage />} />
              <Route
                element={
                  <RequireAuth>
                    <AppShell />
                  </RequireAuth>
                }
              >
                {/* Classic workbench + Page Setting retired from nav; Print profiles owns paper layout. */}
                <Route path="/workbench" element={<Navigate to="/rx-editor" replace />} />
                <Route path="/page-setting" element={<Navigate to="/print-profiles" replace />} />
                <Route path="/patients" element={<PatientsPage />} />
                <Route path="/patients/:id" element={<PatientPage />} />
                <Route path="/queue" element={<QueuePage />} />
                <Route path="/appointments" element={<FeatureGate feature="appointments"><AppointmentsPage /></FeatureGate>} />
                <Route path="/queue/setup" element={<FeatureGate feature="queueScreen"><QueueSetupPage /></FeatureGate>} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/assistants" element={<FeatureGate feature="assistants"><AssistantsPage /></FeatureGate>} />
                <Route path="/chambers" element={<FeatureGate feature="chambers"><ChambersPage /></FeatureGate>} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/my-items" element={<FeatureGate feature="doctorItems"><MyItemsPage /></FeatureGate>} />
                <Route path="/billing" element={<BillingPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/accounts" element={<FeatureGate feature="visitFees"><AccountsPage /></FeatureGate>} />
                <Route path="/rx-editor" element={<RxEditorPage />} />
                <Route path="/print-profiles" element={<FeatureGate feature="printProfiles"><PrintProfilesPage /></FeatureGate>} />
                <Route
                  path="/print-profiles/:id"
                  element={
                    <FeatureGate feature="printProfiles">
                      <Suspense fallback={<p className="muted">Loading…</p>}>
                        <PrintProfileEditorPage />
                      </Suspense>
                    </FeatureGate>
                  }
                />
              </Route>
              <Route path="*" element={<Navigate to="/rx-editor" replace />} />
            </Routes>
          </AuthProvider>
        </LocaleProvider>
      </DialogProvider>
    </ToastProvider>
  );
}
