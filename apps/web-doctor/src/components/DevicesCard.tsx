import { useCallback, useEffect, useState } from "react";
import { listDevices, logoutAll, signOutDevice, type Device } from "../api/client";
import { useAuth } from "../lib/auth";
import { useToast } from "../lib/toast";

const APP_NAMES: Record<string, string> = { doctor: "Doctor", assistant: "Assistant", admin: "Admin" };
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** Where the doctor is signed in, for a lost or shared computer. */
export function DevicesCard() {
  const { logout } = useAuth();
  const { toast } = useToast();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDevices(await listDevices());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not sign out");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card profile-card" aria-labelledby="devices-title">
      <h2 id="devices-title" className="profile-locked-title" style={{ marginTop: 0 }}>Signed-in devices</h2>
      {failed ? <p className="muted">Could not load the list. It needs an internet connection.</p> : null}
      {devices?.map((d) => (
        <div key={d.id} className="actions-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <strong>{d.deviceName || "Unknown device"}</strong>
            {d.current ? " · this device" : ""}
            <div className="muted small">
              {d.app ? `${APP_NAMES[d.app] ?? d.app} app · ` : ""}last used {when(d.lastUsedAt)}
            </div>
          </div>
          {d.current ? null : (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => void run(async () => { await signOutDevice(d.id); await load(); })}
            >
              Sign out
            </button>
          )}
        </div>
      ))}
      <div className="actions-row">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Sign out on every device, including this one?")) void run(async () => { await logoutAll(); logout(); });
          }}
        >
          Sign out everywhere
        </button>
      </div>
    </section>
  );
}
