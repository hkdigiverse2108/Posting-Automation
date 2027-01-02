import { api } from "../../services/api";
import { useRef, useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { ConfirmModal } from "../ui/ConfirmModal";
import {
  CalendarDays,
  GalleryHorizontalEnd,
  ListChecks,
  ChartColumn,
  UsersRound,
  LogOut,
  Layers3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  X,
  Settings2,
  FolderPlus,
  Link2,
  MoreVertical,
  Copy,
  Pencil,
  Ban,
  CheckCircle2,
  PlusCircle,
  FolderInput,
  Trash2,
  SlidersHorizontal,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { Brand, Net, useHub } from "../../modules/social/ui";
import { Select } from "../../modules/social/DateTimePicker";
import type { Scope, Account, BrandSettings } from "../../types";
export const pages = {
  calendar: "Calendar",
  media: "Media library",
  hrms: "HRMS CC",
  dashboard: "Analytics",
  team: "Team access",
  logs: "Logs",
};
const icons = {
  calendar: CalendarDays,
  media: GalleryHorizontalEnd,
  hrms: ListChecks,
  tasks: ListChecks,
  dashboard: ChartColumn,
  team: UsersRound,
  logs: ListChecks,
};
export type Page = keyof typeof pages | "profile";
export default function Sidebar({
  page,
  change,
  scope,
  setScope,
  close,
  allowed,
}: {
  page?: Page;
  change: (p: Page) => void;
  scope: Scope;
  setScope: (s: Scope) => void;
  close: () => void;
  allowed: Page[];
}) {
  const { w, manage, owner, reload, notify } = useHub();
  const dragging = useRef<Account>();
  const [over, hover] = useState(0);
  const [channelsOpen, setChannelsOpen] = useState(() => {
    try {
      return localStorage.getItem("planner.channelsOpen") !== "false";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("planner.channelsOpen", String(channelsOpen));
    } catch {}
  }, [channelsOpen]);
  const [menuId, setMenuId] = useState<number | null>(null);
  useEffect(() => {
    if (menuId === null) return;
    const close = () => setMenuId(null);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuId]);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number }>({
    top: 0,
    left: 0,
  });
  const [folderModal, setFolderModal] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [renameFolderModal, setRenameFolderModal] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [brandSettingsModal, setBrandSettingsModal] = useState<{
    id: number;
    name: string;
    settings: BrandSettings;
  } | null>(null);
  const [sidebarConfirm, setSidebarConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [renameModal, setRenameModal] = useState<{
    account: NonNullable<typeof dragging.current>;
    name: string;
    company: string;
  } | null>(null);
  const [groupModal, setGroupModal] = useState<{
    account: NonNullable<typeof dragging.current>;
    company: number;
  } | null>(null);
  const [deleteModal, setDeleteModal] = useState<NonNullable<
    typeof dragging.current
  > | null>(null);
  const [moveModal, setMoveModal] = useState<{
    account: NonNullable<typeof dragging.current>;
    company: number;
    name: string;
  } | null>(null);

  function moveAccount(company: number, name: string) {
    const a = dragging.current;
    dragging.current = undefined;
    hover(0);
    if (!a || a.company === company) return;
    setMoveModal({ account: a, company, name });
  }

  async function confirmMove() {
    if (!moveModal) return;
    const { account: a, company, name } = moveModal;
    setMoveModal(null);
    try {
      await api("/accounts/" + a.id + "/company", "PUT", {
        previous: a.company,
        company,
      });
      toggle((v) => v.filter((id) => id !== company));
      reload();
      notify("Account moved to " + name);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  const { user, logout } = useAuth();
  const [profileModal, setProfileModal] = useState(false),
    [profileTab, setProfileTab] = useState<"profile" | "password">("profile"),
    [profName, setProfName] = useState(user?.name || ""),
    [profTitle, setProfTitle] = useState(user?.title || ""),
    [profBusy, setProfBusy] = useState(false),
    [oldPw, setOldPw] = useState(""),
    [newPw, setNewPw] = useState(""),
    [confPw, setConfPw] = useState(""),
    [pwBusy, setPwBusy] = useState(false);
  const [collapsed, toggle] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem("planner.collapsedFolders");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }),
    [search, set] = useState("");
  useEffect(() => {
    try {
      localStorage.setItem("planner.collapsedFolders", JSON.stringify(collapsed));
    } catch {}
  }, [collapsed]);
  const filter = (company = 0, account = 0) => {
    setScope({ company, account });
    change(
      page === "media"
        ? "media"
        : page === "dashboard"
        ? "dashboard"
        : "calendar",
    );
  };
  const query = search.trim().toLowerCase();
  const isAnalytics = page === "dashboard";
  const canEditChannels = owner && !isAnalytics;
  const showChannelsPane =
    (allowed.includes("calendar") && page === "calendar") ||
    (allowed.includes("dashboard") && isAnalytics);
  return (
    <aside className={showChannelsPane ? "cal-aside" : "classic-aside"}>
      <div className="nav-rail">
        <div
          className="bar"
          style={{
            justifyContent: showChannelsPane ? "center" : "space-between",
            width: "100%",
          }}
        >
          <Brand />
          <button className="icon mobile" aria-label="Close menu" onClick={close}>
            <X />
          </button>
        </div>
        <nav>
          {allowed.map((k) => {
            const Icon = icons[k as keyof typeof icons];
            return (
              <button
                className={"nav " + (k === page ? "on" : "")}
                key={k}
                onClick={() => change(k)}
              >
                <Icon />
                <span>{pages[k as keyof typeof pages]}</span>
              </button>
            );
          })}
        </nav>
        <div className="identity">
          <div
            role={owner || user?.modules.includes("profile") ? "button" : undefined}
            tabIndex={owner || user?.modules.includes("profile") ? 0 : undefined}
            title={
              (user?.name || "") +
              (owner || user?.modules.includes("profile")
                ? " · My Profile & Password"
                : "")
            }
            style={{
              cursor:
                owner || user?.modules.includes("profile") ? "pointer" : "default",
              display: "flex",
              flexDirection: showChannelsPane ? "column" : "row",
              alignItems: "center",
              gap: showChannelsPane ? "4px" : "10px",
              minWidth: 0,
              flex: showChannelsPane ? undefined : 1,
            }}
            onClick={() => {
              if (!owner && !user?.modules.includes("profile")) return;
              change("profile");
              close();
            }}
            onKeyDown={(e) => {
              if (!owner && !user?.modules.includes("profile")) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                change("profile");
                close();
              }
            }}
          >
            <span className="avatar" style={{ overflow: "hidden" }}>
              {(user as { avatar?: string } | null)?.avatar ? (
                <img
                  src={(user as { avatar?: string }).avatar}
                  alt=""
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                user?.name[0]
              )}
            </span>
            {!showChannelsPane && (
              <div className="grow truncate">
                <b>{user?.name}</b>
                <small>{owner ? "Administrator" : "Sub-admin"}</small>
              </div>
            )}
          </div>
          <button
            className="icon"
            title="Sign out"
            aria-label="Sign out"
            onClick={() =>
              setSidebarConfirm({
                title: "Sign out",
                message: "Are you sure you want to log out?",
                confirmLabel: "Log out",
                danger: true,
                onConfirm: () => {
                  setSidebarConfirm(null);
                  logout();
                },
              })
            }
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
      {showChannelsPane && (
        <div className={"channels-pane " + (channelsOpen ? "" : "collapsed")}>
          {!channelsOpen ? (
            <button
              type="button"
              className="icon"
              title="Expand Channels"
              aria-label="Expand Channels"
              onClick={() => setChannelsOpen(true)}
            >
              <ChevronRight size={18} />
            </button>
          ) : (
            <>
              <div className="bar" style={{ marginBottom: "10px", padding: "0 2px" }}>
                <b style={{ fontSize: "16px", letterSpacing: "-0.02em" }}>Channels</b>
                <span style={{ display: "inline-flex", gap: "4px", alignItems: "center" }}>
                  {canEditChannels && (
                    <>
                      <button
                        className="icon"
                        title="New folder"
                        aria-label="New folder"
                        onClick={() => {
                          setFolderName("");
                          setFolderModal(true);
                        }}
                      >
                        <FolderPlus size={16} />
                      </button>
                      <button
                        className="icon"
                        title="Manage accounts"
                        aria-label="Manage accounts"
                        onClick={() =>
                          manage(
                            w.accounts.find((a) => a.id === scope.account)?.company ||
                              scope.company,
                          )
                        }
                      >
                        <Settings2 size={16} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon"
                    title="Collapse Channels"
                    aria-label="Collapse Channels"
                    onClick={() => setChannelsOpen(false)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                </span>
              </div>
              {canEditChannels && (
                <div className="row" style={{ gap: "8px", marginBottom: "10px" }}>
                  <button
                    className="outline grow"
                    style={{ padding: "8px 10px", fontSize: "13px" }}
                    onClick={() => manage(0)}
                  >
                    <Plus size={15} />
                    Add Channel
                  </button>
                  <button
                    className="outline"
                    style={{ padding: "8px 10px" }}
                    title="Generate connection URI for another browser"
                    aria-label="Generate connection URI for another browser"
                    onClick={() => manage(0, true)}
                  >
                    <Link2 size={15} />
                  </button>
                </div>
              )}
              {(isAnalytics || w.accounts.length > 3) && (
                <div className="search compact" style={{ marginBottom: "8px" }}>
                  <Search />
                  <input
                    aria-label="Find accounts"
                    placeholder="Find accounts"
                    value={search}
                    onChange={(e) => set(e.target.value)}
                  />
                </div>
              )}
              <div className="companies">
            <button
              className={
                "all " + (!scope.company && !scope.account ? "picked" : "")
              }
              onClick={() => filter()}
            >
              <Layers3 /> All accounts <small>{w.accounts.length}</small>
            </button>
            {(() => {
              const folderIds = new Set(w.companies.map((c) => c.id));
              const standalone = w.accounts.filter(
                (a) =>
                  !folderIds.has(a.company) &&
                  (a.name + a.network).toLowerCase().includes(query),
              );
              if (!standalone.length) return null;
              return (
                <section>
                  {standalone.map((a) => (
                    <div
                      key={a.id}
                      style={{ position: "relative", display: "flex", alignItems: "center" }}
                    >
                      <button
                        draggable={owner}
                        title={
                          a.name + (owner ? " · Drag to a folder to move" : "")
                        }
                        onDragStart={(e) => {
                          if (!owner) return;
                          dragging.current = a;
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData(
                            "application/x-planner-account",
                            String(a.id),
                          );
                        }}
                        onDragEnd={() => {
                          dragging.current = undefined;
                          hover(0);
                        }}
                        className={
                          "acc grow " + (scope.account === a.id ? "picked" : "")
                        }
                        onClick={() => filter(0, a.id)}
                      >
                        <span
                          style={{
                            position: "relative",
                            width: "26px",
                            height: "26px",
                            borderRadius: "7px",
                            background: "var(--sand, #e7e2d8)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontWeight: 700,
                            fontSize: "12px",
                            color: "var(--ink, #1c1917)",
                            flexShrink: 0,
                          }}
                        >
                          {(a as { avatar?: string }).avatar ? (
                            <img
                              src={`/api/accounts/${a.id}/avatar`}
                              alt=""
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                borderRadius: "7px",
                              }}
                            />
                          ) : (
                            a.name[0]?.toUpperCase()
                          )}
                          <span
                            style={{
                              position: "absolute",
                              bottom: "-3px",
                              right: "-3px",
                              width: "14px",
                              height: "14px",
                              borderRadius: "999px",
                              background: "#fff",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
                              transform: "scale(0.82)",
                            }}
                          >
                            <Net n={a.network} />
                          </span>
                        </span>
                        <span className="truncate">{a.name}</span>
                        {!a.enabled && <small>Off</small>}
                      </button>
                      {canEditChannels && (
                        <button
                          type="button"
                          className="icon"
                          aria-label={"Channel options for " + a.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuId(menuId === a.id ? null : a.id);
                          }}
                          style={{ padding: "4px", marginLeft: "2px", opacity: 0.7 }}
                        >
                          <MoreVertical size={14} />
                        </button>
                      )}
                      {canEditChannels && menuId === a.id && (
                        <div
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            position: "absolute",
                            right: "4px",
                            top: "36px",
                            zIndex: 50,
                            background: "var(--card, #fff)",
                            border: "1px solid var(--line, #e7e2d8)",
                            borderRadius: "10px",
                            boxShadow: "0 10px 24px rgba(0,0,0,0.12)",
                            padding: "4px",
                            minWidth: "165px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuId(null);
                              const matched = w.companies.find(
                                (c) =>
                                  c.name.trim().toLowerCase() ===
                                  a.name.trim().toLowerCase(),
                              );
                              setRenameModal({
                                account: a,
                                name: a.name,
                                company: matched ? String(matched.id) : "__auto__",
                              });
                            }}
                            style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                          >
                            <Pencil size={14} /> Rename channel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuId(null);
                              setGroupModal({ account: a, company: a.company });
                            }}
                            style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                          >
                            <FolderInput size={14} /> Move / add to group
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuId(null);
                              setSidebarConfirm({
                                title: a.enabled ? "Disable Channel" : "Enable Channel",
                                message: a.enabled
                                  ? `Disable "${a.name}"? Scheduled posts won't publish until re-enabled.`
                                  : `Enable "${a.name}" for publishing?`,
                                confirmLabel: a.enabled ? "Disable" : "Enable",
                                danger: !!a.enabled,
                                onConfirm: async () => {
                                  setSidebarConfirm(null);
                                  await api("/accounts/" + a.id, "PUT", {
                                    name: a.name,
                                    company: a.company,
                                    enabled: !a.enabled,
                                  });
                                  reload();
                                  notify(a.enabled ? "Channel disabled" : "Channel enabled");
                                },
                              });
                            }}
                            style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                          >
                            {a.enabled ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                            {a.enabled ? "Disable" : "Enable"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuId(null);
                              setDeleteModal(a);
                            }}
                            style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left", color: "#b91c1c" }}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </section>
              );
            })()}
            {w.companies.map((g) => {
              const list = w.accounts.filter(
                (a) =>
                  a.company === g.id &&
                  (g.name + a.name + a.network).toLowerCase().includes(query),
              );
              const hidden = collapsed.includes(g.id) && !query;
              if (query && !list.length) return null;
              return (
                <section key={g.id}>
                  <div
                    className={
                      "inline group " + (over === g.id ? "drop-target" : "")
                    }
                    onDragOver={(e) => {
                      if (
                        dragging.current &&
                        dragging.current.company !== g.id
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        hover(g.id);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (
                        !e.currentTarget.contains(
                          e.relatedTarget as Node | null,
                        )
                      )
                        hover(0);
                    }}
                    onDrop={(e) => {
                      if (dragging.current) {
                        e.preventDefault();
                        moveAccount(g.id, g.name);
                      }
                    }}
                  >
                    <button
                      aria-label={"Toggle " + g.name}
                      className={"icon " + (hidden ? "fold" : "")}
                      onClick={() =>
                        toggle(
                          hidden
                            ? collapsed.filter((x) => x !== g.id)
                            : [...collapsed, g.id],
                        )
                      }
                    >
                      <ChevronDown />
                    </button>
                    <button
                      className={
                        "grow " + (scope.company === g.id ? "picked" : "")
                      }
                      onClick={() => {
                        filter(g.id);
                        toggle((v) => v.filter((id) => id !== g.id));
                      }}
                    >
                      <b className="truncate">{g.name}</b>
                    </button>
                    {canEditChannels && (
                      <>
                        <button
                          type="button"
                          className="icon"
                          title="Brand default settings"
                          aria-label={"Settings for " + g.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenameFolderModal(null);
                            setBrandSettingsModal({
                              id: g.id,
                              name: g.name,
                              settings: { ...(g.settings || {}) },
                            });
                          }}
                        >
                          <SlidersHorizontal size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon"
                          title="Rename folder"
                          aria-label={"Rename " + g.name}
                          onClick={(e) => {
                            e.stopPropagation();
                            setBrandSettingsModal(null);
                            setRenameFolderModal({ id: g.id, name: g.name });
                          }}
                        >
                          <Pencil />
                        </button>
                        <button
                          className="icon"
                          title="Delete folder"
                          aria-label={"Delete " + g.name}
                          onClick={() =>
                            setSidebarConfirm({
                              title: `Delete "${g.name}"?`,
                              message:
                                "Any channels or media inside this folder will be moved out (not deleted).",
                              confirmLabel: "Delete folder",
                              danger: true,
                              onConfirm: async () => {
                                setSidebarConfirm(null);
                                try {
                                  await api("/companies/" + g.id, "DELETE");
                                  if (scope.company === g.id) filter();
                                  reload();
                                  notify("Folder deleted");
                                } catch (err) {
                                  notify((err as Error).message);
                                }
                              },
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                        <button
                          className="icon"
                          title="Add account"
                          onClick={() => manage(g.id)}
                        >
                          <Plus />
                        </button>
                      </>
                    )}
                  </div>
                  {!hidden &&
                    list.map((a) => (
                      <div key={a.id} style={{ position: "relative", display: "flex", alignItems: "center" }}>
                        <button
                          draggable={owner}
                          title={
                            a.name + (owner ? " · Drag to a company to move" : "")
                          }
                          onDragStart={(e) => {
                            if (!owner) return;
                            dragging.current = a;
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData(
                              "application/x-planner-account",
                              String(a.id),
                            );
                          }}
                          onDragEnd={() => {
                            dragging.current = undefined;
                            hover(0);
                          }}
                          className={
                            "acc grow " + (scope.account === a.id ? "picked" : "")
                          }
                          onClick={() => filter(0, a.id)}
                        >
                          <span
                            style={{
                              position: "relative",
                              width: "26px",
                              height: "26px",
                              borderRadius: "7px",
                              background: "var(--sand, #e7e2d8)",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontWeight: 700,
                              fontSize: "12px",
                              color: "var(--ink, #1c1917)",
                              flexShrink: 0,
                            }}
                          >
                            {(a as { avatar?: string }).avatar ? (
                              <img
                                src={`/api/accounts/${a.id}/avatar`}
                                alt=""
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                                style={{
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover",
                                  borderRadius: "7px",
                                }}
                              />
                            ) : (
                              a.name[0]?.toUpperCase()
                            )}
                            <span
                              style={{
                                position: "absolute",
                                bottom: "-3px",
                                right: "-3px",
                                width: "14px",
                                height: "14px",
                                borderRadius: "999px",
                                background: "#fff",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
                                transform: "scale(0.82)",
                              }}
                            >
                              <Net n={a.network} />
                            </span>
                          </span>
                          <span className="truncate">{a.name}</span>
                          {!a.enabled && <small>Off</small>}
                        </button>
                        {canEditChannels && (
                          <button
                            type="button"
                            className="icon"
                            aria-label="Channel options"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (menuId === a.id) {
                                setMenuId(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const nearBottom = window.innerHeight - rect.bottom < 230;
                              setMenuPos(
                                nearBottom
                                  ? { bottom: window.innerHeight - rect.top + 4, left: rect.left }
                                  : { top: rect.bottom + 4, left: rect.left },
                              );
                              setMenuId(a.id);
                            }}
                          >
                            <MoreVertical size={14} />
                          </button>
                        )}
                        {menuId === a.id && (
                          <div
                            onMouseDown={(e) => e.stopPropagation()}
                            style={{
                              position: "fixed",
                              ...(menuPos.top !== undefined ? { top: menuPos.top } : {}),
                              ...(menuPos.bottom !== undefined ? { bottom: menuPos.bottom } : {}),
                              left: menuPos.left,
                              zIndex: 9990,
                              minWidth: "185px",
                              padding: "6px",
                              borderRadius: "12px",
                              border: "1px solid var(--line, #e2ddd5)",
                              background: "var(--card, #ffffff)",
                              boxShadow: "0 12px 28px rgba(28, 25, 23, 0.14)",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                filter(0, a.id);
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <PlusCircle size={14} /> Create Post
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setMenuId(null);
                                await navigator.clipboard?.writeText(String(a.id));
                                notify("Channel ID copied: " + a.id);
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <Copy size={14} /> Copy Channel ID
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                const matched = w.companies.find(
                                  (c) =>
                                    c.name.trim().toLowerCase() ===
                                    a.name.trim().toLowerCase(),
                                );
                                setRenameModal({
                                  account: a,
                                  name: a.name,
                                  company: matched ? String(matched.id) : "__auto__",
                                });
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <Pencil size={14} /> Rename channel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                setGroupModal({ account: a, company: a.company });
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <FolderInput size={14} /> Move / add to group
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                setSidebarConfirm({
                                  title: a.enabled ? "Disable Channel" : "Enable Channel",
                                  message: `${a.enabled ? "Disable" : "Enable"} ${a.name}?`,
                                  confirmLabel: a.enabled ? "Disable" : "Enable",
                                  danger: !!a.enabled,
                                  onConfirm: async () => {
                                    setSidebarConfirm(null);
                                    await api("/accounts/" + a.id, "PUT", {
                                      name: a.name,
                                      company: a.company,
                                      enabled: !a.enabled,
                                    });
                                    reload();
                                    notify(a.enabled ? "Channel disabled" : "Channel enabled");
                                  },
                                });
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              {a.enabled ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                              {a.enabled ? "Disable Channel" : "Enable Channel"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMenuId(null);
                                setDeleteModal(a);
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left", color: "#b91c1c" }}
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                </section>
              );
            })}
          </div>
            </>
          )}
        </div>
      )}
      {(profileModal || folderModal || renameFolderModal || brandSettingsModal || moveModal || renameModal || groupModal || deleteModal) &&
        createPortal(
          <>
            {profileModal && (
              <div className="overlay" onClick={() => setProfileModal(false)}>
                <div
                  className="modal stack"
                  style={{ gap: "14px", maxWidth: "420px", width: "100%" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="bar">
                    <h2 style={{ margin: 0 }}>Account Settings</h2>
                    <button
                      type="button"
                      className="icon"
                      onClick={() => setProfileModal(false)}
                    >
                      <X />
                    </button>
                  </div>
                  <div
                    className="row"
                    style={{
                      gap: "4px",
                      padding: "3px",
                      borderRadius: "10px",
                      background: "var(--soft, #f3efe6)",
                      border: "1px solid var(--line, #e7e2d8)",
                    }}
                  >
                    <button
                      type="button"
                      className={profileTab === "profile" ? "" : "link"}
                      style={{
                        flex: 1,
                        padding: "6px 12px",
                        fontSize: "13px",
                        borderRadius: "7px",
                        background:
                          profileTab === "profile" ? "var(--card, #fff)" : "transparent",
                        color: "var(--ink, #1c1917)",
                        fontWeight: profileTab === "profile" ? 600 : 500,
                      }}
                      onClick={() => setProfileTab("profile")}
                    >
                      My Profile
                    </button>
                    <button
                      type="button"
                      className={profileTab === "password" ? "" : "link"}
                      style={{
                        flex: 1,
                        padding: "6px 12px",
                        fontSize: "13px",
                        borderRadius: "7px",
                        background:
                          profileTab === "password" ? "var(--card, #fff)" : "transparent",
                        color: "var(--ink, #1c1917)",
                        fontWeight: profileTab === "password" ? 600 : 500,
                      }}
                      onClick={() => setProfileTab("password")}
                    >
                      Change Password
                    </button>
                  </div>
                  {profileTab === "profile" ? (
                    <form
                      className="stack"
                      style={{ gap: "12px" }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setProfBusy(true);
                        try {
                          await api("/me", "PUT", {
                            name: profName.trim(),
                            title: profTitle.trim(),
                          });
                          notify("Profile updated");
                          reload();
                          setProfileModal(false);
                        } catch (err) {
                          notify((err as Error).message);
                        } finally {
                          setProfBusy(false);
                        }
                      }}
                    >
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
                      <div className="bar">
                        <button
                          type="button"
                          className="outline"
                          onClick={() => setProfileModal(false)}
                        >
                          Cancel
                        </button>
                        <button className="primary" type="submit" disabled={profBusy}>
                          {profBusy ? "Saving…" : "Update profile"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form
                      className="stack"
                      style={{ gap: "12px" }}
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (newPw !== confPw) {
                          notify("New passwords do not match");
                          return;
                        }
                        setPwBusy(true);
                        try {
                          await api("/me/password", "PUT", {
                            old_password: oldPw,
                            new_password: newPw,
                          });
                          notify("Password updated");
                          setOldPw("");
                          setNewPw("");
                          setConfPw("");
                          setProfileModal(false);
                        } catch (err) {
                          notify((err as Error).message);
                        } finally {
                          setPwBusy(false);
                        }
                      }}
                    >
                      <label>
                        Old password
                        <input
                          type="password"
                          value={oldPw}
                          onChange={(e) => setOldPw(e.target.value)}
                          required
                        />
                      </label>
                      <label>
                        New password
                        <input
                          type="password"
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
                          value={confPw}
                          onChange={(e) => setConfPw(e.target.value)}
                          minLength={8}
                          required
                        />
                      </label>
                      <div className="bar">
                        <button
                          type="button"
                          className="outline"
                          onClick={() => setProfileModal(false)}
                        >
                          Cancel
                        </button>
                        <button className="primary" type="submit" disabled={pwBusy}>
                          {pwBusy ? "Updating…" : "Change password"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}
            {folderModal && (
              <div
                className="overlay"
                style={{ zIndex: 9999 }}
                onClick={() => setFolderModal(false)}
              >
          <div
            className="card"
            style={{ width: "360px", maxWidth: "90vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "12px" }}>
              <h3 style={{ margin: 0 }}>New Folder</h3>
              <button className="icon" onClick={() => setFolderModal(false)}>
                <X />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!folderName.trim()) return;
                try {
                  await api("/companies", "POST", { name: folderName.trim() });
                  setFolderModal(false);
                  reload();
                  notify("Folder created");
                } catch (err) {
                  notify((err as Error).message);
                }
              }}
            >
              <input
                autoFocus
                placeholder="Enter folder name..."
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                style={{ width: "100%", marginBottom: "16px" }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  className="outline"
                  onClick={() => setFolderModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" disabled={!folderName.trim()}>
                  Create Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {moveModal && (
        <div
          className="overlay"
          style={{ zIndex: 100 }}
          onClick={() => setMoveModal(null)}
        >
          <div
            className="card"
            style={{ width: "380px", maxWidth: "90vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "10px" }}>
              <h3 style={{ margin: 0 }}>Move Account</h3>
              <button className="icon" onClick={() => setMoveModal(null)}>
                <X />
              </button>
            </div>
            <p style={{ margin: "0 0 18px", color: "var(--muted)" }}>
              Move <b>{moveModal.account.name}</b> to <b>{moveModal.name}</b>? Its
              account files and post history will follow.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="outline"
                onClick={() => setMoveModal(null)}
              >
                Cancel
              </button>
              <button type="button" onClick={confirmMove}>
                Move Account
              </button>
            </div>
          </div>
        </div>
      )}
      {renameModal && (
        <div
          className="overlay"
          style={{ zIndex: 100 }}
          onClick={() => setRenameModal(null)}
        >
          <div
            className="card"
            style={{ width: "400px", maxWidth: "90vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "14px" }}>
              <h3 style={{ margin: 0 }}>Edit Channel</h3>
              <button className="icon" onClick={() => setRenameModal(null)}>
                <X />
              </button>
            </div>
            <form
              className="stack"
              style={{ gap: "12px" }}
              onSubmit={async (e) => {
                e.preventDefault();
                const next = renameModal.name.trim();
                if (!next) return;
                try {
                  let targetCompany = Number(renameModal.company);
                  if (renameModal.company === "__auto__" || !targetCompany) {
                    const existing = w.companies.find(
                      (c) => c.name.trim().toLowerCase() === next.toLowerCase(),
                    );
                    if (existing) {
                      targetCompany = existing.id;
                    } else {
                      const created = await api<{ id: number }>(
                        "/companies",
                        "POST",
                        { name: next },
                      );
                      targetCompany = created.id;
                    }
                  }
                  if (
                    next !== renameModal.account.name ||
                    targetCompany !== renameModal.account.company
                  ) {
                    await api("/accounts/" + renameModal.account.id, "PUT", {
                      name: next,
                      company: targetCompany,
                      enabled: !!renameModal.account.enabled,
                    });
                    reload();
                    notify("Channel saved");
                  }
                  setRenameModal(null);
                } catch (err) {
                  notify((err as Error).message);
                }
              }}
            >
              <label>
                Channel name
                <input
                  autoFocus
                  value={renameModal.name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    const matched = w.companies.find(
                      (c) =>
                        c.name.trim().toLowerCase() ===
                        nextName.trim().toLowerCase(),
                    );
                    setRenameModal((cur) =>
                      cur
                        ? {
                            ...cur,
                            name: nextName,
                            company:
                              cur.company === "__auto__" || matched
                                ? matched
                                  ? String(matched.id)
                                  : "__auto__"
                                : cur.company,
                          }
                        : null,
                    );
                  }}
                  style={{ width: "100%" }}
                />
              </label>
              <label>
                Folder / Brand
                <Select
                  value={renameModal.company}
                  onChange={(v) => setRenameModal({ ...renameModal, company: v })}
                  searchPlaceholder="Search folder…"
                  options={[
                    ...(!w.companies.some(
                      (c) =>
                        c.name.trim().toLowerCase() ===
                        renameModal.name.trim().toLowerCase(),
                    ) && renameModal.name.trim()
                      ? [
                          {
                            value: "__auto__",
                            label: `${renameModal.name.trim()} (Create new folder)`,
                          },
                        ]
                      : []),
                    ...w.companies.map((c) => ({
                      value: String(c.id),
                      label: c.name,
                    })),
                  ]}
                />
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" }}>
                <button
                  type="button"
                  className="outline"
                  onClick={() => setRenameModal(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="dark"
                  disabled={!renameModal.name.trim()}
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {groupModal && (
        <div
          className="overlay"
          style={{ zIndex: 100 }}
          onClick={() => setGroupModal(null)}
        >
          <div
            className="card"
            style={{ width: "360px", maxWidth: "90vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "12px" }}>
              <h3 style={{ margin: 0 }}>Move to Folder</h3>
              <button className="icon" onClick={() => setGroupModal(null)}>
                <X />
              </button>
            </div>
            <p style={{ margin: "0 0 12px", color: "var(--muted)", fontSize: "13px" }}>
              Choose a folder for <b>{groupModal.account.name}</b>:
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "16px" }}>
              {w.companies.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={groupModal.company === c.id ? "" : "outline"}
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => setGroupModal({ ...groupModal, company: c.id })}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="outline"
                onClick={() => setGroupModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={groupModal.company === groupModal.account.company}
                onClick={async () => {
                  try {
                    await api("/accounts/" + groupModal.account.id + "/company", "PUT", {
                      previous: groupModal.account.company,
                      company: groupModal.company,
                    });
                    setGroupModal(null);
                    reload();
                    notify("Channel moved");
                  } catch (err) {
                    notify((err as Error).message);
                  }
                }}
              >
                Move
              </button>
            </div>
          </div>
        </div>
      )}
      {deleteModal && (
        <div
          className="overlay"
          style={{ zIndex: 100 }}
          onClick={() => setDeleteModal(null)}
        >
          <div
            className="card"
            style={{ width: "360px", maxWidth: "90vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "10px" }}>
              <h3 style={{ margin: 0 }}>Delete Channel</h3>
              <button className="icon" onClick={() => setDeleteModal(null)}>
                <X />
              </button>
            </div>
            <p style={{ margin: "0 0 18px", color: "var(--muted)" }}>
              Delete <b>{deleteModal.name}</b>? This cannot be undone.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="outline"
                onClick={() => setDeleteModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                style={{ background: "#dc2626", borderColor: "#dc2626", color: "#fff" }}
                onClick={async () => {
                  try {
                    await api("/accounts/" + deleteModal.id, "DELETE");
                    setDeleteModal(null);
                    reload();
                    notify("Channel deleted");
                  } catch (err) {
                    notify((err as Error).message);
                  }
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {brandSettingsModal && (
        <div
          className="overlay"
          style={{ zIndex: 9999 }}
          onClick={() => setBrandSettingsModal(null)}
        >
          <div
            className="card"
            style={{ width: "440px", maxWidth: "92vw", padding: "20px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bar" style={{ marginBottom: "14px" }}>
              <h3 style={{ margin: 0 }}>{brandSettingsModal.name} · Default Settings</h3>
              <button className="icon" onClick={() => setBrandSettingsModal(null)}>
                <X />
              </button>
            </div>
            <form
              className="stack"
              style={{ gap: "12px" }}
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api(
                    `/companies/${brandSettingsModal.id}/settings`,
                    "PUT",
                    brandSettingsModal.settings,
                  );
                  setBrandSettingsModal(null);
                  reload();
                  notify("Brand default settings saved");
                } catch (err) {
                  notify((err as Error).message);
                }
              }}
            >
              <label>
                Instagram Default Collaborators (max 3, comma-separated)
                <input
                  placeholder="@user1, @user2"
                  value={brandSettingsModal.settings.ig_collaborators || ""}
                  onChange={(e) =>
                    setBrandSettingsModal({
                      ...brandSettingsModal,
                      settings: {
                        ...brandSettingsModal.settings,
                        ig_collaborators: e.target.value,
                      },
                    })
                  }
                />
                <small style={{ opacity: 0.7 }}>
                  Automatically tagged on every new Instagram Reel &amp; Post for this brand.
                </small>
              </label>
              <label>
                YouTube Default Tags (comma-separated)
                <input
                  placeholder="brand, product, shorts"
                  value={brandSettingsModal.settings.yt_tags || ""}
                  onChange={(e) =>
                    setBrandSettingsModal({
                      ...brandSettingsModal,
                      settings: {
                        ...brandSettingsModal.settings,
                        yt_tags: e.target.value,
                      },
                    })
                  }
                />
              </label>
              <label>
                YouTube Default Category
                <Select
                  value={brandSettingsModal.settings.yt_category || "22"}
                  onChange={(v) =>
                    setBrandSettingsModal({
                      ...brandSettingsModal,
                      settings: {
                        ...brandSettingsModal.settings,
                        yt_category: v,
                      },
                    })
                  }
                  options={[
                    { value: "22", label: "People & Blogs" },
                    { value: "24", label: "Entertainment" },
                    { value: "26", label: "Howto & Style" },
                    { value: "27", label: "Education" },
                    { value: "28", label: "Science & Technology" },
                    { value: "10", label: "Music" },
                    { value: "1", label: "Film & Animation" },
                  ]}
                />
              </label>
              <label>
                Threads Default Who Can Reply
                <Select
                  value={brandSettingsModal.settings.th_reply_control || "everyone"}
                  onChange={(v) =>
                    setBrandSettingsModal({
                      ...brandSettingsModal,
                      settings: {
                        ...brandSettingsModal.settings,
                        th_reply_control: v as "everyone" | "accounts_you_follow" | "mentioned_only",
                      },
                    })
                  }
                  options={[
                    { value: "everyone", label: "Everyone" },
                    { value: "accounts_you_follow", label: "Accounts you follow" },
                    { value: "mentioned_only", label: "Mentioned only" },
                  ]}
                />
              </label>
              <label>
                LinkedIn Default Visibility
                <Select
                  value={brandSettingsModal.settings.li_visibility || "PUBLIC"}
                  onChange={(v) =>
                    setBrandSettingsModal({
                      ...brandSettingsModal,
                      settings: {
                        ...brandSettingsModal.settings,
                        li_visibility: v as "PUBLIC" | "CONNECTIONS",
                      },
                    })
                  }
                  options={[
                    { value: "PUBLIC", label: "Public (Anyone)" },
                    { value: "CONNECTIONS", label: "Connections only" },
                  ]}
                />
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" }}>
                <button
                  type="button"
                  className="outline"
                  onClick={() => setBrandSettingsModal(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="dark">
                  Save defaults
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {renameFolderModal && (
              <div
                className="overlay"
                style={{ zIndex: 9999 }}
                onClick={() => setRenameFolderModal(null)}
              >
                <div
                  className="card"
                  style={{ width: "360px", maxWidth: "90vw", padding: "20px" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="bar" style={{ marginBottom: "12px" }}>
                    <h3 style={{ margin: 0 }}>Rename Folder</h3>
                    <button
                      className="icon"
                      onClick={() => setRenameFolderModal(null)}
                    >
                      <X />
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const next = renameFolderModal.name.trim();
                      if (!next) return;
                      const id = renameFolderModal.id;
                      setSidebarConfirm({
                        title: "Confirm Rename Folder",
                        message: `Rename this folder to "${next}"?`,
                        confirmLabel: "Rename",
                        onConfirm: async () => {
                          setSidebarConfirm(null);
                          try {
                            await api("/companies/" + id, "PUT", { name: next });
                            setRenameFolderModal(null);
                            reload();
                            notify("Folder renamed");
                          } catch (err) {
                            notify((err as Error).message);
                          }
                        },
                      });
                    }}
                  >
                    <input
                      autoFocus
                      value={renameFolderModal.name}
                      onChange={(e) =>
                        setRenameFolderModal({
                          ...renameFolderModal,
                          name: e.target.value,
                        })
                      }
                      style={{ width: "100%", marginBottom: "16px" }}
                    />
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        gap: "8px",
                      }}
                    >
                      <button
                        type="button"
                        className="outline"
                        onClick={() => setRenameFolderModal(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={!renameFolderModal.name.trim()}
                      >
                        Save
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </>,
          document.body,
        )}
      <ConfirmModal
        open={!!sidebarConfirm}
        title={sidebarConfirm?.title || ""}
        message={sidebarConfirm?.message || ""}
        confirmLabel={sidebarConfirm?.confirmLabel || "Confirm"}
        danger={sidebarConfirm?.danger}
        onCancel={() => setSidebarConfirm(null)}
        onConfirm={() => sidebarConfirm?.onConfirm()}
      />
    </aside>
  );
}
