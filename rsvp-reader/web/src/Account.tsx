import { Camera, LogOut, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { packaged } from "./native";
import { ApiError, api, fetchPhoto } from "./api";
import type { Account as Identity } from "./api";
import { errorMessage, PasswordField } from "./Auth";

export function ProfilePhoto({ path, alt }: { path: string; alt: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    void fetchPhoto(path).then(blob => {
      if (active) setSrc(url = URL.createObjectURL(blob));
    }).catch(() => undefined);
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return src ? <img src={src} alt={alt} /> : <UserRound aria-hidden="true" />;
}

export function Account({ account, change, signOut }: {
  account: Identity; change: (account: Identity) => void; signOut: () => Promise<void>;
}) {
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState<string>();
  const [name, setName] = useState(account.name);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ message: string; error?: boolean }>();
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{ message: string; error?: boolean }>();
  const [codeSent, setCodeSent] = useState(false);
  const [verificationNeeded, setVerificationNeeded] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  useEffect(() => {
    if (!photo) { setPreview(undefined); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileBusy(true);
    setProfileFeedback(undefined);
    const data = new FormData();
    data.set("name", name.trim());
    if (photo) data.set("photo", photo);
    try {
      const result = await api.profile(data);
      change(result.account);
      setName(result.account.name);
      setPhoto(undefined);
      setProfileFeedback({ message: "Profile saved." });
    } catch (failure) { setProfileFeedback({ message: errorMessage(failure), error: true }); }
    finally { setProfileBusy(false); }
  }

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setPasswordBusy(true);
    setPasswordFeedback(undefined);
    try {
      if (codeSent) {
        await api.confirmReauthentication(String(values.get("code") ?? "").trim());
        setCodeSent(false);
        setVerificationNeeded(false);
      }
      await api.changePassword(String(values.get("current") ?? ""), String(values.get("next") ?? ""));
      change({ ...account, hasPassword: true });
      form.reset();
      setPasswordFeedback({ message: "Password saved." });
    } catch (failure) {
      if (!account.hasPassword && failure instanceof ApiError && failure.status === 401) {
        setVerificationNeeded(true);
        setPasswordFeedback({ message: "Verify your email before setting a password." });
      } else setPasswordFeedback({ message: errorMessage(failure), error: true });
    } finally { setPasswordBusy(false); }
  }

  async function sendCode() {
    setPasswordBusy(true);
    setPasswordFeedback(undefined);
    try {
      await api.reauthenticateCode();
      setCodeSent(true);
      setPasswordFeedback({ message: `A verification code was sent to ${account.email}.` });
    } catch (failure) { setPasswordFeedback({ message: errorMessage(failure), error: true }); }
    finally { setPasswordBusy(false); }
  }

  return <main className="site-page account-page">
    <div className="account-heading"><h1>Account settings</h1><span>{account.email || account.username}</span></div>
    <div className="account-sections">
      <section className="settings-section">
        <h2>Profile</h2>
        <form className="fields" onSubmit={updateProfile}>
          <div className="profile-photo-row">
            <div className="profile-photo">{preview ? <img src={preview} alt="Profile photo" /> :
              account.photo ? <ProfilePhoto path={account.photo} alt="Profile photo" /> :
              <UserRound size={31} aria-hidden="true" />}</div>
            <label className="button photo-picker"><Camera size={17} aria-hidden="true" />Change photo
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                setPhoto(event.target.files?.[0]); event.target.value = "";
              }} /></label>
          </div>
          <label>Name<input value={name} onChange={event => setName(event.target.value)} maxLength={100} autoComplete="name" /></label>
          {profileFeedback && <p role={profileFeedback.error ? "alert" : "status"}
            className={profileFeedback.error ? "inline-error" : "form-status"}>{profileFeedback.message}</p>}
          <div className="page-actions"><button className="button primary-button"
            disabled={profileBusy || passwordBusy || signingOut || (!photo && name.trim() === account.name)}>{profileBusy ? "Saving…" : "Save profile"}</button></div>
        </form>
      </section>
      <section className="settings-section">
        <h2>Password</h2>
        <form className="fields" onSubmit={updatePassword}>
          {account.hasPassword && <PasswordField label="Current password" name="current" autoComplete="current-password" />}
          <PasswordField label="New password" name="next" autoComplete="new-password" minLength={8} />
          {codeSent && <label>Email code<input name="code" autoComplete="one-time-code" required /></label>}
          {passwordFeedback && <p role={passwordFeedback.error ? "alert" : "status"}
            className={passwordFeedback.error ? "inline-error" : "form-status"}>{passwordFeedback.message}</p>}
          <div className="page-actions">
            {verificationNeeded && !codeSent ?
              <button type="button" className="button" onClick={() => void sendCode()}
                disabled={passwordBusy || profileBusy || signingOut}>Send verification code</button> :
              <button className="button primary-button" disabled={passwordBusy || profileBusy || signingOut}>
                {passwordBusy ? "Saving…" : account.hasPassword ? "Change password" : "Set password"}
              </button>}
          </div>
        </form>
      </section>
    </div>
    {packaged && <p>After sign-out, download synced books again. Pending imports and edits stay on this device for your account.</p>}
    <div className="account-session">
      <button className="button" disabled={signingOut || profileBusy || passwordBusy} onClick={() => {
        setSigningOut(true);
        setSignOutError("");
        void signOut().catch(error => { setSignOutError(errorMessage(error)); setSigningOut(false); });
      }}><LogOut size={17} aria-hidden="true" />{signingOut ? "Signing out…" : "Sign out"}</button>
      {signOutError && <p role="alert" className="inline-error">{signOutError}</p>}
    </div>
  </main>;
}
