import { useState, useEffect, type FormEvent } from "react";
import Chips from "../common/Chips";
import { ConfirmModal } from "../components/ui/ConfirmModal";
import { Select } from "../modules/social/DateTimePicker";
import { api } from "../services/api";
import { form } from "../common/form";
import type { User } from "../types";

export default function SubAdmins() {
  const [role, setRole] = useState("sub");
  const [list, setList] = useState<User[]>([]),
    [open, setOpen] = useState(false),
    [mods, setMods] = useState<string[]>(["calendar"]),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [removeTarget, setRemoveTarget] = useState<User | null>(null);
  const load = () =>
    api<User[]>("/subadmins")
      .then(setList)
      .catch((x) => setErr((x as Error).message));
  useEffect(() => {
    load();
  }, []);
  const add = async (e: FormEvent<HTMLFormElement>) => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await api("/subadmins", "POST", { ...form(e), role, modules: mods });
      setOpen(false);
      setRole("sub");
      setMods(["calendar"]);
      load();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <div className="head">
        <h2>Team access</h2>
        <button className="dark" onClick={() => setOpen(true)}>
          Add member
        </button>
      </div>
      {err && !open && <p className="err">{err}</p>}
      {!list.length && (
        <p>
          You are the only administrator. Add a team member to share access.
        </p>
      )}
      {list.map((s) => {
        const isActive = (s as User & { active?: boolean }).active !== false;
        return (
          <div
            className="item"
            key={s.id}
            style={{ opacity: isActive ? 1 : 0.65 }}
          >
            <div>
              <b>{s.name}</b>
              <small>
                {s.email} {s.title}
              </small>
            </div>
            {s.role === "admin" ? (
              <b>Administrator</b>
            ) : (
              <Chips
                value={s.modules}
                onChange={(m) =>
                  api("/subadmins/" + s.id, "PUT", { modules: m })
                    .then(load)
                    .catch((x) => setErr(x.message))
                }
              />
            )}
            <div className="row" style={{ gap: "8px", alignItems: "center" }}>
              <button
                type="button"
                className="chip"
                style={{
                  background: isActive ? "#dcfce7" : "#f5f5f4",
                  color: isActive ? "#15803d" : "#57534e",
                  border: `1px solid ${isActive ? "#86efac" : "#d6d3d1"}`,
                  fontWeight: 600,
                }}
                onClick={() =>
                  api("/subadmins/" + s.id + "/status", "PUT", {
                    active: !isActive,
                  })
                    .then(load)
                    .catch((x) => setErr(x.message))
                }
              >
                {isActive ? "● Active" : "○ Inactive"}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setRemoveTarget(s)}
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
      {open && (
        <div className="overlay">
          <form className="modal" onSubmit={add}>
            <h2>Add team member</h2>
            <label>
              Full name
              <input name="name" required />
            </label>
            <label>
              Role / designation
              <input name="title" />
            </label>
            <label>
              Login email
              <input name="email" type="email" required />
            </label>
            <label>
              Login password
              <input
                name="password"
                type="password"
                minLength={12}
                required
                placeholder="At least 12 characters"
              />
            </label>
            <label>
              Access level
              <Select
                value={role}
                onChange={setRole}
                searchPlaceholder="Search role…"
                options={[
                  { value: "sub", label: "Sub-admin" },
                  { value: "admin", label: "Administrator" },
                ]}
              />
            </label>
            {role === "admin" ? (
              <p className="notice">
                Full control of accounts, team members and publishing for every
                company.
              </p>
            ) : (
              <>
                <span>Allowed modules</span>
                <Chips value={mods} onChange={setMods} />
                <small>
                  Schedule & upload includes calendar access to all companies.
                </small>
              </>
            )}
            {err && <p className="err">{err}</p>}
            <div className="head">
              <button
                type="button"
                className="chip"
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button className="dark" disabled={busy} aria-busy={busy}>
                {busy ? "Creating…" : "Create member"}
              </button>
            </div>
          </form>
        </div>
      )}
      <ConfirmModal
        open={Boolean(removeTarget)}
        title="Remove team member"
        message={`Remove ${removeTarget?.name || "this member"} from the workspace?`}
        confirmLabel="Remove"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget;
          setRemoveTarget(null);
          if (!target) return;
          api("/subadmins/" + target.id, "DELETE")
            .then(load)
            .catch((x) => setErr((x as Error).message));
        }}
      />
    </div>
  );
}
