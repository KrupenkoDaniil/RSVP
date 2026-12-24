import { BookOpen, Eye, EyeOff } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent, InputHTMLAttributes } from "react";
import { api } from "./api";
import type { Account } from "./api";

export function errorMessage(failure: unknown) {
  if (failure instanceof TypeError) return "Could not complete the request. Check your connection and try again.";
  return failure instanceof Error ? failure.message : "Something went wrong. Try again.";
}

export function PasswordField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="password-control"><label htmlFor={id}>{label}</label><div className="password-field">
    <input {...props} id={id} type={visible ? "text" : "password"} required />
    <button type="button" className="password-toggle" aria-label={visible ? "Hide password" : "Show password"}
      onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
  </div></div>;
}

type Mode = "signin" | "register" | "code" | "reset";

export function SignIn({ signedIn, usernameSignup }: { usernameSignup: boolean; signedIn: (account: Account) => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [pending, setPending] = useState<Exclude<Mode, "signin">>();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const title = pending === "reset" ? "Set a new password" : pending ? "Check your email" :
    { signin: "Sign in", register: "Create an account", code: "Sign in with a code", reset: "Reset your password" }[mode];

  function choose(next: Mode) {
    setMode(next);
    setPending(undefined);
    setError("");
    setStatus("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const code = String(data.get("code") ?? "").trim();
    const address = email.trim();
    setWorking(true);
    setError("");
    setStatus("");
    try {
      if (pending === "reset") {
        await api.resetPassword(code, password);
        choose("signin");
        setStatus("Password updated. Sign in with your new password.");
        return;
      }
      if (pending) await api.verify(code, pending === "register");
      else {
        await api.session();
        if (usernameSignup && (mode === "register" || mode === "signin")) {
          await api.usernameAuth(address, password, mode === "register");
        } else switch (mode) {
          case "register":
          case "code":
            await api.startAuth(address, mode === "register", password, name.trim());
            setPending(mode);
            return;
          case "reset":
            await api.beginReset(address);
            setPending("reset");
            return;
          case "signin": {
            const login = await api.passwordSignIn(address, password);
            if (login.data?.flows?.some(flow => flow.id === "verify_email" && flow.is_pending)) {
              setPending("register");
              return;
            }
          }
        }
      }
      const { account } = await api.session();
      if (!account) throw new Error("We could not sign you in. Try again.");
      signedIn(account);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setWorking(false); }
  }

  async function resend() {
    if (!pending) return;
    setWorking(true);
    setError("");
    setStatus("");
    try {
      if (pending === "reset") await api.beginReset(email.trim());
      else await api.resendCode(pending === "register");
      setStatus("A new code was requested.");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setWorking(false); }
  }

  return <main className="site-page auth-page">
    <div className="auth-intro"><BookOpen size={29} aria-hidden="true" />
      <h1>{title}</h1>
      <p>{pending ? `Enter the verification code sent to ${email.trim()}.` :
        mode === "reset" ? "We’ll send you a code to choose a new password." :
        mode === "code" ? "We’ll send a one-time sign-in code to your email." :
        "Keep your library and reading position with you across devices."}</p>
    </div>
    <form className="fields auth-form" onSubmit={submit} key={pending ?? mode}>
      {pending ? <label>Email code<input name="code" autoFocus autoComplete="one-time-code" required /></label> :
        usernameSignup && (mode === "register" || mode === "signin") ?
          <label>Username<input name="username" value={email} autoComplete="username" autoCapitalize="none"
            onChange={event => setEmail(event.target.value)} maxLength={150} required /></label> :
        <>
          {mode === "register" && <label>Name<input autoComplete="name" value={name}
            onChange={event => setName(event.target.value)} maxLength={100} required /></label>}
          <label>Email address<input type="email" value={email} autoComplete="username"
            onChange={event => setEmail(event.target.value)} required /></label>
        </>}
      {((!pending && (mode === "signin" || mode === "register")) || pending === "reset") &&
        <PasswordField name="password" label={pending === "reset" ? "New password" : "Password"}
          autoComplete={mode === "signin" && !pending ? "current-password" : "new-password"}
          minLength={mode === "signin" && !pending ? undefined : 8} />}
      {error && <div role="alert" className="inline-error">{error}</div>}
      {status && <p role="status" className="form-status">{status}</p>}
      <button className="button primary-button" disabled={working}>
        {working ? "Please wait…" : pending === "reset" ? "Reset password" : pending ? "Verify code" :
          mode === "signin" ? "Sign in" : mode === "register" ? "Create account" : "Send code"}
      </button>
      <div className="auth-links">
        {pending ? <>
          <button type="button" disabled={working} onClick={resend}>Resend code</button>
          <button type="button" disabled={working} onClick={() => choose(mode)}>Back</button>
        </> : mode === "signin" ? <>
          <button type="button" disabled={working} onClick={() => choose("register")}>Create an account</button>
          <button type="button" disabled={working} onClick={() => choose("code")}>
            {usernameSignup ? "Existing email account" : "Use an email code"}
          </button>
          {!usernameSignup && <button type="button" disabled={working} onClick={() => choose("reset")}>Forgot password?</button>}
        </> : <button type="button" disabled={working} onClick={() => choose("signin")}>Back to sign in</button>}
      </div>
    </form>
  </main>;
}
