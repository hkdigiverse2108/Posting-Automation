import { useState, useEffect, useMemo, type FormEvent } from "react";
import { Eye, EyeOff, Search } from "lucide-react";
import Chips from "../common/Chips";
import { ConfirmModal } from "../components/ui/ConfirmModal";
import { Select } from "../modules/social/DateTimePicker";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { form } from "../common/form";
import type { User } from "../types";

function PasswordInput({
  name,
  value,
  onChange,
  placeholder,
  required,
  autoComplete,
}: {
  name?: string;
  value?: string;
  onChange?: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
      <input
        name={name}
        type={show ? "text" : "password"}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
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
  );
}

export default function SubAdmins() {
  const { user, setUser } = useAuth();
  const [role, setRole] = useState("sub");
  const [list, setList] = useState<User[]>([]),
    [query, setQuery] = useState(""),
    [open, setOpen] = useState(false),
    [mods, setMods] = useState<string[]>(["calendar"]),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [removeTarget, setRemoveTarget] = useState<User | null>(null),
    [editTarget, setEditTarget] = useState<User | null>(null),
    [editName, setEditName] = useState(""),
    [editTitle, setEditTitle] = useState(""),
    [editEmail, setEditEmail] = useState(""),
    [editPassword, setEditPassword] = useState(""),
    [editRole, setEditRole] = useState("sub"),
    [editMods, setEditMods] = useState<string[]>([]);

  // My Profile state
  const [profileName, setProfileName] = useState(user?.name || "");
  const [profileTitle, setProfileTitle] = useState(user?.title || "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok?: string; err?: string }>({});

  // Change Password state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok?: string; err?: string }>({});

  useEffect(() => {
    setProfileName(user?.name || "");
    setProfileTitle(user?.title || "");
  }, [user?.name, user?.title]);

  const load = () =>
    api<User[]>("/subadmins")
      .then(setList)
      .catch((x) => setErr((x as Error).message));
  useEffect(() => {
    load();
  }, []);

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      [s.name, s.email, s.title, s.role].some((v) =>
        (v || "").toLowerCase().includes(q),
      ),
    );
  }, [list, query]);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileMsg({});
    try {
      const res = await api<{ user: User }>("/me/profile", "PUT", {
        name: profileName,
        title: profileTitle,
      });
      setUser(res.user);
      setProfileMsg({ ok: "Profile updated successfully." });
    } catch (x) {
      setProfileMsg({ err: (x as Error).message });
    } finally {
      setProfileBusy(false);
    }
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (pwBusy) return;
    setPwMsg({});
    if (newPassword !== confirmPassword) {
      setPwMsg({ err: "New password and confirm password do not match." });
      return;
    }
    setPwBusy(true);
    try {
      await api("/me/password", "POST", {
        old_password: oldPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg({ ok: "Password changed successfully." });
    } catch (x) {
      setPwMsg({ err: (x as Error).message });
    } finally {
      setPwBusy(false);
    }
  };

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
    <div className="stack" style={{ gap: "18px" }}>

      <div className="card">
        <div className="head" style={{ gap: "12px", flexWrap: "wrap" }}>
          <h2>Team access</h2>
          <div className="row" style={{ gap: "10px", alignItems: "center", flex: "1 1 280px", justifyContent: "flex-end" }}>
            <div className="search" style={{ minWidth: "220px", maxWidth: "320px", flex: "1 1 220px" }}>
              <Search size={15} />
              <input
                aria-label="Search team members"
                placeholder="Search name, email, role..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <button className="dark" onClick={() => setOpen(true)}>
              Add member
            </button>
          </div>
        </div>
        {err && !open && <p className="err">{err}</p>}
        {!list.length ? (
          <p>
            You are the only administrator. Add a team member to share access.
          </p>
        ) : !filteredList.length ? (
          <p>No team members match "{query}".</p>
        ) : null}
        {filteredList.map((s) => {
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
                  onClick={() => {
                    setErr("");
                    setEditTarget(s);
                    setEditName(s.name || "");
                    setEditTitle(s.title || "");
                    setEditEmail(s.email || "");
                    setEditPassword("");
                    setEditRole(s.role || "sub");
                    setEditMods(s.modules || []);
                  }}
                >
                  Edit
                </button>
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
                <PasswordInput
                  name="password"
                  required
                  autoComplete="new-password"
                />
              </label>
              <label>
                Access level
                <Select
                  value={role}
                  onChange={setRole}
                  searchPlaceholder="Search roleâ€¦"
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
                    Select any sidebar sections and publishing permissions for this member.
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
                  {busy ? "Creating..." : "Create member"}
                </button>
              </div>
            </form>
          </div>
        )}
        {editTarget && (
          <div className="overlay">
            <form
              className="modal"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr("");
                try {
                  await api(`/subadmins/${editTarget.id}/edit`, "PUT", {
                    name: editName,
                    title: editTitle,
                    email: editEmail,
                    password: editPassword,
                    role: editRole,
                    modules: editMods,
                  });
                  setEditTarget(null);
                  load();
                } catch (x) {
                  setErr((x as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <h2>Edit team member</h2>
              <label>
                Full name
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </label>
              <label>
                Role / designation
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </label>
              <label>
                Login email
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  required
                />
              </label>
              <label>
                New password (optional)
                <PasswordInput
                  value={editPassword}
                  onChange={setEditPassword}
                  placeholder="Leave blank to keep existing password"
                  autoComplete="new-password"
                />
              </label>
              <label>
                Access level
                <Select
                  value={editRole}
                  onChange={setEditRole}
                  searchPlaceholder="Search role..."
                  options={[
                    { value: "sub", label: "Sub-admin" },
                    { value: "admin", label: "Administrator" },
                  ]}
                />
              </label>
              {editRole === "admin" ? (
                <p className="notice">
                  Full control of accounts, team members and publishing for every
                  company.
                </p>
              ) : (
                <>
                  <span>Allowed modules</span>
                  <Chips value={editMods} onChange={setEditMods} />
                </>
              )}
              {err && <p className="err">{err}</p>}
              <div className="head">
                <button
                  type="button"
                  className="chip"
                  onClick={() => setEditTarget(null)}
                >
                  Cancel
                </button>
                <button className="dark" disabled={busy} aria-busy={busy}>
                  {busy ? "Saving..." : "Save changes"}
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
    </div>
  );
}
