import { useEffect, useState } from "react";
import { apiBase } from "../api/client";
import {
  getMySponsor,
  loadLoginSponsor,
  loadOrgPublic,
  subscribeOrgPublic,
  type OrgSponsor,
} from "../lib/orgControls";
import { openExternal } from "../lib/desktop";
import { onSignal, poll } from "../lib/realtime";

type Props = {
  /** Large sticky brand unit on workbench/starter; smaller on login. */
  variant?: "workbench" | "login" | "starter" | "editor";
  /** Login screen: the last doctor who signed in on this device. Signed-in doctors get their own. */
  deviceDoctor?: string;
};

function resolveSrc(url: string) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  // Uploaded original creative — API serves exact bytes from disk (no recompression).
  if (url.startsWith("/org/")) {
    return `${apiBase().replace(/\/$/, "")}${url}`;
  }
  if (url.startsWith("/")) {
    const base = import.meta.env.BASE_URL || "/";
    const path = `${base.replace(/\/$/, "")}${url}`;
    return `${path}${path.includes("?") ? "&" : "?"}v=20261205b`;
  }
  return url;
}

export function PharmaSpotlight({ variant = "workbench", deviceDoctor = "" }: Props) {
  const [tick, setTick] = useState(0);
  const [brokenSrc, setBrokenSrc] = useState("");
  const [guest, setGuest] = useState<OrgSponsor | null>(null);
  const guestMode = variant === "login";

  useEffect(() => {
    // Nobody has signed in on this device: no spotlight.
    if (guestMode && !deviceDoctor) return;
    const unsub = subscribeOrgPublic(() => {
      setBrokenSrc("");
      setTick((n) => n + 1);
    });
    let live = true;
    let asked = 0;
    const pull = () => {
      if (!guestMode) {
        void loadOrgPublic();
        return;
      }
      const n = ++asked;
      return loadLoginSponsor(deviceDoctor).then((next) => {
        if (!live || n !== asked || !next) return;
        setGuest(next);
        setBrokenSrc("");
      });
    };
    void pull();
    const stops = [poll(pull, { live: 60_000, offline: 15_000 }), onSignal(["org"], pull)];
    const onFocus = () => pull();
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      live = false;
      unsub();
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [guestMode, deviceDoctor]);

  void tick;
  const sponsor = !guestMode ? getMySponsor() : deviceDoctor ? guest : null;
  const needsImage = variant === "workbench" || variant === "starter";

  if (!sponsor?.enabled) return null;
  if (!sponsor.imageUrl && !sponsor.title) return null;
  if (needsImage && !sponsor.imageUrl) return null;

  const full = resolveSrc(sponsor.imageUrl);
  const src = full && full !== brokenSrc ? full : "";
  if (needsImage && !src) return null;

  const variantClass =
    variant === "login"
      ? "pharma-spotlight-login"
      : variant === "starter"
        ? "pharma-spotlight-starter"
        : variant === "editor"
          ? "pharma-spotlight-editor"
          : "pharma-spotlight-workbench";

  const official = variant === "login" || variant === "editor";
  const className = ["pharma-spotlight", variantClass, official ? "is-official" : "", sponsor.linkUrl ? "is-link" : ""]
    .filter(Boolean)
    .join(" ");

  const body = (
    <>
      {official ? (
        <div className="pharma-spotlight-disclosure">
          <span>Sponsored</span>
          <span>Partner information · not printed</span>
        </div>
      ) : null}
      {src ? (
        <div className="pharma-spotlight-media">
          <img
            className="pharma-spotlight-img"
            src={src}
            alt={sponsor.title || "Partner product"}
            loading="eager"
            decoding="async"
            onError={() => setBrokenSrc(src)}
          />
        </div>
      ) : null}
      {!official || !src ? (
        <div className="pharma-spotlight-copy">
          <span className="pharma-spotlight-eyebrow">{sponsor.eyebrow || "Partner product"}</span>
          {sponsor.title ? <strong>{sponsor.title}</strong> : null}
          {sponsor.caption ? <span className="pharma-spotlight-caption">{sponsor.caption}</span> : null}
          {needsImage ? (
            <span className="pharma-spotlight-note">Screen branding only · not printed on the pad</span>
          ) : null}
        </div>
      ) : null}
    </>
  );

  if (sponsor.linkUrl) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => void openExternal(sponsor.linkUrl)}
        aria-label={sponsor.title || "Partner product"}
      >
        {body}
      </button>
    );
  }

  return (
    <aside className={className} aria-label="Partner product branding">
      {body}
    </aside>
  );
}
