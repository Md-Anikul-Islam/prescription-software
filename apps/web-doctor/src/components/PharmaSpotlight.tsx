import { useEffect, useState } from "react";
import { apiBase } from "../api/client";
import { getOrgPublicCached, loadOrgPublic, subscribeOrgPublic } from "../lib/orgControls";
import { openExternal } from "../lib/desktop";
import { onSignal, poll } from "../lib/realtime";

type Props = {
  /** Large sticky brand unit on workbench/starter; smaller on login. */
  variant?: "workbench" | "login" | "starter" | "editor";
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

export function PharmaSpotlight({ variant = "workbench" }: Props) {
  const [tick, setTick] = useState(0);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    const unsub = subscribeOrgPublic(() => {
      setBroken(false);
      setTick((n) => n + 1);
    });
    const pull = () => {
      void loadOrgPublic();
    };
    pull();
    const stops = [poll(pull, { live: 60_000, offline: 15_000 }), onSignal(["org"], pull)];
    const onFocus = () => pull();
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      unsub();
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  void tick;
  const sponsor = getOrgPublicCached().sponsor;
  const needsImage = variant === "workbench" || variant === "starter";

  if (!sponsor.enabled) return null;
  if (!sponsor.imageUrl && !sponsor.title) return null;
  if (needsImage && !sponsor.imageUrl) return null;

  const src = !broken ? resolveSrc(sponsor.imageUrl) : "";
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
            onError={() => setBroken(true)}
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
