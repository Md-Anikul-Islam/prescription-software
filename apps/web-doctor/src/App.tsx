import type { ReactNode } from "react";
import { useEffect } from "react";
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
import { WorkbenchPage } from "./pages/WorkbenchPage";
import { RxEditorPage } from "./editor/RxEditorPage";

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
              <Route path="/patients" element={<PatientsPage />} />
              <Route path="/queue" element={<QueuePage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/page-setting" element={<PageSettingPage />} />
              <Route path="/rx-editor" element={<RxEditorPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/workbench" replace />} />
          </Routes>
        </AuthProvider>
      </LocaleProvider>
    </ToastProvider>
  );
}
