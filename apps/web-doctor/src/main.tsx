import { startUpdates } from "../../shared/updates.mjs";
import { StrictMode } from "react";

startUpdates("doctor");
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import "./styles/app.css";

// HashRouter so Electron file:// / loadFile packaging works without a server.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>
);
