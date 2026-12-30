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
  Users,
  Bookmark,
  Heart,
  MessageCircle,
  Share2,
  Copy,
  Trash2,
  ExternalLink,
} from "lucide-react";
import type { Post, Scope, Workspace, Network } from "../types";
import { MovePost, QuickTimes, timestamp, zone } from "../modules/social/Schedule";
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
    if (network === "x" || network === "threads") {
      return `https://www.threads.net/post/${remote}`;
    }
    if (network === "linkedin") return `https://www.linkedin.com/feed/update/${remote}`;
    if (network === "pinterest") return `https://www.pinterest.com/pin/${remote}`;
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
  const [hoveredPost, setHoveredPost] = useState<string | null>(null);
  const [statsPost, setStatsPost] = useState<Post | null>(null);
  const [liveStats, setLiveStats] = useState<{
    views: number;
    reach: number;
    saves: number;
    likes: number;
    comments: number;
    shares: number;
    accounts?: Array<{
      account_id: number;
      account_name: string;
      network: Network;
      remote: string;
      views: number;
      reach: number;
      saves: number;
      likes: number;
      comments: number;
      shares: number;
    }>;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  useEffect(() => {
    if (!statsPost) {
      setLiveStats(null);
      setStatsLoading(false);
      return;
    }
    let cancelled = false;
    setStatsLoading(true);
    api<{
      views: number;
      reach: number;
      saves: number;
      likes: number;
      comments: number;
      shares: number;
      accounts?: Array<{
        account_id: number;
        account_name: string;
        network: Network;
        remote: string;
        views: number;
        reach: number;
        saves: number;
        likes: number;
        comments: number;
        shares: number;
      }>;
    }>(`/posts/${statsPost.id}/stats`)
      .then((res) => {
        if (!cancelled) setLiveStats(res);
      })
      .catch(() => {
        if (!cancelled) setLiveStats(null);
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false);
      });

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
  const [deletePost, setDeletePost] = useState<{ post: Post; mode: "local" | "remote" } | null>(null);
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
  const gridRef = useRef<HTMLDivElement>(null);
  const todayKey = today();
  const isPastDay = (key: string) => key < todayKey;
  const isPastHour = (key: string, hour: number) =>
    key < todayKey || (key === todayKey && hour < new Date().getHours());
  const slotTimeFor = (key: string, hour: number) => {
    const hh = String(hour).padStart(2, "0");
    if (key === todayKey && hour === new Date().getHours()) {
      return new Date().toTimeString().slice(0, 5);
    }
    return `${hh}:00`;
  };
  const formatHour = (h: number) => {
    const period = h >= 12 ? "PM" : "AM";
    const hr = h % 12 || 12;
    return `${hr}:00 ${period}`;
  };
  const moveToSlot = async (post: Post, day: string, hour?: number) => {
    if (!editable(post)) {
      notify("Published posts cannot be moved");
      return;
    }
    if (isPastDay(day) || (hour !== undefined && isPastHour(day, hour))) {
      notify("Cannot move post to a past date or time");
      return;
    }
    if (hour === undefined) {
      setMove({ post, day });
      return;
    }
    try {
      let due = timestamp(day, slotTimeFor(day, hour));
      const nowSec = Math.floor(Date.now() / 1000);
      if (due <= nowSec) {
        if (day === todayKey && hour === new Date().getHours()) {
          due = nowSec + 60;
        } else {
          notify("Choose a future date and time");
          return;
        }
      }
      await api("/posts/" + post.id + "/move", "PUT", {
        due,
        revision: post.revision,
      });
      notify(
        `Rescheduled to ${readable(asDate(day))} at ${new Date(
          due * 1000,
        ).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`,
      );
      reload((v) => v + 1);
    } catch (err) {
      notify((err as Error).message || "Could not reschedule post");
      setMove({ post, day });
    }
  };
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
  const paged = view === "List";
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
  useEffect(() => {
    if ((view === "Week" || view === "Day") && gridRef.current) {
      const targetHour = Math.max(0, new Date().getHours() - 2);
      gridRef.current.scrollTop = targetHour * 64;
    }
  }, [view]);
  const byDay = useMemo(() => {
    const map: Record<string, Post[]> = {};
    for (const p of posts) {
      const ds = p.deliveries || [];
      if (ds.length > 1) {
        for (const d of ds) {
          const acc = w.accounts.find((a) => a.id === d.account);
          if (scope.account && d.account !== scope.account) continue;
          if (scope.company && (!acc || acc.company !== scope.company)) continue;
          if (filters.network && acc?.network !== filters.network) continue;
          if (filters.status && d.status !== filters.status) continue;
          (map[dayKey(p)] ??= []).push({ ...p, deliveries: [d] });
        }
      } else {
        (map[dayKey(p)] ??= []).push(p);
      }
    }
    return map;
  }, [posts, scope.account, scope.company, filters.network, filters.status, w.accounts]);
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
  const renderPostCard = (p: Post, showCaption = false) => {
    const Icon = kindIcons[p.kind];
    const ch = w.accounts.find((a) => a.id === p.deliveries[0]?.account);
    const folder = ch ? w.companies.find((c) => c.id === ch.company)?.name : "";
    const st = statusOf(p);
    const cardKey = p.deliveries[0] ? `${p.id}-${p.deliveries[0].id}` : String(p.id);
    return (
      <div
        key={cardKey}
        style={{ position: "relative" }}
        onMouseEnter={() => setHoveredPost(cardKey)}
        onMouseLeave={() => setHoveredPost(null)}
      >
        {hoveredPost === cardKey && (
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
                  date: isPastDay(iso(new Date(p.due * 1000))) ? todayKey : iso(new Date(p.due * 1000)),
                  time: new Date(p.due * 1000).toTimeString().slice(0, 5),
                  post: p,
                  copy: true,
                })
              }
              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: "2px", display: "flex" }}
            >
              <Copy size={13} />
            </button>
            {edit && (() => {
              const isRemotePosted = p.deliveries.some((d) => Boolean(d.remote));
              return (
                <>
                  <button
                    type="button"
                    title={
                      isRemotePosted
                        ? "Remove from calendar only (keep on social media)"
                        : "Delete"
                    }
                    onClick={() => setDeletePost({ post: p, mode: "local" })}
                    style={{
                      background: isRemotePosted ? "#f5f5f4" : "none",
                      border: isRemotePosted ? "1px solid #d6d3d1" : "none",
                      borderRadius: isRemotePosted ? "999px" : undefined,
                      color: isRemotePosted ? "#57534e" : "#f87171",
                      cursor: "pointer",
                      padding: isRemotePosted ? "2px 6px" : "2px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "3px",
                    }}
                  >
                    {isRemotePosted && <CalendarDays size={10} />}
                    <Trash2 size={12} />
                  </button>
                  {isRemotePosted && (
                    <button
                      type="button"
                      title="Delete from social platform & calendar"
                      onClick={() => setDeletePost({ post: p, mode: "remote" })}
                      style={{
                        background: "#fee2e2",
                        border: "1px solid #fca5a5",
                        borderRadius: "999px",
                        color: "#dc2626",
                        cursor: "pointer",
                        padding: "2px 6px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "3px",
                        fontSize: "10px",
                        fontWeight: 700,
                      }}
                    >
                      <Trash2 size={12} />
                      <Globe2 size={10} />
                    </button>
                  )}
                </>
              );
            })()}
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
            e.dataTransfer.setData("application/x-planner-post", String(p.id));
          }}
          onDragEnd={() => {
            dragging.current = null;
            highlight("");
          }}
          className={"postchip " + st}
          onClick={() => show(p)}
          title={
            p.title +
            " · " +
            kinds[p.kind] +
            " · " +
            clock(p) +
            " · " +
            states[st] +
            (!editable(p) ? " (Locked)" : "")
          }
        >
          <span className={"status-dot " + st} title={states[st]}>
            {st === "published" || st === "simulated" || st === "submitted"
              ? "✓"
              : st === "failed"
              ? "!"
              : st === "scheduled"
              ? "◷"
              : st === "review" || st === "publishing"
              ? "⋯"
              : ""}
          </span>
          <div className="inline">
            <Icon />
            <span>{clock(p)}</span>
            {folder ? (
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
            ) : null}
            <Badges p={p} w={w} />
          </div>
          <div className="inline">
            {(p.thumbnail || p.media) && (
              <img
                draggable={false}
                loading="lazy"
                src={p.thumbnail || mediaUrl(p.media!, true)}
                alt=""
              />
            )}
            <b className="truncate">{p.title}</b>
          </div>
          {showCaption && p.caption && (
            <small
              className="truncate"
              style={{ opacity: 0.72, fontSize: "11.5px", display: "block" }}
            >
              {p.caption}
            </small>
          )}
          {(p.author || ch) && (
            <small
              className="truncate"
              style={{
                color: "var(--ink, #1c1917)",
                opacity: 0.85,
                fontSize: "11.5px",
                fontWeight: 600,
              }}
            >
              {p.author || ch?.name || ""}
            </small>
          )}
          {(() => {
            const errMsg = p.deliveries.find((d) => d.error)?.error;
            return errMsg ? (
              <small
                className="truncate"
                title={errMsg}
                style={{
                  color: "#b91c1c",
                  fontSize: "11px",
                  fontWeight: 500,
                  display: "block",
                }}
              >
                {errMsg}
              </small>
            ) : null;
          })()}
        </button>
      </div>
    );
  };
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
        {view === "Month" ? (
          <div
            className="month"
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
                max = 2,
                past = isPastDay(key);
              const drill = () => {
                go(key);
                switchView("Day");
              };
              return (
                <div
                  key={key}
                  className={
                    "cell " +
                    (d.getMonth() !== current.getMonth() ? "outside " : "") +
                    (past ? "past " : "") +
                    (key === todayKey ? "now " : "") +
                    (key === focus ? "focus " : "") +
                    (over === key ? "drop-target" : "")
                  }
                  onDragOver={(e) => {
                    if (dragging.current && !past && editable(dragging.current)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      highlight(key);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                      highlight("");
                  }}
                  onDrop={(e) => {
                    const post = dragging.current;
                    if (!post) return;
                    e.preventDefault();
                    dragging.current = null;
                    highlight("");
                    void moveToSlot(post, key);
                  }}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      if (edit && !past && window.innerWidth > 760)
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
                    {edit && !past && (
                      <button
                        className="icon add-day"
                        aria-label={"Create on " + key}
                        onClick={() => compose({ date: key })}
                      >
                        <Plus />
                      </button>
                    )}
                  </div>
                  {(expandedDays[key] ? list : list.slice(0, max)).map((p) =>
                    renderPostCard(p),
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
        ) : view === "Week" ? (
          <div className="weekgrid" ref={gridRef}>
            <div className="week-inner">
              <div className="week-head corner">Time</div>
              {days.map((d) => {
                const key = iso(d);
                const countDay = (byDay[key] || []).length;
                return (
                  <button
                    key={key}
                    type="button"
                    className={"week-head " + (key === todayKey ? "now" : "")}
                    onClick={() => {
                      go(key);
                      switchView("Day");
                    }}
                  >
                    <span>
                      {d.toLocaleDateString("en-US", { weekday: "short" })}{" "}
                      {d.getDate()}
                    </span>
                    {countDay > 0 && (
                      <small style={{ opacity: 0.75 }}>{countDay}</small>
                    )}
                  </button>
                );
              })}
              {Array.from({ length: 24 }, (_, hour) => {
                const nowDate = new Date();
                const isCurrentHour =
                  days.some((d) => iso(d) === todayKey) &&
                  nowDate.getHours() === hour;
                return (
                  <div key={hour} style={{ display: "contents" }}>
                    <div className="week-time" style={{ position: "relative" }}>
                      {formatHour(hour)}
                      {isCurrentHour && (
                        <span className="now-pill">
                          {nowDate.toLocaleTimeString("en-US", {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>
                    {days.map((d) => {
                      const key = iso(d);
                      const slotKey = `${key}-${hour}`;
                      const pastSlot = isPastHour(key, hour);
                      const slotPosts = (byDay[key] || []).filter(
                        (p) => new Date(p.due * 1000).getHours() === hour,
                      );
                      return (
                        <div
                          key={slotKey}
                          className={
                            "week-slot " +
                            (pastSlot ? "past-slot " : "") +
                            (over === slotKey ? "drop-target" : "")
                          }
                          onDragOver={(e) => {
                            if (
                              dragging.current &&
                              !pastSlot &&
                              editable(dragging.current)
                            ) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                              highlight(slotKey);
                            }
                          }}
                          onDragLeave={(e) => {
                            if (
                              !e.currentTarget.contains(
                                e.relatedTarget as Node | null,
                              )
                            )
                              highlight("");
                          }}
                          onDrop={(e) => {
                            const post = dragging.current;
                            if (!post) return;
                            e.preventDefault();
                            dragging.current = null;
                            highlight("");
                            void moveToSlot(post, key, hour);
                          }}
                        >
                          {isCurrentHour && key === todayKey && (
                            <div
                              className="now-line"
                              style={{
                                top: `${(nowDate.getMinutes() / 60) * 100}%`,
                              }}
                            />
                          )}
                          {edit && !pastSlot && (
                            <button
                              type="button"
                              className="slot-add"
                              title={`Create on ${key} at ${slotTimeFor(key, hour)}`}
                              aria-label={`Create on ${key} at ${slotTimeFor(key, hour)}`}
                              onClick={() =>
                                compose({
                                  date: key,
                                  time: slotTimeFor(key, hour),
                                })
                              }
                            >
                              <Plus size={13} />
                            </button>
                          )}
                          {slotPosts.map((p) => renderPostCard(p))}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        ) : view === "Day" ? (
          <div>
            {edit && !isPastDay(focus) && (
              <div className="bar dayactions" style={{ padding: "12px 16px" }}>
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
            <div className="daygrid" ref={gridRef}>
              {Array.from({ length: 24 }, (_, hour) => {
                const slotKey = `${focus}-${hour}`;
                const pastSlot = isPastHour(focus, hour);
                const nowDate = new Date();
                const isCurrentHour =
                  focus === todayKey && nowDate.getHours() === hour;
                const slotPosts = (byDay[focus] || []).filter(
                  (p) => new Date(p.due * 1000).getHours() === hour,
                );
                return (
                  <div
                    key={hour}
                    className={
                      "day-slot " +
                      (pastSlot ? "past-slot " : "") +
                      (over === slotKey ? "drop-target" : "")
                    }
                    onDragOver={(e) => {
                      if (
                        dragging.current &&
                        !pastSlot &&
                        editable(dragging.current)
                      ) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        highlight(slotKey);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (
                        !e.currentTarget.contains(
                          e.relatedTarget as Node | null,
                        )
                      )
                        highlight("");
                    }}
                    onDrop={(e) => {
                      const post = dragging.current;
                      if (!post) return;
                      e.preventDefault();
                      dragging.current = null;
                      highlight("");
                      void moveToSlot(post, focus, hour);
                    }}
                  >
                    <div className="day-time">
                      {formatHour(hour)}
                      {isCurrentHour && (
                        <div style={{ marginTop: "4px" }}>
                          <span className="now-pill" style={{ position: "static" }}>
                            {nowDate.toLocaleTimeString("en-US", {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="day-items">
                      {isCurrentHour && (
                        <div
                          className="now-line"
                          style={{
                            top: `${(nowDate.getMinutes() / 60) * 100}%`,
                          }}
                        />
                      )}
                      {slotPosts.map((p) => renderPostCard(p, true))}
                      {edit && !pastSlot && (
                        <button
                          type="button"
                          className="slot-add"
                          title={`Create on ${focus} at ${slotTimeFor(focus, hour)}`}
                          aria-label={`Create on ${focus} at ${slotTimeFor(focus, hour)}`}
                          onClick={() =>
                            compose({
                              date: focus,
                              time: slotTimeFor(focus, hour),
                            })
                          }
                        >
                          <Plus size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="feed">
            {posts.map((p) => {
              const I = kindIcons[p.kind];
              return (
                <button key={p.id} className="listitem" onClick={() => show(p)}>
                  <div>
                    <b>{clock(p)}</b>
                    <small>{readable(new Date(p.due * 1000))}</small>
                  </div>
                  {(p.thumbnail || p.media) ? (
                    <img loading="lazy" src={p.thumbnail || mediaUrl(p.media!, true)} alt="" />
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
            {(() => {
              const renderMetricGrid = (s?: {
                views: number;
                reach: number;
                saves: number;
                likes: number;
                comments: number;
                shares: number;
              } | null) => (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: "10px",
                  }}
                >
                  {[
                    { label: "Views", value: s?.views ?? 0, icon: Eye, color: "#0284c7", bg: "#e0f2fe" },
                    { label: "Reach", value: s?.reach ?? 0, icon: Users, color: "#7c3aed", bg: "#ede9fe" },
                    { label: "Saves", value: s?.saves ?? 0, icon: Bookmark, color: "#d97706", bg: "#fef3c7" },
                    { label: "Likes", value: s?.likes ?? 0, icon: Heart, color: "#e11d48", bg: "#ffe4e6" },
                    { label: "Comments", value: s?.comments ?? 0, icon: MessageCircle, color: "#059669", bg: "#d1fae5" },
                    { label: "Shares", value: s?.shares ?? 0, icon: Share2, color: "#4f46e5", bg: "#e0e7ff" },
                  ].map((m) => {
                    const MetricIcon = m.icon;
                    return (
                      <div
                        key={m.label}
                        style={{
                          padding: "12px 14px",
                          borderRadius: "12px",
                          border: "1px solid var(--line, #e2ddd5)",
                          background: "var(--card, #ffffff)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                          <small style={{ opacity: 0.72, fontWeight: 600 }}>{m.label}</small>
                          <span
                            style={{
                              width: "24px",
                              height: "24px",
                              borderRadius: "7px",
                              background: m.bg,
                              color: m.color,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            <MetricIcon size={13} />
                          </span>
                        </div>
                        <div style={{ fontSize: "22px", fontWeight: 700, color: "var(--ink, #1c1917)", minHeight: "28px", display: "flex", alignItems: "center" }}>
                          {statsLoading && !s ? (
                            <span
                              className="skeleton"
                              style={{ display: "inline-block", width: "42px", height: "22px", borderRadius: "6px" }}
                            />
                          ) : (
                            m.value.toLocaleString()
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );

              const loadedList =
                liveStats?.accounts && liveStats.accounts.length > 0
                  ? statsPost.deliveries.length
                    ? liveStats.accounts.filter((acc) =>
                        statsPost.deliveries.some((d) => d.account === acc.account_id),
                      )
                    : liveStats.accounts
                  : null;

              const placeholderList = statsPost.deliveries
                .map((d) => {
                  const acc = w.accounts.find((a) => a.id === d.account);
                  if (!acc) return null;
                  return {
                    account_id: acc.id,
                    account_name: acc.name,
                    network: acc.network,
                    remote: d.remote,
                  };
                })
                .filter(Boolean) as Array<{
                account_id: number;
                account_name: string;
                network: Network;
                remote: string;
              }>;

              const list = loadedList && loadedList.length > 0 ? loadedList : placeholderList;

              if (list.length > 0) {
                return (
                  <div className="stack" style={{ gap: "12px" }}>
                    {list.map((acc) => (
                      <div
                        key={`${acc.account_id}-${acc.remote}`}
                        style={{
                          padding: "12px",
                          borderRadius: "14px",
                          border: "1px solid var(--line, #e2ddd5)",
                          background: "var(--soft, #f8f6f2)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                          <span className="inline" style={{ fontWeight: 700, fontSize: "13px" }}>
                            <Net n={acc.network} />
                            <span>{acc.account_name}</span>
                          </span>
                          <small style={{ opacity: 0.65, textTransform: "capitalize" }}>
                            {acc.network === "x" ? "Threads" : acc.network}
                          </small>
                        </div>
                        {renderMetricGrid(loadedList && loadedList.length > 0 ? (acc as typeof loadedList[number]) : null)}
                      </div>
                    ))}
                  </div>
                );
              }
              return renderMetricGrid(liveStats);
            })()}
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
      {deletePost && (() => {
        const target = deletePost.post;
        const mode = deletePost.mode;
        const deliv = target.deliveries[0];
        const acc = deliv ? w.accounts.find((a) => a.id === deliv.account) : undefined;
        const isLive = target.deliveries.some((d) => Boolean(d.remote));
        const deleteRemote = isLive && mode === "remote";
        const KindIcon = kindIcons[target.kind];
        return (
          <Modal
            title={deleteRemote ? "Delete from Platform & Calendar" : "Remove from Calendar"}
            close={() => setDeletePost(null)}
          >
            <div className="stack pad" style={{ gap: "14px" }}>
              {/* Post + Platform Summary Card */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "12px",
                  borderRadius: "12px",
                  border: "1px solid var(--line, #e2ddd5)",
                  background: "var(--soft, #f8f6f2)",
                }}
              >
                {target.thumbnail || target.media ? (
                  <img
                    src={target.thumbnail || mediaUrl(target.media!, true)}
                    alt=""
                    style={{
                      width: "46px",
                      height: "46px",
                      borderRadius: "9px",
                      objectFit: "cover",
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: "46px",
                      height: "46px",
                      borderRadius: "9px",
                      background: "rgba(28, 25, 23, 0.06)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <KindIcon size={18} />
                  </div>
                )}

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="truncate" style={{ fontWeight: 700, fontSize: "14px" }}>
                    {target.title}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      fontSize: "12px",
                      opacity: 0.75,
                      marginTop: "3px",
                      flexWrap: "wrap",
                    }}
                  >
                    {acc && (
                      <span
                        className="inline"
                        style={{
                          fontWeight: 600,
                          color: "var(--ink, #1c1917)",
                          opacity: 1,
                        }}
                      >
                        <Net n={acc.network} />
                        <span>{acc.name}</span>
                      </span>
                    )}
                    {acc && <span>·</span>}
                    <span>{kinds[target.kind]}</span>
                    <span>·</span>
                    <span>{clock(target)}</span>
                  </div>
                </div>

                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "4px 10px",
                    borderRadius: "999px",
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    background: deleteRemote ? "#fee2e2" : "#fef3c7",
                    color: deleteRemote ? "#b91c1c" : "#92400e",
                    border: deleteRemote ? "1px solid #fca5a5" : "1px solid #fcd34d",
                  }}
                >
                  {deleteRemote ? <Globe2 size={12} /> : <CalendarDays size={12} />}
                  {deleteRemote ? "Live + Calendar" : "Calendar only"}
                </span>
              </div>

              {isLive && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: deleteRemote ? "#fef2f2" : "#f0fdf4",
                    border: deleteRemote ? "1px solid #fecaca" : "1px solid #bbf7d0",
                    color: deleteRemote ? "#991b1b" : "#166534",
                    fontSize: "12.5px",
                    fontWeight: 600,
                  }}
                >
                  {acc && <Net n={acc.network} />}
                  <span>
                    {deleteRemote
                      ? `Warning: This will permanently delete the post from ${acc ? acc.name : "the social platform"} and your calendar.`
                      : `Safe removal: The post will stay live on ${acc ? acc.name : "social media"} and only be removed from your calendar.`}
                  </span>
                </div>
              )}

              {!isLive && (
                <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.5, opacity: 0.85 }}>
                  {`Delete "${target.title}"? This action cannot be undone.`}
                </p>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" }}>
                <button
                  type="button"
                  className="outline"
                  onClick={() => setDeletePost(null)}
                  style={{ padding: "8px 16px", borderRadius: "10px", fontSize: "13px" }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const { id, revision, deliveries } = target;
                    const singleDeliv = deliveries.length === 1 ? deliveries[0].id : undefined;
                    setDeletePost(null);
                    set((list) =>
                      singleDeliv
                        ? list
                            .map((item) =>
                              item.id === id
                                ? {
                                    ...item,
                                    revision: item.revision + 1,
                                    deliveries: item.deliveries.filter((d) => d.id !== singleDeliv),
                                  }
                                : item,
                            )
                            .filter((item) => item.deliveries.length > 0)
                        : list.filter((item) => item.id !== id),
                    );
                    try {
                      const qs =
                        `?revision=${revision}&remote_delete=${deleteRemote ? 1 : 0}` +
                        (singleDeliv ? `&delivery_id=${singleDeliv}` : "");
                      const res = await api<{
                        deleted: boolean;
                        remote_results?: Array<{ network: string; status: string; detail?: string }>;
                      }>("/posts/" + id + qs, "DELETE");
                      const rr = res?.remote_results || [];
                      const deletedRemote = rr.some((x) => x.status === "deleted");
                      const unsupported = rr.find((x) => x.status === "unsupported");
                      if (!deleteRemote) {
                        notify("Removed from calendar");
                      } else if (deletedRemote && !unsupported) {
                        notify("Post deleted from platform and calendar");
                      } else if (unsupported?.detail) {
                        notify(`Removed from calendar (${unsupported.detail})`);
                      } else {
                        notify("Post deleted");
                      }
                    } catch (err) {
                      reload((v) => v + 1);
                      notify((err as Error).message);
                    }
                  }}
                  style={{
                    padding: "8px 18px",
                    borderRadius: "10px",
                    border: "none",
                    background: deleteRemote ? "#dc2626" : "#b45309",
                    color: "#ffffff",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  {deleteRemote ? <Globe2 size={14} /> : <CalendarDays size={14} />}
                  {deleteRemote ? "Delete from Platform & Calendar" : "Remove from Calendar"}
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </>
  );
}
