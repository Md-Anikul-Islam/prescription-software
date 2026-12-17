import { useEffect, useRef, useState, type FormEvent } from "react";
import { updateMyProfile } from "../api/client";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";
import { imageFileToDataUrl } from "../print-profiles/image";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Doctor self-service profile: edit name / email / specialty / photo.
 * Phone and BMDC stay read-only (identity-locked).
 */
export function ProfilePage() {
  const { session, setSession, refresh } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const fileRef = useRef<HTMLInputElement>(null);

  const doctor = session?.doctor;
  const user = session?.user as
    | { clinic?: { name?: string }; clinicId?: string; bmdcVerifiedAt?: string | null }
    | undefined;

  const [name, setName] = useState(doctor?.name || "");
  const [email, setEmail] = useState(doctor?.email || "");
  const [specialty, setSpecialty] = useState(doctor?.specialty || "general");
  const [avatarUrl, setAvatarUrl] = useState(doctor?.avatarUrl || "");
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!doctor) return;
    setName(doctor.name || "");
    setEmail(doctor.email || "");
    setSpecialty(doctor.specialty || "general");
    setAvatarUrl(doctor.avatarUrl || "");
  }, [doctor?.id, doctor?.name, doctor?.email, doctor?.specialty, doctor?.avatarUrl]);

  const onPickPhoto = async (file: File | null) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      // Keep header avatar light — square-ish crop via max edge 320.
      const dataUrl = await imageFileToDataUrl(file, 320);
      setAvatarUrl(dataUrl);
      toast("Photo ready — save profile to keep it", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not read photo", "err");
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast("Name is required", "err");
      return;
    }
    setBusy(true);
    try {
      const next = await updateMyProfile({
        fullName: name.trim(),
        email: email.trim(),
        specialty: specialty.trim() || "general",
        avatarUrl: avatarUrl || null,
      });
      setSession(next);
      toast("Profile saved", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save profile", "err");
    } finally {
      setBusy(false);
    }
  };

  if (!doctor) return null;

  const clinicName = user?.clinic?.name || (user?.clinicId ? "Linked clinic" : "—");

  return (
    <div className="page profile-page">
      <header className="page-head">
        <div>
          <h1>{tr("navProfile")}</h1>
          <p className="muted">
            Update how you appear in the panel. Phone and BMDC stay locked — ask admin if those need changing.
          </p>
        </div>
      </header>

      <form className="card profile-card" onSubmit={(e) => void onSubmit(e)}>
        <div className="profile-photo-block">
          <div className="profile-avatar-lg" aria-hidden="true">
            {avatarUrl ? (
              <img src={avatarUrl} alt="" />
            ) : (
              <span>{initials(name || doctor.name)}</span>
            )}
          </div>
          <div className="profile-photo-actions">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => void onPickPhoto(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              className="btn btn-secondary"
              disabled={photoBusy || busy}
              onClick={() => fileRef.current?.click()}
            >
              {photoBusy ? "Reading…" : avatarUrl ? "Change photo" : "Upload photo"}
            </button>
            {avatarUrl ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => setAvatarUrl("")}
              >
                Remove photo
              </button>
            ) : null}
            <p className="muted small">JPEG / PNG / WebP · resized automatically</p>
          </div>
        </div>

        <div className="profile-grid">
          <label className="field">
            <span>Full name *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
          </label>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="optional"
            />
          </label>
          <label className="field">
            <span>Specialty</span>
            <input
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              autoComplete="off"
              placeholder="e.g. general, cardiology"
            />
          </label>
        </div>

        <h2 className="profile-locked-title">Locked identity</h2>
        <div className="profile-grid profile-locked">
          <label className="field">
            <span>Phone</span>
            <input value={doctor.phone || "—"} readOnly disabled />
          </label>
          <label className="field">
            <span>BMDC registration</span>
            <input value={doctor.bmdc || "—"} readOnly disabled />
          </label>
          <label className="field">
            <span>Role</span>
            <input value={doctor.role || "DOCTOR"} readOnly disabled />
          </label>
          <label className="field">
            <span>Clinic</span>
            <input value={clinicName} readOnly disabled />
          </label>
        </div>

        <div className="actions-row">
          <button type="submit" className="btn btn-primary" disabled={busy || photoBusy}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
    </div>
  );
}
