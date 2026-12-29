/** The doctor app's own print profile pages, opened inside the admin panel for one doctor. */
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "../../../web-doctor/src/styles/app.css";
import { ToastProvider } from "../../../web-doctor/src/lib/toast.tsx";
import { setAdminHost } from "../../../web-doctor/src/print-profiles/host.ts";
import { PrintProfilesPage } from "../../../web-doctor/src/print-profiles/pages/PrintProfilesPage.tsx";
import { PrintProfileEditorPage } from "../../../web-doctor/src/print-profiles/pages/PrintProfileEditorPage.tsx";
import { setHelperSession } from "./auth.js";
import { request, send } from "./client.js";

const root = createRoot(document.getElementById("root"));
const note = (text) => root.render(h("p", { style: { padding: 24 } }, text));

/** Same shapes the doctor app builds from /auth/me. */
function toSession(me, chamberId) {
  const chambers = (me.chambers || [])
    .map((link) => link.chamber || link)
    .map((c) => ({
      ...c,
      address: c.address || "",
      phone: c.phone || "",
      hours: c.hours || "",
      fee: Number(c.feeBdt ?? 0),
      logoUrl: c.logoUrl || "",
      padAccent: c.padAccent || "#0b5f4b",
      paperDefault: c.paperDefault || "a5",
    }));
  return {
    doctor: {
      id: me.id,
      name: me.fullName || "",
      qualification: me.qualification || "MBBS",
      bmdc: me.bmdcNumber || "—",
      phone: me.phone || "",
      email: me.email || "",
      specialty: me.specialty || "",
      role: me.role,
      avatarUrl: me.avatarUrl || "",
    },
    chambers,
    activeChamberId: chambers.some((c) => c.id === chamberId) ? chamberId : null,
  };
}

async function start(chamberId) {
  note("Loading…");
  try {
    const session = toSession(await request("/context"), chamberId);
    if (!session.activeChamberId) return note("This chamber is inactive. Activate it before setting up print profiles.");
    setHelperSession(session);
    setAdminHost({ doctorName: session.doctor.name, request });
    root.render(
      h(
        ToastProvider,
        null,
        h(
          MemoryRouter,
          { initialEntries: ["/print-profiles"] },
          // Same surroundings as in the doctor app, so the pages look and scroll alike.
          h(
            "div",
            { className: "app-shell" },
            h("main", { className: "app-main" }, routes)
          )
        )
      )
    );
  } catch (err) {
    note(err.message || "Could not load this doctor's print profiles");
  }
}

const routes = h(
  Routes,
  null,
  h(Route, { path: "/print-profiles", element: h(PrintProfilesPage) }),
  h(Route, { path: "/print-profiles/:id", element: h(PrintProfileEditorPage) })
);

let started = false;
window.addEventListener("message", (e) => {
  if (e.source !== window.parent || e.data?.channel !== "cos-print-admin") return;
  if (e.data.type === "start" && !started) {
    started = true;
    void start(e.data.chamberId);
  }
  if (e.data.type === "close") {
    // The editor cancels beforeunload while it has unsaved changes.
    const probe = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(probe);
    if (!probe.defaultPrevented || window.confirm("Close without saving your changes?")) send({ type: "closed" });
  }
});

if (window.parent === window) note("Open print profiles from Chambers in the admin panel.");
else send({ type: "ready" });
