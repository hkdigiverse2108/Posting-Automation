import { useState, type FormEvent } from "react";
import { User, Lock, ShieldCheck, Camera } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

export default function Profile() {
  const { user, refresh } = useAuth() as {
    user: {
      name?: string;
      title?: string;
      email?: string;
      role?: string;
      avatar?: string;
    } | null;
    refresh?: () => void;
  };
  const [profName, setProfName] = useState(user?.name || ""),
    [profTitle, setProfTitle] = useState(user?.title || ""),
    [avatar, setAvatar] = useState(user?.avatar || ""),
    [profBusy, setProfBusy] = useState(false),
    [profMsg, setProfMsg] = useState(""),
    [profErr, setProfErr] = useState("");
  const [oldPw, setOldPw] = useState(""),
    [newPw, setNewPw] = useState(""),
    [confPw, setConfPw] = useState(""),
    [pwBusy, setPwBusy] = useState(false),
    [pwMsg, setPwMsg] = useState(""),
    [pwErr, setPwErr] = useState("");

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfMsg("");
    setProfErr("");
    setProfBusy(true);
    try {
      await api("/me/profile", "PUT", {
        name: profName.trim(),
        title: profTitle.trim(),
        avatar,
      });
      setProfMsg("Profile updated");
      refresh?.();
    } catch (x) {
      setProfErr((x as Error).message);
    } finally {
      setProfBusy(false);
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg("");
    setPwErr("");
    if (newPw !== confPw) {
      setPwErr("New passwords do not match");
      return;
    }
    setPwBusy(true);
    try {
      await api("/me/password", "POST", {
        old_password: oldPw,
        new_password: newPw,
        confirm_password: confPw,
      });
      setPwMsg("Password updated");
      setOldPw("");
      setNewPw("");
      setConfPw("");
    } catch (x) {
      setPwErr((x as Error).message);
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: "18px" }}>
      <div className="bar heading" style={{ marginBottom: 0 }}>
        <div>
          <h1 style={{ margin: 0 }}>Account settings</h1>
          <small style={{ opacity: 0.7 }}>
            Manage your personal details, profile photo, and workspace password.
          </small>
        </div>
      </div>

      <div
        className="card"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          padding: "18px 20px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <label
            title="Upload profile photo"
            style={{
              position: "relative",
              width: "56px",
              height: "56px",
              borderRadius: "14px",
              background: "var(--yellow, #fcd06b)",
              color: "var(--ink, #1c1917)",
              fontWeight: 700,
              fontSize: "20px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              overflow: "hidden",
              flexShrink: 0,
            }}
          >
            {avatar ? (
              <img
                src={avatar}
                alt=""
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              (profName || user?.name || "A")[0].toUpperCase()
            )}
            <span
              style={{
                position: "absolute",
                bottom: "2px",
                right: "2px",
                width: "20px",
                height: "20px",
                borderRadius: "999px",
                background: "var(--ink, #1c1917)",
                color: "#fff",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Camera size={11} />
            </span>
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") {
                    setAvatar(reader.result);
                  }
                };
                reader.readAsDataURL(file);
              }}
            />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            <b style={{ fontSize: "16px", lineHeight: 1.2 }}>
              {profName || user?.name || "Admin"}
            </b>
            <small style={{ opacity: 0.75 }}>{user?.email}</small>
          </div>
        </div>
        <div className="row" style={{ gap: "10px", alignItems: "center" }}>
          <span
            className="inline"
            style={{
              padding: "5px 12px",
              borderRadius: "999px",
              background: "var(--soft, #f3efe6)",
              border: "1px solid var(--line, #e7e2d8)",
              fontSize: "12.5px",
              fontWeight: 600,
            }}
          >
            <ShieldCheck size={14} />
            {profTitle ||
              user?.title ||
              (user?.role === "admin" ? "Administrator" : "Member")}
          </span>
          <button
            type="button"
            className="dark"
            disabled={profBusy}
            onClick={(e) => saveProfile(e as unknown as FormEvent)}
          >
            {profBusy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "16px",
        }}
      >
        <form className="card stack" onSubmit={saveProfile} style={{ gap: "14px" }}>
          <div className="head" style={{ marginBottom: 0 }}>
            <h2 className="inline" style={{ gap: "8px", margin: 0 }}>
              <User size={18} />
              My Profile
            </h2>
          </div>
          <label>
            Full name
            <input
              value={profName}
              onChange={(e) => setProfName(e.target.value)}
              required
            />
          </label>
          <label>
            Role / designation
            <input
              value={profTitle}
              onChange={(e) => setProfTitle(e.target.value)}
            />
          </label>
          <label>
            Email
            <input value={user?.email || ""} disabled />
          </label>
          {profMsg && (
            <small style={{ color: "var(--green, #16a34a)", fontWeight: 600 }}>
              {profMsg}
            </small>
          )}
          {profErr && <p className="err">{profErr}</p>}
          <div style={{ marginTop: "auto", paddingTop: "4px" }}>
            <button className="dark" type="submit" disabled={profBusy}>
              {profBusy ? "Saving…" : "Update profile"}
            </button>
          </div>
        </form>

        <form className="card stack" onSubmit={savePassword} style={{ gap: "14px" }}>
          <div className="head" style={{ marginBottom: 0 }}>
            <h2 className="inline" style={{ gap: "8px", margin: 0 }}>
              <Lock size={18} />
              Change Password
            </h2>
          </div>
          <label>
            Old password
            <input
              type="password"
              placeholder="Enter current password"
              value={oldPw}
              onChange={(e) => setOldPw(e.target.value)}
              required
            />
          </label>
          <label>
            New password
            <input
              type="password"
              placeholder="Minimum 8 characters"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              minLength={8}
              required
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              placeholder="Re-enter new password"
              value={confPw}
              onChange={(e) => setConfPw(e.target.value)}
              minLength={8}
              required
            />
          </label>
          {pwMsg && (
            <small style={{ color: "var(--green, #16a34a)", fontWeight: 600 }}>
              {pwMsg}
            </small>
          )}
          {pwErr && <p className="err">{pwErr}</p>}
          <div style={{ marginTop: "auto", paddingTop: "4px" }}>
            <button className="dark" type="submit" disabled={pwBusy}>
              {pwBusy ? "Updating…" : "Change password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
