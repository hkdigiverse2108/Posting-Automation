import { useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import AuthLayout from "../components/layout/AuthLayout";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { form } from "../common/form";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const { needsSetup, clearSetup } = useAuth();
  const [err, setErr] = useState(""),
    [show, setShow] = useState(false),
    [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const endpoint = needsSetup ? "/setup" : "/login";
      const d = await api(endpoint, "POST", form(e));
      if (needsSetup) clearSetup();
      onLogin(d.user);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout>
      <form onSubmit={submit}>
        <div>
          <h2>{needsSetup ? "Create workspace owner" : "Welcome back"}</h2>
          <p>
            {needsSetup
              ? "Set up your first administrator account. You can add more admins later."
              : "Sign in to your Planner workspace."}
          </p>
        </div>
        {needsSetup && (
          <label>
            Full name
            <input name="name" type="text" required autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <input
              name="password"
              type={show ? "text" : "password"}
              required
              autoComplete={needsSetup ? "new-password" : "current-password"}
              style={{ width: "100%", paddingRight: "40px" }}
            />
            <button
              type="button"
              aria-label={show ? "Hide password" : "Show password"}
              title={show ? "Hide password" : "Show password"}
              onClick={() => setShow((v) => !v)}
              style={{
                position: "absolute",
                right: "8px",
                background: "transparent",
                border: "none",
                padding: "4px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                color: "inherit",
                opacity: 0.7,
              }}
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="dark" disabled={busy} aria-busy={busy}>
          {busy
            ? needsSetup
              ? "Creating…"
              : "Signing in…"
            : needsSetup
              ? "Create owner account"
              : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
