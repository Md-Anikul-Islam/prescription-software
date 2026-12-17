import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import * as api from "../api/client";
import { PharmaSpotlight } from "../components/PharmaSpotlight";
import { useAuth } from "../lib/auth";
import { useLocale, useT } from "../lib/i18n";
import {
  isDeviceTrusted,
  loadLoginRemember,
  saveLoginRemember,
  trustDeviceForDays,
} from "../lib/loginRemember";
import { loadOrgPublic, subscribeOrgPublic } from "../lib/orgControls";
import { useToast } from "../lib/toast";

const SEED_PHONE = "+8801711000000";
const SEED_BMDC = "A-54321";

type SignInMethod = "otp" | "password";

export function LoginPage() {
  const { session, loading, setSession } = useAuth();
  const { toast } = useToast();
  const { locale, setLocale } = useLocale();
  const tr = useT();
  const remembered = loadLoginRemember();
  const trusted = isDeviceTrusted(remembered);
  const [phone, setPhone] = useState(remembered?.phone || SEED_PHONE);
  const [bmdc, setBmdc] = useState(remembered?.bmdc || SEED_BMDC);
  const [otp, setOtp] = useState(trusted ? "" : "123456");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(remembered?.remember === true || trusted);
  const [method, setMethod] = useState<SignInMethod>(trusted ? "password" : "otp");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  const [modeLabel, setModeLabel] = useState("…");
  const [orgReady, setOrgReady] = useState(0);

  useEffect(() => {
    api
      .authStatus()
      .then((st) => {
        setModeLabel(`OTP ${st.otp?.mode || "?"} · BMDC ${st.bmdc?.mode || "?"}`);
      })
      .catch(() => setModeLabel("API offline"));
  }, []);

  useEffect(() => {
    void loadOrgPublic().then(() => setOrgReady((n) => n + 1));
    return subscribeOrgPublic(() => setOrgReady((n) => n + 1));
  }, []);

  // Trusted PC can use password; otherwise force OTP path.
  useEffect(() => {
    if (!trusted && method === "password") setMethod("otp");
  }, [trusted, method]);

  if (!loading && session) {
    return <Navigate to="/rx-editor" replace />;
  }

  async function onSendOtp() {
    setError("");
    setOtpBusy(true);
    try {
      const res = await api.requestOtp(phone.trim());
      const via = (res.channels || ["sms"]).join("+");
      const hint = res.dryRun
        ? `OTP dry-run via ${via}${res.demoHint ? " · " + res.demoHint : ""}`
        : `OTP sent via ${via}${res.email ? " incl. email" : ""} · ${res.expiresInSec}s`;
      toast(hint, "ok");
      setOtp("");
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : "OTP request failed";
      setError(msg);
      toast(msg, "err");
    } finally {
      setOtpBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const usePassword = method === "password";
      if (!usePassword) {
        const pre = await api.verifyBmdc(bmdc.trim(), phone.trim()).catch(() => null);
        if (pre && pre.ok === false) {
          throw new Error(pre.reason || "BMDC check failed");
        }
      }
      const next = await api.login({
        phone: phone.trim(),
        bmdc: bmdc.trim(),
        ...(usePassword ? { password: password.trim() } : { otp: otp.trim() }),
      });
      setSession(next);
      if (remember) {
        saveLoginRemember({
          phone: phone.trim(),
          bmdc: bmdc.trim(),
          remember: true,
          trustedUntil: usePassword
            ? remembered?.trustedUntil && isDeviceTrusted(remembered)
              ? remembered.trustedUntil
              : trustDeviceForDays(30)
            : trustDeviceForDays(30),
        });
      } else {
        saveLoginRemember({ phone: "", bmdc: "", remember: false });
      }
      toast(
        usePassword
          ? `Signed in as ${next.doctor.name}`
          : `Signed in as ${next.doctor.name}${remember ? " · this PC remembered" : ""}`,
        "ok"
      );
    } catch (ex) {
      const msg = ex instanceof Error ? ex.message : "Sign-in failed";
      setError(msg);
      toast(msg, "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-hero" aria-label="Product introduction">
        <div>
          <div className="brand">
            <div className="brand-mark">
              <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={44} height={44} />
            </div>
            <div className="brand-text">
              <strong>Clinical OS</strong>
              <span>Bangladesh · Clinical Practice Platform</span>
            </div>
          </div>
          <h1>One doctor. One record. Every chamber.</h1>
          <p>
            Doctors sign in with mobile number + BMDC + OTP. On a remembered PC you can unlock with
            password instead. Assistants use a separate email login on the assistant panel.
          </p>
          <div className="hero-badges">
            <span className="hero-badge">ISO-aligned access control</span>
            <span className="hero-badge">HL7 FHIR-ready model</span>
            <span className="hero-badge">Offline-first host</span>
            <span className="hero-badge">DGHS drug KB</span>
          </div>
        </div>
        <p className="compliance-note">
          Assistive clinical software only. Final prescribing authority remains with the registered
          medical practitioner. Demo environment — seed accounts talk to the shared PostgreSQL API.
        </p>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={onSubmit} autoComplete="on">
          <div className="actions-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ margin: 0 }}>{tr("signIn")}</h2>
            <label className="field field-inline" style={{ margin: 0 }}>
              <span className="muted small">{tr("language")}</span>
              <select
                className="header-select"
                value={locale}
                onChange={(e) => setLocale(e.target.value === "bn" ? "bn" : "en")}
                aria-label={tr("language")}
              >
                <option value="en">{tr("langEn")}</option>
                <option value="bn">{tr("langBn")}</option>
              </select>
            </label>
          </div>
          <p className="lede">
            Choose one method below. This is not email login — use your clinic mobile and BMDC
            number.
          </p>

          <div className="login-method" role="tablist" aria-label="Sign-in method">
            <button
              type="button"
              role="tab"
              aria-selected={method === "otp"}
              className={`login-method-btn ${method === "otp" ? "active" : ""}`}
              onClick={() => {
                setMethod("otp");
                setPassword("");
                setError("");
              }}
            >
              Phone + OTP
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === "password"}
              className={`login-method-btn ${method === "password" ? "active" : ""}`}
              disabled={!trusted}
              title={
                trusted
                  ? "Unlock this remembered PC with your account password"
                  : "Available after a successful OTP on this PC with “Remember” checked"
              }
              onClick={() => {
                if (!trusted) return;
                setMethod("password");
                setOtp("");
                setError("");
              }}
            >
              Password unlock
            </button>
          </div>

          {method === "otp" ? (
            <p className="login-method-hint">
              Step 1: enter phone + BMDC → <strong>Send OTP</strong>. Step 2: enter the code →{" "}
              <strong>Continue</strong>. Demo code: <kbd>123456</kbd>.
            </p>
          ) : (
            <p className="login-method-hint">
              This PC is trusted. Enter your account password to unlock (no OTP needed).
            </p>
          )}

          <div className="stack">
            <label className="field">
              <span>Mobile number</span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>BMDC registration</span>
              <input
                value={bmdc}
                onChange={(e) => setBmdc(e.target.value)}
                required
                autoComplete="off"
              />
            </label>

            {method === "otp" ? (
              <label className="field">
                <span>OTP code</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  required
                  autoComplete="one-time-code"
                  placeholder="6-digit code"
                />
              </label>
            ) : (
              <label className="field">
                <span>Account password</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Doctor account password"
                />
              </label>
            )}

            {method === "otp" ? (
              <label className="field field-check">
                <span>This PC</span>
                <span className="field-check-control">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />
                  <span className="field-check-caption">
                    Remember this PC — after OTP, allow password unlock for 30 days
                  </span>
                </span>
              </label>
            ) : null}

            {method === "otp" ? (
              <button
                className="btn btn-secondary btn-block"
                type="button"
                disabled={otpBusy}
                onClick={() => void onSendOtp()}
              >
                {otpBusy ? "Sending…" : "Send OTP"}
              </button>
            ) : null}

            <button className="btn btn-block" type="submit" disabled={busy}>
              {busy
                ? "Signing in…"
                : method === "otp"
                  ? "Continue with OTP"
                  : "Unlock with password"}
            </button>
          </div>

          <p className="muted small" style={{ margin: "16px 0 0" }}>
            Demo doctor: phone <kbd>{SEED_PHONE}</kbd> · BMDC <kbd>{SEED_BMDC}</kbd> · OTP{" "}
            <kbd>123456</kbd>
            {trusted ? " · this PC can use Password unlock" : ""}
          </p>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            Assistants: open the assistant panel and sign in with email + password (not this page).
          </p>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            API {api.apiBase()} · auth {modeLabel}
          </p>
          {error ? (
            <p className="error small" style={{ margin: "8px 0 0" }}>
              {error}
            </p>
          ) : null}
        </form>
        {/* orgReady forces re-render after /org/public loads sponsor config */}
        <div key={orgReady} className="login-sponsor">
          <PharmaSpotlight variant="login" />
        </div>
      </section>
    </div>
  );
}
