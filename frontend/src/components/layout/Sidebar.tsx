import { api } from "../../services/api";
import { useRef, useState } from "react";
import {
  CalendarDays,
  GalleryHorizontalEnd,
  ListChecks,
  ChartColumn,
  UsersRound,
  LogOut,
  Layers3,
  ChevronDown,
  Plus,
  Search,
  X,
  Settings2,
  Link2,
  MoreVertical,
  Copy,
  Pencil,
  Ban,
  CheckCircle2,
  PlusCircle,
  FolderInput,
  Trash2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { Brand, Net, useHub } from "../../modules/social/ui";
import type { Scope, Account } from "../../types";
export const pages = {
  calendar: "Calendar",
  media: "Media library",
  dashboard: "Analytics",
  team: "Team access",
};
const icons = {
  calendar: CalendarDays,
  media: GalleryHorizontalEnd,
  tasks: ListChecks,
  dashboard: ChartColumn,
  team: UsersRound,
};
export type Page = keyof typeof pages;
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
  const [menuId, setMenuId] = useState<number | null>(null);
  async function moveAccount(company: number, name: string) {
    const a = dragging.current;
    dragging.current = undefined;
    hover(0);
    if (
      !a ||
      a.company === company ||
      !confirm(
        "Move " +
          a.name +
          " to " +
          name +
          "? Its account files and post history will follow.",
      )
    )
      return;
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
  const [collapsed, toggle] = useState<number[]>([]),
    [search, set] = useState("");
  const filter = (company = 0, account = 0) => {
    setScope({ company, account });
    change(page === "media" ? "media" : "calendar");
  };
  const query = search.trim().toLowerCase();
  return (
    <aside>
      <div className="bar">
        <Brand />
        <button className="icon mobile" aria-label="Close menu" onClick={close}>
          <X />
        </button>
      </div>
      <nav>
        {allowed.map((k) => {
          const Icon = icons[k];
          return (
            <button
              className={"nav " + (k === page ? "on" : "")}
              key={k}
              onClick={() => change(k)}
            >
              <Icon />
              {pages[k]}
            </button>
          );
        })}
      </nav>
      {allowed.includes("calendar") && (
        <>
          <div className="bar kicker">
            Accounts{" "}
            {owner && (
              <button
                className="icon"
                aria-label="Manage accounts"
                onClick={() =>
                  manage(
                    w.accounts.find((a) => a.id === scope.account)?.company ||
                      scope.company,
                  )
                }
              >
                <Settings2 />
              </button>
            )}
          </div>
          {w.accounts.length > 3 && (
            <div className="search compact">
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
                      onClick={() => filter(g.id)}
                    >
                      <b className="truncate">{g.name}</b>
                    </button>
                    {owner && (
                      <button
                        className="icon"
                        title="Add account"
                        onClick={() => manage(g.id)}
                      >
                        <Plus />
                      </button>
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
                          <Net n={a.network} />
                          <span className="truncate">{a.name}</span>
                          {!a.enabled && <small>Off</small>}
                        </button>
                        {owner && (
                          <button
                            type="button"
                            className="icon"
                            aria-label="Channel options"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuId(menuId === a.id ? null : a.id);
                            }}
                          >
                            <MoreVertical size={14} />
                          </button>
                        )}
                        {menuId === a.id && (
                          <div
                            style={{
                              position: "absolute",
                              right: 0,
                              top: "100%",
                              zIndex: 60,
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
                              onClick={async () => {
                                setMenuId(null);
                                const next = prompt("Rename channel", a.name)?.trim();
                                if (!next || next === a.name) return;
                                await api("/accounts/" + a.id, "PUT", {
                                  name: next,
                                  company: a.company,
                                  enabled: !!a.enabled,
                                });
                                reload();
                                notify("Channel renamed");
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <Pencil size={14} /> Rename channel
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setMenuId(null);
                                const target = prompt(
                                  "Move to company (" +
                                    w.companies.map((c) => `${c.id}:${c.name}`).join(", ") +
                                    ")",
                                  String(a.company),
                                );
                                const cid = Number(target);
                                if (!cid || cid === a.company) return;
                                await api("/accounts/" + a.id + "/company", "PUT", {
                                  previous: a.company,
                                  company: cid,
                                });
                                reload();
                                notify("Channel moved");
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              <FolderInput size={14} /> Move / add to group
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setMenuId(null);
                                await api("/accounts/" + a.id, "PUT", {
                                  name: a.name,
                                  company: a.company,
                                  enabled: !a.enabled,
                                });
                                reload();
                                notify(a.enabled ? "Channel disabled" : "Channel enabled");
                              }}
                              style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 10px", borderRadius: "8px", border: "none", background: "transparent", cursor: "pointer", fontSize: "13px", textAlign: "left" }}
                            >
                              {a.enabled ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                              {a.enabled ? "Disable Channel" : "Enable Channel"}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setMenuId(null);
                                if (!confirm(`Delete ${a.name}?`)) return;
                                await api("/accounts/" + a.id, "DELETE");
                                reload();
                                notify("Channel deleted");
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
          {owner && (
            <div className="row" style={{ gap: "8px" }}>
              <button
                className="outline addacc grow"
                onClick={() =>
                  manage(
                    w.accounts.find((a) => a.id === scope.account)?.company ||
                      scope.company,
                  )
                }
              >
                <Plus />
                Add Channel
              </button>
              <button
                className="outline"
                title="Generate connection URI for another browser"
                aria-label="Generate connection URI for another browser"
                onClick={() =>
                  manage(
                    w.accounts.find((a) => a.id === scope.account)?.company ||
                      scope.company,
                    true,
                  )
                }
              >
                <Link2 />
              </button>
            </div>
          )}
        </>
      )}
      <div className="identity inline">
        <span className="avatar">{user?.name[0]}</span>
        <div className="grow truncate">
          <b>{user?.name}</b>
          <small>{owner ? "Administrator" : "Sub-admin"}</small>
        </div>
        <button className="icon" title="Sign out" onClick={logout}>
          <LogOut />
        </button>
      </div>
    </aside>
  );
}
