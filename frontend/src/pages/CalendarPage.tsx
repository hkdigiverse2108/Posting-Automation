import { useState, useEffect, useRef, useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Search,
  SlidersHorizontal,
  List,
  Plus,
  X,
  CalendarSearch,
  Globe2,
  FlaskConical,
  BarChart2,
  Eye,
  Copy,
  Trash2,
  ExternalLink,
} from "lucide-react";
import type { Post, Scope, Workspace } from "../types";
import { MovePost, QuickTimes, zone } from "../modules/social/Schedule";
import { iso } from "../common/date";
import { api } from "../services/api";
import Composer, { Entry } from "../modules/social/Composer";
import { DatePicker, Select } from "../modules/social/DateTimePicker";
import { ConfirmModal } from "../components/ui/ConfirmModal";
import {
  Net,
  State,
  Modal,
  useHub,
  status,
  useDelay,
  mediaUrl,
  kinds,
  kindIcons,
  states,
  platforms,
  usable,
  editable,
} from "../modules/social/ui";

const blank = { from: "", to: "", network: "", kind: "", status: "" };
const asDate = (d: string) => new Date(d + "T00:00:00");
const advance = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayKey = (p: Post) => iso(new Date(p.due * 1000));
const today = () => iso(new Date());
const readable = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const clock = (p: Post) =>
  new Date(p.due * 1000).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
const views = ["Month", "Week", "Day", "List"];
function Badges({ p, w }: { p: Post; w: Workspace }) {
  const ac = p.deliveries
    .map((d) => w.accounts.find((a) => a.id === d.account))
    .filter(Boolean);
  return (
    <span className="badges">
      {ac.slice(0, 3).map((a) => (
        <Net key={a!.id} n={a!.network} />
      ))}
      {ac.length > 3 && <small>+{ac.length - 3}</small>}
    </span>
  );
}
export default function CalendarPage({
  initial,
  scope,
  clear,
}: {
  initial?: number;
  scope: Scope;
  clear: () => void;
}) {
  const { w, edit, owner, manage, notify } = useHub();
  const getRemoteUrl = (network?: string, remote?: string, kind?: string): string | null => {
    if (!remote) return null;
    if (/^https?:\/\//i.test(remote)) return remote;
    if (network === "facebook") {
      if (remote.includes("_")) {
        const [pid, postId] = remote.split("_");
        return `https://www.facebook.com/${pid}/posts/${postId}`;
      }
      if (kind === "reel") return `https://www.facebook.com/reel/${remote}`;
      if (kind === "video") return `https://www.facebook.com/watch/?v=${remote}`;
      return `https://www.facebook.com/${remote}`;
    }
    if (network === "youtube") {
      return kind === "reel"
        ? `https://www.youtube.com/shorts/${remote}`
        : `https://www.youtube.com/watch?v=${remote}`;
    }
    if (network === "x") return `https://x.com/i/web/status/${remote}`;
    if (network === "linkedin") return `https://www.linkedin.com/feed/update/${remote}`;
    if (network === "threads") return `https://www.threads.net/post/${remote}`;
    return null;
  };
  const getRemoteId = (remote?: string): string => {
    if (!remote) return "";
    if (!/^https?:\/\//i.test(remote)) return remote;
    try {
      const u = new URL(remote);
      const v = u.searchParams.get("v");
      if (v) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      return parts[parts.length - 1] || remote;
    } catch {
      return remote;
    }
  };
  const copyValue = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify(`${label} copied`);
    } catch {
      notify(`Failed to copy ${label}`);
    }
  };
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [hoveredPost, setHoveredPost] = useState<number | null>(null);
  const [statsPost, setStatsPost] = useState<Post | null>(null);
  const [liveStats, setLiveStats] = useState<{
    views: number;
    reach: number;
    saves: number;
    likes: number;
    comments: number;
    shares: number;
  } | null>(null);
  useEffect(() => {
    if (!statsPost) {
      setLiveStats(null);
      return;
    }
    api<{
      views: number;
      reach: number;
      saves: number;
      likes: number;
      comments: number;
      shares: number;
    }>(`/posts/${statsPost.id}/stats`)
      .then(setLiveStats)
      .catch(() => setLiveStats(null));

    const needsResolve = statsPost.deliveries.some(
      (d) => d.remote && !/^https?:\/\//i.test(d.remote),
    );
    if (needsResolve) {
      api<{ resolved: Record<string, string> }>(
        `/posts/${statsPost.id}/resolve-urls`,
        "POST",
      )
        .then(({ resolved }) => {
          if (!resolved || !Object.keys(resolved).length) return;
          const patch = (post: Post): Post => ({
            ...post,
            deliveries: post.deliveries.map((d) =>
              resolved[d.id] ? { ...d, remote: resolved[d.id] } : d,
            ),
          });
          setStatsPost((cur) => (cur && cur.id === statsPost.id ? patch(cur) : cur));
          set((list) => list.map((item) => (item.id === statsPost.id ? patch(item) : item)));
        })
        .catch(() => {});
    }
  }, [statsPost?.id]);
  const [deletePost, setDeletePost] = useState<Post | null>(null);
  const [focus, go] = useState(() =>
      initial ? iso(new Date(initial * 1000)) : today(),
    ),
    [view, change] = useState("Month"),
    [input, type] = useState(""),
    [filters, setFilters] = useState(blank),
    [draft, setDraft] = useState(blank),
    [filtering, open] = useState(false);
  const [posts, set] = useState<Post[]>([]),
    [total, count] = useState(0),
    [page, move] = useState(0),
    [entry, compose] = useState<Entry>(),
    [error, err] = useState(""),
    [refresh, reload] = useState(0),
    [loading, wait] = useState(false);
  const dragging = useRef<Post | null>(null);
  const [relocate, setMove] = useState<{ post: Post; day: string }>();
  const [over, highlight] = useState("");
  const search = useDelay(input),
    ref = useRef<HTMLInputElement>(null);
  const size = 50,
    days = useMemo(() => {
      const d = asDate(focus),
        first =
          view === "Month" ? new Date(d.getFullYear(), d.getMonth(), 1) : d;
      const start =
        view === "Day" ? d : advance(first, -((first.getDay() + 6) % 7));
      const len =
        view === "Month"
          ? Math.ceil(
              (new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() +
                ((first.getDay() + 6) % 7)) /
                7,
            ) * 7
          : view === "Week"
            ? 7
            : 1;
      return Array.from({ length: len }, (_, i) => advance(start, i));
    }, [focus, view]);
  const start =
    view === "List"
      ? filters.from
        ? +asDate(filters.from) / 1000
        : 0
      : +days[0] / 1000;
  const end =
    view === "List"
      ? filters.to
        ? +advance(asDate(filters.to), 1) / 1000
        : 32503680000
      : +advance(days[days.length - 1], 1) / 1000;
  const params = new URLSearchParams();
  if (filters.network) params.set("network", filters.network);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.status) params.set("status", filters.status);
  if (scope.company) params.set("company", String(scope.company));
  if (scope.account) params.set("account", String(scope.account));
  if (search.trim()) params.set("search", search.trim());
  if (start > 0) params.set("start", String(start));
  if (end < 32503680000) params.set("end", String(end));
  const paged = view === "Day" || view === "List";
  const key = params.toString();
  useEffect(() => {
    move(0);
  }, [key]);
  useEffect(() => {
    const controller = new AbortController();
    let active = false;
    async function load(initial = false) {
      if (active) return;
      active = true;
      if (initial) wait(true);
      try {
        const items: Post[] = [];
        let total = 0;
        do {
          const reqParams = new URLSearchParams(key);
          reqParams.set("limit", String(paged ? size : 500));
          const offset = paged ? page * size : items.length;
          if (offset > 0) reqParams.set("offset", String(offset));
          const chunk = await api<{ total: number; items: Post[] }>(
            "/posts?" + reqParams.toString(),
            "GET",
            undefined,
            controller.signal,
          );
          total = chunk.total;
          items.push(...chunk.items);
          if (!chunk.items.length || paged) break;
        } while (items.length < total);
        if (controller.signal.aborted) return;
        if (paged && page > 0 && !items.length) move(0);
        set(items);
        count(total);
        err("");
      } catch (e) {
        if (!controller.signal.aborted) err((e as Error).message);
      } finally {
        active = false;
        if (!controller.signal.aborted) wait(false);
      }
    }
    load(true);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 10000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [key, page, refresh, w, paged]);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        ref.current?.focus();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const byDay = useMemo(() => {
    const map: Record<string, Post[]> = {};
    for (const p of posts) (map[dayKey(p)] ??= []).push(p);
    return map;
  }, [posts]);
  const group = w.companies.find((g) => g.id === scope.company),
    selected = w.accounts.find((a) => a.id === scope.account);
  const nfilters = Object.values(filters).filter(Boolean).length;
  function switchView(v: string) {
    change(v);
    move(0);
    if (v !== "List") setFilters((f) => ({ ...f, from: "", to: "" }));
  }
  function step(n: number) {
    const d = asDate(focus);
    go(
      iso(
        view === "Month"
          ? new Date(d.getFullYear(), d.getMonth() + n, 1)
          : advance(d, view === "Week" ? n * 7 : n),
      ),
    );
  }
  function show(p: Post) {
    compose({ post: p, view: true, date: dayKey(p) });
  }
  const reset = () => {
    setFilters(blank);
    type("");
    clear();
    move(0);
  };
  function saved(due?: number) {
    compose(undefined);
    reload((v) => v + 1);
    if (due) {
      reset();
      go(iso(new Date(due * 1000)));
      if (view === "List") switchView("Month");
    }
  }
  const current = asDate(focus);
  const heading =
    view === "Month"
      ? current.toLocaleString("en", { month: "long", year: "numeric" })
      : view === "Week"
        ? days[0].toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
          }) +
          " – " +
          readable(days[6])
        : readable(current);
  const statusOf = (p: Post) =>
    status({
      ...p,
      deliveries: p.deliveries.filter((d) => {
        const a = w.accounts.find((x) => x.id === d.account);
        return (
          (!selected || selected.id === d.account) &&
          (!group || a?.company === group.id) &&
          (!filters.network || filters.network === a?.network) &&
          (!filters.status || filters.status === d.status)
        );
      }),
    });
  return (
    <>
      <div className="bar heading">
        <div className="inline">
          <h1>Content calendar</h1>
          {!w.live && (
            <span className="sandbox" title="No real posts are sent">
              <FlaskConical />
              Sandbox
            </span>
          )}
        </div>
        <div className="row actions">
          <div className="search">
            <Search />
            <input
              ref={ref}
              aria-label="Search content"
              value={input}
              maxLength={200}
              placeholder="Search posts, captions…"
              onChange={(e) => {
                type(e.target.value);
                if (e.target.value) change("List");
                move(0);
              }}
            />
            {input ? (
              <button className="icon" onClick={() => type("")}>
                <X />
              </button>
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </div>
          <button
            className={"outline " + (nfilters ? "picked" : "")}
            onClick={() => {
              setDraft(filters);
              open(true);
            }}
          >
            <SlidersHorizontal />
            Filters {nfilters || ""}
          </button>
          {edit && (
            <button
              className="primary"
              onClick={() =>
                compose({ date: focus < today() ? today() : focus })
              }
            >
              <Plus />
              Create post
            </button>
          )}
        </div>
      </div>
      {(selected || group || nfilters > 0 || input) && (
        <div className="row tags">
          {[
            selected?.name || group?.name,
            filters.network,
            filters.kind,
            filters.status,
            filters.from && "From " + filters.from,
            filters.to && "To " + filters.to,
          ]
            .filter(Boolean)
            .map((v, i) => (
              <span key={i}>{v}</span>
            ))}
          <button className="link" onClick={reset}>
            Clear all <X />
          </button>
        </div>
      )}
      {!w.accounts.some((a) => usable(a, w)) && owner && (
        <div className="intro bar">
          <div>
            <b>
              {w.live
                ? "Connect your first account"
                : "Try the publishing workflow"}
            </b>
            <small>
              {w.live
                ? "Group accounts by company to schedule across channels."
                : "Add sandbox accounts to test uploads and scheduling. Nothing will be posted publicly."}
            </small>
          </div>
          <button className="dark" onClick={() => manage()}>
            <Plus />
            Add account
          </button>
        </div>
      )}
      <div className="board">
        <div className="bar toolbar">
          <div className="inline dateswitch">
            {view !== "List" ? (
              <>
                <button
                  className="icon outline"
                  aria-label="Previous"
                  onClick={() => step(-1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="icon outline"
                  aria-label="Next"
                  onClick={() => step(1)}
                >
                  <ChevronRight />
                </button>
                <div style={{ width: "170px" }}>
                  <DatePicker
                    value={focus}
                    onChange={(v) => v && go(v)}
                  />
                </div>
                <button className="outline" onClick={() => go(today())}>
                  Today
                </button>
              </>
            ) : (
              <h2>
                {total} {total === 1 ? "post" : "posts"} ·{" "}
                {filters.from || filters.to ? "Date range" : "All dates"}
              </h2>
            )}
          </div>
          <div className="segments">
            {views.map((v) => (
              <button
                key={v}
                aria-pressed={v === view}
                onClick={() => switchView(v)}
              >
                {v === "List" && <List />}
                {v}
              </button>
            ))}
          </div>
        </div>
        {error && <p className="err pad">{error}</p>}
        {!paged ? (
          <div
            className={"month " + (view === "Week" ? "week" : "")}
            style={{ "--weeks": days.length / 7 } as React.CSSProperties}
          >
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <div key={d} className="weekday">
                {d}
              </div>
            ))}
            {days.map((d) => {
              const key = iso(d),
                list = byDay[key] || [],
                max = view === "Week" ? list.length : 2;
              const drill = () => {
                go(key);
                switchView("Day");
              };
              return (
                <div
                  key={key}
                  className={
                    "cell " +
                    (view === "Month" && d.getMonth() !== current.getMonth()
                      ? "outside "
                      : "") +
                    (key === today() ? "now " : "") +
                    (key === focus ? "focus " : "") +
                    (over === key ? "drop-target" : "")
                  }
                  onDragOver={(e) => {
                    if (dragging.current) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      highlight(key);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      highlight("");
                  }}
                  onDrop={(e) => {
                    const post = dragging.current;
                    if (!post) return;
                    e.preventDefault();
                    dragging.current = null;
                    highlight("");
                    setMove({ post, day: key });
                  }}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      if (edit && window.innerWidth > 760)
                        compose({ date: key });
                      else drill();
                    }
                  }}
                >
                  <div className="bar">
                    <button
                      aria-label={"View " + key}
                      onClick={drill}
                      className="number"
                    >
                      {d.getDate()}
                    </button>
                    {edit && (
                      <button
                        className="icon add-day"
                        aria-label={"Create on " + key}
                        onClick={() => compose({ date: key })}
                      >
                        <Plus />
                      </button>
                    )}
                  </div>
                  {(expandedDays[key] ? list : list.slice(0, max)).map((p) => {
                    const Icon = kindIcons[p.kind];
                    const ch = w.accounts.find((a) => a.id === p.deliveries[0]?.account);
                    return (
                      <div
                        key={p.id}
                        style={{ position: "relative" }}
                        onMouseEnter={() => setHoveredPost(p.id)}
                        onMouseLeave={() => setHoveredPost(null)}
                      >
                        {hoveredPost === p.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              position: "absolute",
                              top: "-12px",
                              left: "50%",
                              transform: "translateX(-50%)",
                              zIndex: 20,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: "6px",
                              padding: "3px 10px",
                              borderRadius: "999px",
                              background: "#fffdf9",
                              boxShadow: "0 4px 12px rgba(28, 25, 23, 0.14)",
                              border: "1px solid rgba(28, 25, 23, 0.12)",
                              color: "var(--ink, #1c1917)",
                            }}
                          >
                            <button
                              type="button"
                              title="Open Post"
                              onClick={async () => {
                                const d = p.deliveries.find((x) => x.remote);
                                if (!d?.remote) {
                                  notify("Post is not published yet");
                                  return;
                                }
                                const acc = w.accounts.find((a) => a.id === d.account);
                                const direct = getRemoteUrl(acc?.network, d.remote, p.kind);
                                if (direct) {
                                  window.open(direct, "_blank", "noopener,noreferrer");
                                  return;
                                }
                                const tab = window.open("", "_blank", "noopener,noreferrer");
                                try {
                                  const { resolved } = await api<{ resolved: Record<string, string> }>(
                                    `/posts/${p.id}/resolve-urls`,
                                    "POST",
                                  );
                                  const url = resolved?.[d.id];
                                  if (url) {
                                    set((list) =>
                                      list.map((item) =>
                                        item.id === p.id
                                          ? {
                                              ...item,
                                              deliveries: item.deliveries.map((x) =>
                                                resolved[x.id] ? { ...x, remote: resolved[x.id] } : x,
                                              ),
                                            }
                                          : item,
                                      ),
                                    );
                                    if (tab) {
                                      tab.location.href = url;
                                    } else {
                                      window.open(url, "_blank", "noopener,noreferrer");
                                    }
                                    return;
                                  }
                                } catch {
                                  // handled below
                                }
                                if (tab) tab.close();
                                notify("Live post URL could not be resolved yet");
                              }}
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px", display: "flex" }}
                            >
                              <Globe2 size={13} />
                            </button>
                            <button
                              type="button"
                              title="Post Statistics"
                              onClick={() => setStatsPost(p)}
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px", display: "flex" }}
                            >
                              <BarChart2 size={13} />
                            </button>
                            <button
                              type="button"
                              title="Preview"
                              onClick={() => show(p)}
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px", display: "flex" }}
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              type="button"
                              title="Duplicate"
                              onClick={() =>
                                compose({
                                  date: iso(new Date(p.due * 1000)),
                                  time: new Date(p.due * 1000).toTimeString().slice(0, 5),
                                  post: p,
                                  copy: true,
                                })
                              }
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px", display: "flex" }}
                            >
                              <Copy size={13} />
                            </button>
                            {edit && (
                              <button
                                type="button"
                                title="Delete"
                                onClick={() => setDeletePost(p)}
                                style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer", padding: "2px", display: "flex" }}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      <button
                        draggable={edit && editable(p)}
                        onDragStart={(e) => {
                          if (!edit || !editable(p)) {
                            e.preventDefault();
                            return;
                          }
                          dragging.current = p;
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData(
                            "application/x-planner-post",
                            String(p.id),
                          );
                        }}
                        onDragEnd={() => {
                          dragging.current = null;
                          highlight("");
                        }}
                        className={"postchip " + statusOf(p)}
                        onClick={() => show(p)}
                        title={
                          p.title +
                          " · " +
                          kinds[p.kind] +
                          " · " +
                          clock(p) +
                          " · " +
                          states[statusOf(p)]
                        }
                      >
                        <span
                          className={"status-dot " + statusOf(p)}
                          title={states[statusOf(p)]}
                        >
                          {statusOf(p) === "published" ||
                          statusOf(p) === "simulated" ||
                          statusOf(p) === "submitted"
                            ? "✓"
                            : statusOf(p) === "failed"
                            ? "!"
                            : statusOf(p) === "scheduled"
                            ? "◷"
                            : statusOf(p) === "review" || statusOf(p) === "publishing"
                            ? "⋯"
                            : ""}
                        </span>
                        <div className="inline">
                          <Icon />
                          <span>{clock(p)}</span>
                          {ch && (() => {
                            const folder = w.companies.find((c) => c.id === ch.company)?.name;
                            return folder ? (
                              <span
                                className="truncate"
                                style={{
                                  fontSize: "10.5px",
                                  fontWeight: 700,
                                  padding: "1px 6px",
                                  borderRadius: "999px",
                                  background: "rgba(28, 25, 23, 0.08)",
                                  color: "var(--ink, #1c1917)",
                                  maxWidth: "90px",
                                }}
                              >
                                {folder}
                              </span>
                            ) : null;
                          })()}
                          <Badges p={p} w={w} />
                        </div>
                        <div className="inline">
                          {p.media && (
                            <img
                              draggable={false}
                              loading="lazy"
                              src={mediaUrl(p.media, true)}
                              alt=""
                            />
                          )}
                          <b className="truncate">{p.title}</b>
                        </div>
                        {ch && (
                          <small
                            className="truncate"
                            style={{
                              color: "var(--ink, #1c1917)",
                              opacity: 0.85,
                              fontSize: "11.5px",
                              fontWeight: 600,
                            }}
                          >
                            {ch.name}
                          </small>
                        )}
                      </button>
                      </div>
                    );
                  })}
                  {edit && view === "Week" && (
                    <QuickTimes
                      day={key}
                      onSelect={(time) => compose({ date: key, time })}
                    />
                  )}
                  {list.length > max && (
                    <button
                      className="link more"
                      onClick={() =>
                        setExpandedDays((d) => ({ ...d, [key]: !d[key] }))
                      }
                    >
                      {expandedDays[key]
                        ? "Show less"
                        : `+${list.length - max} more`}
                    </button>
                  )}
                  {list.length > 0 && (
                    <button className="tinycount" onClick={drill}>
                      {list.length}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="feed">
            {edit && view === "Day" && (
              <div className="bar dayactions">
                <button
                  className="outline"
                  onClick={() => compose({ date: focus })}
                >
                  <Plus />
                  Create on {readable(current)}
                </button>
                <QuickTimes
                  day={focus}
                  onSelect={(time) => compose({ date: focus, time })}
                />
              </div>
            )}
            {posts.map((p) => {
              const I = kindIcons[p.kind];
              return (
                <button key={p.id} className="listitem" onClick={() => show(p)}>
                  <div>
                    <b>{clock(p)}</b>
                    <small>{readable(new Date(p.due * 1000))}</small>
                  </div>
                  {p.media ? (
                    <img loading="lazy" src={mediaUrl(p.media, true)} alt="" />
                  ) : (
                    <span className="blankpic">
                      <I />
                    </span>
                  )}
                  <div className="truncate">
                    <b>{p.title}</b>
                    <small className="truncate">
                      {p.caption || p.filename || "No caption"}
                    </small>
                  </div>
                  <span className="inline">
                    <I />
                    {kinds[p.kind]}
                  </span>
                  <Badges p={p} w={w} />
                  <State s={statusOf(p)} />
                  <ChevronRight />
                </button>
              );
            })}
            {!posts.length && (
              <div className="empty">
                <CalendarSearch />
                <b>{loading ? "Loading…" : "No posts found"}</b>
                {(input || nfilters > 0) && (
                  <button onClick={reset}>Clear filters</button>
                )}
              </div>
            )}
            {total > size && (
              <div className="row pad">
                <button disabled={!page} onClick={() => move(page - 1)}>
                  Previous
                </button>
                {page + 1} / {Math.ceil(total / size)}
                <button
                  disabled={(page + 1) * size >= total}
                  onClick={() => move(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
        <div className="bar legend">
          <div className="row">
            {[
              "draft",
              "scheduled",
              "publishing",
              w.live ? "published" : "simulated",
              "failed",
            ].map((s) => (
              <State s={s} key={s} />
            ))}
          </div>
          {edit && !paged && (
            <small className="draghint">
              Drag a draft or scheduled post to change its date.
            </small>
          )}
          <small className="inline">
            <Globe2 />
            {zone}
          </small>
        </div>
      </div>
      {relocate && (
        <MovePost
          {...relocate}
          close={() => setMove(undefined)}
          saved={(due) => {
            setMove(undefined);
            go(iso(new Date(due * 1000)));
            reload((v) => v + 1);
          }}
        />
      )}
      {filtering && (
        <Modal close={() => open(false)} title="Filter posts">
          <form
            className="stack pad"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.from || draft.to) change("List");
              setFilters(draft);
              move(0);
              open(false);
            }}
          >
            <div className="pair">
              <label>
                From
                <DatePicker
                  value={draft.from}
                  onChange={(v) => setDraft({ ...draft, from: v })}
                />
              </label>
              <label>
                To
                <DatePicker
                  align="right"
                  value={draft.to}
                  onChange={(v) => setDraft({ ...draft, to: v })}
                />
              </label>
            </div>
            {(["network", "kind", "status"] as const).map((k, i) => (
              <label key={k}>
                {["Platform", "Post type", "Delivery status"][i]}
                <Select
                  align="left"
                  value={draft[k]}
                  options={[
                    { value: "", label: "All" },
                    ...Object.entries([platforms, kinds, states][i]).map(
                      ([v, name]) => ({ value: v, label: name }),
                    ),
                  ]}
                  onChange={(v) => setDraft({ ...draft, [k]: v })}
                />
              </label>
            ))}
            <div className="bar">
              <button type="button" onClick={() => setDraft(blank)}>
                Reset
              </button>
              <button className="primary">Apply filters</button>
            </div>
          </form>
        </Modal>
      )}
      {statsPost && (
        <Modal
          title="Post Statistics"
          close={() => setStatsPost(null)}
        >
          <div className="stack pad" style={{ gap: "14px" }}>
            <div>
              <strong>{statsPost.title}</strong>
              <div style={{ fontSize: "12px", opacity: 0.7 }}>
                {kinds[statsPost.kind]} · {clock(statsPost)}
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "10px",
              }}
            >
              {[
                { label: "Views", value: liveStats?.views ?? 0 },
                { label: "Reach", value: liveStats?.reach ?? 0 },
                { label: "Saves", value: liveStats?.saves ?? 0 },
                { label: "Likes", value: liveStats?.likes ?? 0 },
                { label: "Comments", value: liveStats?.comments ?? 0 },
                { label: "Shares", value: liveStats?.shares ?? 0 },
              ].map((m) => (
                <div
                  key={m.label}
                  style={{
                    padding: "12px",
                    borderRadius: "12px",
                    border: "1px solid var(--line, #e2ddd5)",
                    background: "var(--soft, #f8f6f2)",
                  }}
                >
                  <small style={{ opacity: 0.7 }}>{m.label}</small>
                  <div style={{ fontSize: "20px", fontWeight: 700, marginTop: "4px" }}>
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
            {statsPost.deliveries.some((d) => d.remote) && (
              <div className="stack" style={{ gap: "8px" }}>
                <small style={{ opacity: 0.7, fontWeight: 600 }}>Published Links & IDs</small>
                {statsPost.deliveries
                  .filter((d) => d.remote)
                  .map((d) => {
                    const acc = w.accounts.find((a) => a.id === d.account);
                    const url = getRemoteUrl(acc?.network, d.remote, statsPost.kind);
                    const remoteId = getRemoteId(d.remote);
                    return (
                      <div
                        key={d.id}
                        style={{
                          padding: "10px 12px",
                          borderRadius: "10px",
                          border: "1px solid var(--line, #e2ddd5)",
                          background: "var(--soft, #f8f6f2)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "8px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "13px", fontWeight: 600 }}>
                            {acc ? `${acc.name} (${acc.network})` : `Account #${d.account}`}
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            {url && (
                              <>
                                <button
                                  type="button"
                                  className="ghost"
                                  style={{ padding: "4px 8px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                  onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
                                >
                                  <ExternalLink size={12} /> Open
                                </button>
                                <button
                                  type="button"
                                  className="ghost"
                                  style={{ padding: "4px 8px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                  onClick={() => copyValue(url, "Post URL")}
                                >
                                  <Copy size={12} /> Copy URL
                                </button>
                              </>
                            )}
                            {remoteId && (
                              <button
                                type="button"
                                className="ghost"
                                style={{ padding: "4px 8px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                onClick={() => copyValue(remoteId, "Post ID")}
                              >
                                <Copy size={12} /> Copy ID
                              </button>
                            )}
                          </div>
                        </div>
                        {url && (
                          <div style={{ fontSize: "11px", opacity: 0.75, wordBreak: "break-all" }}>
                            URL: {url}
                          </div>
                        )}
                        {remoteId && (
                          <div style={{ fontSize: "11px", opacity: 0.75, wordBreak: "break-all" }}>
                            ID: {remoteId}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </Modal>
      )}
      {entry && (
        <Composer
          entry={
            entry.view
              ? {
                  ...entry,
                  post:
                    posts.find((p) => p.id === entry.post?.id) || entry.post,
                }
              : entry
          }
          scope={scope}
          close={() => compose(undefined)}
          saved={saved}
        />
      )}
      <ConfirmModal
        open={!!deletePost}
        title="Delete Post"
        message={deletePost ? `Delete "${deletePost.title}"? This cannot be undone.` : ""}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeletePost(null)}
        onConfirm={async () => {
          if (!deletePost) return;
          const { id, revision } = deletePost;
          setDeletePost(null);
          try {
            await api("/posts/" + id + "?revision=" + revision, "DELETE");
            reload((v) => v + 1);
            notify("Post deleted");
          } catch (err) {
            notify((err as Error).message);
          }
        }}
      />
    </>
  );
}
