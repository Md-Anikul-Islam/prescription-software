import type { ReactNode } from "react";
import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { AuthProvider, useAuth } from "./lib/auth";
import { LocaleProvider, useT } from "./lib/i18n";
import { loadOrgPublic } from "./lib/orgControls";
import { ToastProvider } from "./lib/toast";
import { LibraryPage } from "./pages/LibraryPage";
import { LoginPage } from "./pages/LoginPage";
import { PageSettingPage } from "./pages/PageSettingPage";
import { PatientsPage } from "./pages/PatientsPage";
import { QueuePage } from "./pages/QueuePage";
import { StarterPage } from "./pages/StarterPage";
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { RxEditorPage } from "./editor/RxEditorPage";
import { PrintProfilesPage } from "./print-profiles/pages/PrintProfilesPage";

// The profile editor carries TipTap; load it only when opened.
const PrintProfileEditorPage = lazy(() =>
  import("./print-profiles/pages/PrintProfileEditorPage").then((m) => ({ default: m.PrintProfileEditorPage })),
);

/** Client kickoff demo: medicines + Rx draft only (no auth / shell). */
const STARTER_ONLY =
  String(import.meta.env.VITE_STARTER || "").toLowerCase() === "1" ||
  String(import.meta.env.VITE_STARTER || "").toLowerCase() === "true";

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
    if (!STARTER_ONLY) void loadOrgPublic();
  }, []);

  if (STARTER_ONLY) {
    return (
      <Routes>
        <Route path="/starter" element={<StarterPage />} />
        <Route path="*" element={<StarterPage />} />
      </Routes>
    );
  }

  return (
    <ToastProvider>
      <LocaleProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/starter" element={<StarterPage />} />
            <Route
              element={
                <RequireAuth>
                  <AppShell />
                </RequireAuth>
              }
            >
              <Route path="/rx-editor" element={<RxEditorPage />} />
              <Route path="/workbench" element={<WorkbenchPage />} />
              <Route path="/patients" element={<PatientsPage />} />
              <Route path="/queue" element={<QueuePage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/page-setting" element={<PageSettingPage />} />
              <Route path="/print-profiles" element={<PrintProfilesPage />} />
              <Route
                path="/print-profiles/:id"
                element={
                  <Suspense fallback={<p className="muted">Loading…</p>}>
                    <PrintProfileEditorPage />
                  </Suspense>
                }
              />
            </Route>
            {/* Client visits still land on classic workbench progressive surface; Rx editor available in nav. */}
            <Route path="*" element={<Navigate to="/workbench" replace />} />
          </Routes>
        </AuthProvider>
      </LocaleProvider>
    </ToastProvider>
  );
}
