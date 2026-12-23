import { useState, type FormEvent } from "react";
import AuthLayout from "../components/layout/AuthLayout";
import { api } from "../services/api";
import { form } from "../common/form";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [err, setErr] = useState(""),
    [show, setShow] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    try {
      const d = await api("/login", "POST", form(e));
      onLogin(d.user);
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <AuthLayout>
      <form onSubmit={submit}>
        <div>
          <h2>Welcome back</h2>
          <p>Sign in to your Planner workspace.</p>
        </div>
        <label>
          Email
          <input name="email" type="email" required autoComplete="username" />
        </label>
        <label>
          Password
          <input
            name="password"
            type={show ? "text" : "password"}
            required
            autoComplete="current-password"
          />
        </label>
        <label className="row">
          <input type="checkbox" onChange={() => setShow(!show)} />
          Show password
        </label>
        {err && <p className="err">{err}</p>}
        <button className="dark">Sign in</button>
      </form>
    </AuthLayout>
  );
}
