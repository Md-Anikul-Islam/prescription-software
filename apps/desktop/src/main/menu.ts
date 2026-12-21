import { BrowserWindow, Menu, shell } from "electron";
import { openPanelWindow } from "./window";
import {
  DOCTOR_VITE_DEV_URL,
  resolveDoctorLoadTarget,
  resolveDoctorPage,
  useViteDoctorUi,
} from "./paths";
import { checkForUpdates } from "./updater";

export function buildAppMenu(getWindow: () => BrowserWindow | null): void {
  const navigateDoctor = (page: string, hashRoute?: string) => {
    const win = getWindow();
    if (!win) return;

    if (useViteDoctorUi() || process.env.CLINICAL_OS_URL) {
      const remote = process.env.CLINICAL_OS_URL;
      const target = resolveDoctorLoadTarget(page);
      const base =
        remote ||
        (target.type === "url" ? target.target : null) ||
        DOCTOR_VITE_DEV_URL;
      const route = hashRoute || "/login";
      if (remote || target.type === "url") {
        void win.loadURL(`${base.replace(/\/$/, "")}/#${route}`);
      } else {
        void win.loadFile(target.target, { hash: route });
      }
    } else {
      win.loadFile(resolveDoctorPage(page)).catch(console.error);
    }

    if (win.isMinimized()) win.restore();
    win.focus();
  };

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        {
          label: "Print…",
          accelerator: "CmdOrCtrl+P",
          click: () => {
            const win = BrowserWindow.getFocusedWindow() || getWindow();
            if (!win) return;
            // Let the doctor UI open Rx print preview (Ctrl+P). Printing the
            // live window would capture the editor chrome instead of the pad.
            void win.webContents.executeJavaScript(
              `window.dispatchEvent(new KeyboardEvent("keydown", { key: "p", ctrlKey: true, bubbles: true, cancelable: true }))`,
            );
          },
        },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Doctor",
      submenu: [
        {
          label: "Sign in",
          accelerator: "CmdOrCtrl+0",
          click: () => navigateDoctor("login.html", "/login"),
        },
        {
          label: "Workbench",
          accelerator: "CmdOrCtrl+1",
          click: () => navigateDoctor("workbench.html", "/workbench"),
        },
        {
          label: "Patients",
          accelerator: "CmdOrCtrl+2",
          click: () => navigateDoctor("patients.html", "/patients"),
        },
        {
          label: "Queue",
          accelerator: "CmdOrCtrl+3",
          click: () => navigateDoctor("queue.html", "/queue"),
        },
        {
          label: "Clinic plan & billing",
          click: () => navigateDoctor("workbench.html", "/billing"),
        },
      ],
    },
    {
      label: "Panels",
      submenu: [
        {
          label: "Admin / Super Admin",
          accelerator: "CmdOrCtrl+Shift+A",
          click: () => {
            void openPanelWindow("admin");
          },
        },
        {
          label: "Assistant",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => {
            void openPanelWindow("assistant");
          },
        },
        {
          label: "Patient Rx view",
          accelerator: "CmdOrCtrl+Shift+P",
          click: () => {
            void openPanelWindow("patient");
          },
        },
        {
          label: "Pharmacy verify",
          accelerator: "CmdOrCtrl+Shift+Y",
          click: () => {
            void openPanelWindow("pharmacy");
          },
        },
        {
          label: "Store / download",
          accelerator: "CmdOrCtrl+Shift+O",
          click: () => {
            void openPanelWindow("store");
          },
        },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Check for updates…",
          click: () => {
            // If an update is already downloaded, this restarts to install.
            void checkForUpdates(true);
          },
        },
        {
          label: "Open user data folder",
          click: async () => {
            const { ensureDataDirs } = await import("./paths");
            const { root } = ensureDataDirs();
            await shell.openPath(root);
          },
        },
        {
          label: "Clinical OS docs (plan)",
          click: async () => {
            const path = await import("node:path");
            const { app } = await import("electron");
            const plan = app.isPackaged
              ? null
              : path.resolve(__dirname, "..", "..", "..", "..", "DEVELOPMENT_PLAN.md");
            if (plan) await shell.openPath(plan);
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
