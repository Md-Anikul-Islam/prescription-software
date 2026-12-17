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
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { RxEditorPage } from "./editor/RxEditorPage";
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
      <LocaleProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <RequireAuth>
                  <AppShell />
                </RequireAuth>
              }
            >
              <Route path="/workbench" element={<WorkbenchPage />} />
              {/* Patients + Queue live inside Rx editor Patient drawer — old URLs redirect. */}
              <Route path="/patients" element={<Navigate to="/rx-editor" replace />} />
              <Route path="/queue" element={<Navigate to="/rx-editor" replace />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/page-setting" element={<PageSettingPage />} />
              <Route path="/rx-editor" element={<RxEditorPage />} />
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
            <Route path="*" element={<Navigate to="/rx-editor" replace />} />
          </Routes>
        </AuthProvider>
      </LocaleProvider>
    </ToastProvider>
  );
}
