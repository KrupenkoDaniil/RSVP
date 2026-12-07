import { useState } from "react";
import type { FormEvent } from "react";
import { api } from "./api";
import type { Account } from "./api";
import { Dialog } from "./ui";

export function errorMessage(failure: unknown) {
  if (failure instanceof TypeError) return "Could not complete the request. Check your connection and try again.";
  return failure instanceof Error ? failure.message : "Something went wrong. Try again.";
}

export function SignIn({ onClose, signedIn }: { onClose: () => void; signedIn: (account: Account) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [signup, setSignup] = useState(false);
  const [sent, setSent] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setWorking(true);
    setError("");
    try {
      await api.session();
      if (!sent) {
        await api.startAuth(email, signup);
        setSent(true);
      } else {
        await api.verify(code.trim(), signup);
        const { account } = await api.session();
        if (!account) throw new Error("The code did not sign you in. Request another code.");
        signedIn(account);
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setWorking(false);
    }
  }

  return <Dialog title={sent ? "Enter your email code" : signup ? "Create account" : "Sign in"} onClose={onClose}>
    <form className="fields" onSubmit={submit}>
      {sent ? <>
        <p className="muted">Enter the code sent to {email}.</p>
        <label>Email code<input key="code" autoFocus autoComplete="one-time-code"
          value={code} onChange={event => setCode(event.target.value)} required /></label>
      </> : <label>Email address<input key="email" type="email" autoFocus autoComplete="email"
        value={email} onChange={event => setEmail(event.target.value)} required /></label>}
      {error && <div role="alert" className="inline-error">{error}</div>}
      <div className="library-actions">
        <button className="button" disabled={working}>{working ? "Please wait…" : sent ? "Verify code" : "Send code"}</button>
        <button type="button" className="button" disabled={working} onClick={() => {
          setError("");
          if (sent) { setSent(false); setCode(""); }
          else setSignup(!signup);
        }}>{sent ? "Back" : signup ? "Sign in instead" : "Create account"}</button>
      </div>
    </form>
  </Dialog>;
}
