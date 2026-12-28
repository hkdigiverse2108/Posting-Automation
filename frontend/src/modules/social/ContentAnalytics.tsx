import { useEffect, useState, useMemo } from "react";
import {
  Layers3,
  Folder,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  BarChart3,
  ExternalLink,
  X,
  Eye,
  Users,
  Bookmark,
  Heart,
  MessageCircle,
  Share2,
} from "lucide-react";
import { api } from "../../services/api";
import {
  Net,
  platforms,
  kinds,
  kindIcons,
  states,
  mediaUrl,
  useHub,
} from "./ui";
import type { Post, Network, Kind, Scope } from "../../types";

type DateRange = "all" | "7d" | "30d" | "month";

function isPublishedStatus(status: string) {
  return status === "published" || status === "submitted" || status === "simulated";
}

function getPostStatusForAccounts(p: Post, allowedAccountIds: Set<number> | null) {
  const deliveries = allowedAccountIds
    ? p.deliveries.filter((d) => allowedAccountIds.has(d.account))
    : p.deliveries;
  if (!deliveries.length) return "draft";
  const statuses = deliveries.map((d) => d.status);
  if (statuses.every((s) => s === "draft")) return "draft";
  if (statuses.some((s) => s === "failed")) return "failed";
  if (statuses.some((s) => s === "scheduled" || s === "publishing")) return "scheduled";
  return "published";
}

function formatDate(ts: number) {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(ts: number) {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  return d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ContentAnalytics({
  scope,
  setScope,
}: {
  scope: Scope;
  setScope: (s: Scope) => void;
}) {
  const { w } = useHub();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [range, setRange] = useState<DateRange>("all");
  const [postSearch, setPostSearch] = useState("");
  const [postStatusFilter, setPostStatusFilter] = useState<
    "all" | "published" | "scheduled" | "draft" | "failed"
  >("all");
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [postStatsMap, setPostStatsMap] = useState<
    Record<
      number,
      { views: number; reach: number; saves: number; likes: number; comments: number; shares: number }
    >
  >({});
  const [statsLoading, setStatsLoading] = useState(false);

  const loadPosts = () => {
    setLoading(true);
    setError("");
    api("/posts?limit=500")
      .then((res) => setPosts(Array.isArray(res) ? res : res.items || []))
      .catch((e) => {
        setPosts([]);
        setError((e as Error).message || "Failed to load analytics");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadPosts();
  }, []);

  const rangedPosts = useMemo(() => {
    if (range === "all") return posts;
    const nowSec = Math.floor(Date.now() / 1000);
    let cutoff = 0;
    if (range === "7d") cutoff = nowSec - 7 * 86400;
    else if (range === "30d") cutoff = nowSec - 30 * 86400;
    else if (range === "month") {
      const now = new Date();
      cutoff = Math.floor(new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000);
    }
    return posts.filter((p) => (p.due || 0) >= cutoff);
  }, [posts, range]);

  const scopedAccounts = useMemo(() => {
    if (scope.account) {
      return w.accounts.filter((a) => a.id === scope.account);
    }
    if (scope.company) {
      return w.accounts.filter((a) => a.company === scope.company);
    }
    return w.accounts;
  }, [scope, w.accounts]);

  const scopedAccountIds = useMemo(() => {
    if (!scope.account && !scope.company) return null;
    return new Set(scopedAccounts.map((a) => a.id));
  }, [scope, scopedAccounts]);

  const scopedPosts = useMemo(() => {
    if (!scopedAccountIds) return rangedPosts;
    return rangedPosts.filter((p) =>
      p.deliveries.some((d) => scopedAccountIds.has(d.account)),
    );
  }, [rangedPosts, scopedAccountIds]);

  const stats = useMemo(() => {
    const counts = {
      total: scopedPosts.length,
      scheduled: 0,
      published: 0,
      draft: 0,
      failed: 0,
      deliveries: 0,
    };
    const byNetwork: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    const byAccount: Record<
      number,
      { total: number; published: number; scheduled: number; failed: number; draft: number }
    > = {};

    for (const acc of scopedAccounts) {
      byAccount[acc.id] = { total: 0, published: 0, scheduled: 0, failed: 0, draft: 0 };
    }

    for (const p of scopedPosts) {
      byKind[p.kind] = (byKind[p.kind] || 0) + 1;
      const st = getPostStatusForAccounts(p, scopedAccountIds);
      if (st === "draft") counts.draft++;
      else if (st === "failed") counts.failed++;
      else if (st === "scheduled") counts.scheduled++;
      else counts.published++;

      for (const d of p.deliveries) {
        if (scopedAccountIds && !scopedAccountIds.has(d.account)) continue;
        counts.deliveries++;
        const acc = w.accounts.find((a) => a.id === d.account);
        if (acc) {
          byNetwork[acc.network] = (byNetwork[acc.network] || 0) + 1;
        }
        if (byAccount[d.account]) {
          byAccount[d.account].total++;
          if (isPublishedStatus(d.status)) byAccount[d.account].published++;
          else if (d.status === "failed") byAccount[d.account].failed++;
          else if (d.status === "scheduled" || d.status === "publishing")
            byAccount[d.account].scheduled++;
          else byAccount[d.account].draft++;
        }
      }
    }

    const attempted = counts.published + counts.failed;
    const successRate = attempted > 0 ? Math.round((counts.published / attempted) * 100) : 100;

    return { counts, byNetwork, byKind, byAccount, successRate };
  }, [scopedPosts, scopedAccounts, scopedAccountIds, w.accounts]);

  const activeTitle = useMemo(() => {
    if (scope.account) {
      const acc = w.accounts.find((a) => a.id === scope.account);
      const comp = acc ? w.companies.find((c) => c.id === acc.company) : undefined;
      return {
        title: acc ? acc.name : "Account",
        subtitle: acc
          ? `${platforms[acc.network]}${comp ? ` · ${comp.name}` : ""}`
          : "Channel analytics",
        account: acc,
      };
    }
    if (scope.company) {
      const comp = w.companies.find((c) => c.id === scope.company);
      return {
        title: comp ? comp.name : "Group",
        subtitle: `Group analytics · ${scopedAccounts.length} channel${
          scopedAccounts.length === 1 ? "" : "s"
        }`,
      };
    }
    return {
      title: "All Accounts",
      subtitle: `${w.companies.length} groups · ${w.accounts.length} connected channels`,
    };
  }, [scope, w.companies, w.accounts, scopedAccounts.length]);

  const filteredRecentPosts = useMemo(() => {
    const q = postSearch.trim().toLowerCase();
    return [...scopedPosts]
      .filter((p) => {
        if (postStatusFilter !== "all") {
          const st = getPostStatusForAccounts(p, scopedAccountIds);
          if (st !== postStatusFilter) return false;
        }
        if (q) {
          const title = (p.title || "").toLowerCase();
          const caption = (p.caption || "").toLowerCase();
          if (!title.includes(q) && !caption.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.due || 0) - (a.due || 0));
  }, [scopedPosts, scopedAccountIds, postSearch, postStatusFilter]);

  const recentPosts = useMemo(() => {
    return showAllPosts ? filteredRecentPosts : filteredRecentPosts.slice(0, 15);
  }, [filteredRecentPosts, showAllPosts]);

  // Fetch real-time engagement stats for published posts in current scope
  useEffect(() => {
    const publishedIds = scopedPosts
      .filter((p) => p.deliveries.some((d) => d.remote && isPublishedStatus(d.status)))
      .slice(0, 40)
      .map((p) => p.id);
    if (publishedIds.length === 0) return;

    let cancelled = false;
    setStatsLoading(true);
    api<{
      stats: Record<
        string,
        { views: number; reach: number; saves: number; likes: number; comments: number; shares: number }
      >;
    }>("/posts/stats/batch", "POST", { post_ids: publishedIds })
      .then((res) => {
        if (cancelled) return;
        const next: Record<
          number,
          { views: number; reach: number; saves: number; likes: number; comments: number; shares: number }
        > = {};
        for (const [k, v] of Object.entries(res?.stats || {})) {
          next[Number(k)] = v;
        }
        setPostStatsMap((prev) => ({ ...prev, ...next }));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setStatsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [scopedPosts]);

  const engagementTotals = useMemo(() => {
    const tot = { views: 0, reach: 0, saves: 0, likes: 0, comments: 0, shares: 0 };
    for (const p of scopedPosts) {
      const s = postStatsMap[p.id];
      if (!s) continue;
      tot.views += s.views || 0;
      tot.reach += s.reach || 0;
      tot.saves += s.saves || 0;
      tot.likes += s.likes || 0;
      tot.comments += s.comments || 0;
      tot.shares += s.shares || 0;
    }
    return tot;
  }, [scopedPosts, postStatsMap]);

  const isFiltered = Boolean(scope.company || scope.account);

  return (
    <div className="page" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div
        className="head"
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>Content Analytics</h1>
          <small style={{ opacity: 0.72 }}>
            Group-wise, channel-wise, and overall content performance
          </small>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <div
            style={{
              display: "inline-flex",
              padding: "3px",
              borderRadius: "10px",
              border: "1px solid var(--line, #e2ddd5)",
              background: "var(--card, #ffffff)",
              gap: "2px",
            }}
          >
            {(
              [
                { id: "all", label: "All Time" },
                { id: "7d", label: "7 Days" },
                { id: "30d", label: "30 Days" },
                { id: "month", label: "This Month" },
              ] as Array<{ id: DateRange; label: string }>
            ).map((r) => {
              const active = range === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  style={{
                    border: "none",
                    borderRadius: "8px",
                    padding: "6px 11px",
                    fontSize: "12.5px",
                    fontWeight: active ? 700 : 500,
                    cursor: "pointer",
                    background: active ? "var(--ink, #1c1917)" : "transparent",
                    color: active ? "#ffffff" : "var(--ink, #1c1917)",
                    transition: "all 0.15s ease",
                  }}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="outline"
            onClick={loadPosts}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "10px",
              fontSize: "12.5px",
            }}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <p className="err" role="alert">
          {error}{" "}
          <button type="button" onClick={loadPosts}>
            Retry
          </button>
        </p>
      )}

      {/* Active Scope Banner */}
      <div
        style={{
          padding: "16px 18px",
          borderRadius: "16px",
          border: "1px solid var(--line, #e2ddd5)",
          background: "var(--card, #ffffff)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          {activeTitle.account ? (
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "12px",
                background: "var(--bg, #faf8f5)",
                border: "1px solid var(--line, #e2ddd5)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Net n={activeTitle.account.network} />
            </div>
          ) : (
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "12px",
                background: "#fef7e6",
                border: "1px solid #f0d799",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#9a6c16",
              }}
            >
              {isFiltered ? <Folder size={20} /> : <Layers3 size={20} />}
            </div>
          )}
          <div>
            <h2 style={{ margin: 0, fontSize: "18px" }}>{activeTitle.title}</h2>
            <small style={{ opacity: 0.7 }}>{activeTitle.subtitle}</small>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div style={{ textAlign: "right" }}>
            <small style={{ opacity: 0.65, display: "block", fontSize: "11px" }}>
              Delivery Success Rate
            </small>
            <strong style={{ fontSize: "17px", color: "#15803d" }}>
              {stats.successRate}%
            </strong>
          </div>
          {isFiltered && (
            <button
              type="button"
              className="outline"
              onClick={() => setScope({ company: 0, account: 0 })}
              style={{
                padding: "6px 11px",
                borderRadius: "9px",
                fontSize: "12px",
              }}
            >
              View All Accounts
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div
          aria-busy="true"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            gap: "12px",
          }}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="skeleton"
              style={{ height: "92px", borderRadius: "14px" }}
            />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "12px",
            }}
          >
            {[
              {
                label: "Total Posts",
                value: stats.counts.total,
                sub: `${stats.counts.deliveries} deliveries`,
                icon: BarChart3,
                accent: "#1c1917",
              },
              {
                label: "Published",
                value: stats.counts.published,
                sub: `${stats.successRate}% success`,
                icon: CheckCircle2,
                accent: "#15803d",
              },
              {
                label: "Scheduled",
                value: stats.counts.scheduled,
                sub: "Upcoming queue",
                icon: Clock,
                accent: "#9a6c16",
              },
              {
                label: "Drafts",
                value: stats.counts.draft,
                sub: "Not scheduled",
                icon: FileText,
                accent: "#6b7280",
              },
              {
                label: "Failed",
                value: stats.counts.failed,
                sub: stats.counts.failed > 0 ? "Needs attention" : "All clear",
                icon: AlertCircle,
                accent: stats.counts.failed > 0 ? "#dc2626" : "#6b7280",
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  style={{
                    padding: "16px",
                    borderRadius: "14px",
                    border: "1px solid var(--line, #e2ddd5)",
                    background: "var(--card, #ffffff)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <small style={{ opacity: 0.7, fontWeight: 600 }}>
                      {card.label}
                    </small>
                    <Icon size={15} style={{ color: card.accent, opacity: 0.85 }} />
                  </div>
                  <div
                    style={{
                      fontSize: "28px",
                      fontWeight: 700,
                      marginTop: "6px",
                      color: card.accent,
                    }}
                  >
                    {card.value}
                  </div>
                  <small style={{ opacity: 0.6, fontSize: "11.5px" }}>
                    {card.sub}
                  </small>
                </div>
              );
            })}
          </div>

          {/* Live Engagement Metrics */}
          <div
            style={{
              padding: "16px 18px",
              borderRadius: "14px",
              border: "1px solid var(--line, #e2ddd5)",
              background: "var(--card, #ffffff)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <strong>Live Engagement</strong>
              <small style={{ opacity: 0.65 }}>
                {statsLoading
                  ? "Syncing from platforms..."
                  : "Aggregated across published posts"}
              </small>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                gap: "10px",
              }}
            >
              {[
                { label: "Views", value: engagementTotals.views, icon: Eye, color: "#0284c7", bg: "#e0f2fe" },
                { label: "Reach", value: engagementTotals.reach, icon: Users, color: "#7c3aed", bg: "#ede9fe" },
                { label: "Saves", value: engagementTotals.saves, icon: Bookmark, color: "#d97706", bg: "#fef3c7" },
                { label: "Likes", value: engagementTotals.likes, icon: Heart, color: "#e11d48", bg: "#ffe4e6" },
                { label: "Comments", value: engagementTotals.comments, icon: MessageCircle, color: "#059669", bg: "#d1fae5" },
                { label: "Shares", value: engagementTotals.shares, icon: Share2, color: "#4f46e5", bg: "#e0e7ff" },
              ].map((m) => {
                const MetricIcon = m.icon;
                return (
                  <div
                    key={m.label}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "12px",
                      background: "var(--bg, #faf8f5)",
                      border: "1px solid rgba(28, 25, 23, 0.06)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                      <small style={{ opacity: 0.72, fontSize: "12px", fontWeight: 600 }}>{m.label}</small>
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
                    <div
                      style={{
                        fontSize: "22px",
                        fontWeight: 700,
                        minHeight: "28px",
                        display: "flex",
                        alignItems: "center",
                      }}
                    >
                      {statsLoading && m.value === 0 ? (
                        <span
                          className="skeleton"
                          style={{
                            display: "inline-block",
                            width: "42px",
                            height: "22px",
                            borderRadius: "6px",
                          }}
                        />
                      ) : (
                        m.value.toLocaleString()
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Breakdown Grid: Platform & Format */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "16px",
            }}
          >
            <div
              style={{
                padding: "18px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
              }}
            >
              <strong style={{ display: "block", marginBottom: "14px" }}>
                Deliveries by Platform
              </strong>
              <div className="stack" style={{ gap: "11px" }}>
                {(Object.keys(platforms) as Network[]).map((n) => {
                  const val = stats.byNetwork[n] || 0;
                  const pct =
                    stats.counts.deliveries > 0
                      ? Math.round((val / stats.counts.deliveries) * 100)
                      : 0;
                  return (
                    <div key={n} style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                      <div
                        className="row"
                        style={{ justifyContent: "space-between", alignItems: "center" }}
                      >
                        <span className="inline" style={{ fontSize: "13px" }}>
                          <Net n={n} /> {platforms[n]}
                        </span>
                        <span style={{ fontSize: "12.5px" }}>
                          <strong>{val}</strong>{" "}
                          <small style={{ opacity: 0.6 }}>({pct}%)</small>
                        </span>
                      </div>
                      <div
                        style={{
                          height: "6px",
                          borderRadius: "999px",
                          background: "rgba(28, 25, 23, 0.07)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            borderRadius: "999px",
                            background: "#c8962e",
                            transition: "width 0.25s ease",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                padding: "18px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
              }}
            >
              <strong style={{ display: "block", marginBottom: "14px" }}>
                Posts by Format
              </strong>
              <div className="stack" style={{ gap: "11px" }}>
                {(Object.keys(kinds) as Kind[]).map((k) => {
                  const Icon = kindIcons[k];
                  const val = stats.byKind[k] || 0;
                  const pct =
                    stats.counts.total > 0
                      ? Math.round((val / stats.counts.total) * 100)
                      : 0;
                  return (
                    <div key={k} style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                      <div
                        className="row"
                        style={{ justifyContent: "space-between", alignItems: "center" }}
                      >
                        <span className="inline" style={{ fontSize: "13px" }}>
                          <Icon size={14} /> {kinds[k]}
                        </span>
                        <span style={{ fontSize: "12.5px" }}>
                          <strong>{val}</strong>{" "}
                          <small style={{ opacity: 0.6 }}>({pct}%)</small>
                        </span>
                      </div>
                      <div
                        style={{
                          height: "6px",
                          borderRadius: "999px",
                          background: "rgba(28, 25, 23, 0.07)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            borderRadius: "999px",
                            background: "var(--ink, #1c1917)",
                            transition: "width 0.25s ease",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Channel Breakdown Table */}
          {!scope.account && scopedAccounts.length > 0 && (
            <div
              style={{
                padding: "18px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
                overflowX: "auto",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "12px",
                }}
              >
                <strong>Channel Breakdown</strong>
                <small style={{ opacity: 0.65 }}>
                  Click any channel to view its detailed analytics
                </small>
              </div>
              <div style={{ maxHeight: "360px", overflowY: "auto", overflowX: "auto" }}>
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    fontSize: "13px",
                  }}
                >
                  <thead
                    style={{
                      position: "sticky",
                      top: 0,
                      background: "var(--card, #ffffff)",
                      zIndex: 1,
                    }}
                  >
                    <tr
                      style={{
                        textAlign: "left",
                        borderBottom: "1px solid var(--line, #e2ddd5)",
                        opacity: 0.75,
                        fontSize: "12px",
                      }}
                    >
                      <th style={{ padding: "8px 10px" }}>Channel</th>
                      <th style={{ padding: "8px 10px" }}>Group</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Total</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Published</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Scheduled</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Failed</th>
                    </tr>
                  </thead>
                <tbody>
                  {scopedAccounts.map((acc) => {
                    const row = stats.byAccount[acc.id] || {
                      total: 0,
                      published: 0,
                      scheduled: 0,
                      failed: 0,
                    };
                    const compName =
                      w.companies.find((c) => c.id === acc.company)?.name || "Ungrouped";
                    return (
                      <tr
                        key={acc.id}
                        onClick={() =>
                          setScope({ company: acc.company, account: acc.id })
                        }
                        style={{
                          borderBottom: "1px solid rgba(28, 25, 23, 0.06)",
                          cursor: "pointer",
                        }}
                      >
                        <td style={{ padding: "10px" }}>
                          <span className="inline" style={{ fontWeight: 600 }}>
                            <Net n={acc.network} /> {acc.name}
                          </span>
                        </td>
                        <td style={{ padding: "10px", opacity: 0.75 }}>{compName}</td>
                        <td style={{ padding: "10px", textAlign: "right", fontWeight: 700 }}>
                          {row.total}
                        </td>
                        <td
                          style={{
                            padding: "10px",
                            textAlign: "right",
                            color: "#15803d",
                            fontWeight: 600,
                          }}
                        >
                          {row.published}
                        </td>
                        <td
                          style={{
                            padding: "10px",
                            textAlign: "right",
                            color: "#9a6c16",
                            fontWeight: 600,
                          }}
                        >
                          {row.scheduled}
                        </td>
                        <td
                          style={{
                            padding: "10px",
                            textAlign: "right",
                            color: row.failed > 0 ? "#dc2626" : "inherit",
                            fontWeight: row.failed > 0 ? 700 : 400,
                          }}
                        >
                          {row.failed}
                        </td>
                      </tr>
                    );
                  })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Recent Posts */}
          <div
            style={{
              padding: "18px",
              borderRadius: "14px",
              border: "1px solid var(--line, #e2ddd5)",
              background: "var(--card, #ffffff)",
            }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                marginBottom: "12px",
              }}
            >
              <div>
                <strong>Recent Posts</strong>
                <small style={{ opacity: 0.65, marginLeft: "8px" }}>
                  Showing {recentPosts.length} of {filteredRecentPosts.length}
                </small>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <Search
                    size={13}
                    style={{ position: "absolute", left: "9px", opacity: 0.5, pointerEvents: "none" }}
                  />
                  <input
                    type="text"
                    value={postSearch}
                    onChange={(e) => setPostSearch(e.target.value)}
                    placeholder="Search recent posts..."
                    style={{
                      padding: "6px 26px 6px 28px",
                      borderRadius: "9px",
                      border: "1px solid var(--line, #e2ddd5)",
                      fontSize: "12px",
                      background: "var(--bg, #faf8f5)",
                      width: "190px",
                    }}
                  />
                  {postSearch && (
                    <button
                      type="button"
                      onClick={() => setPostSearch("")}
                      aria-label="Clear post search"
                      style={{
                        position: "absolute",
                        right: "6px",
                        border: "none",
                        background: "transparent",
                        cursor: "pointer",
                        padding: "2px",
                        display: "flex",
                        opacity: 0.6,
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div
                  style={{
                    display: "inline-flex",
                    padding: "2px",
                    borderRadius: "9px",
                    border: "1px solid var(--line, #e2ddd5)",
                    background: "var(--bg, #faf8f5)",
                    gap: "2px",
                  }}
                >
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "published", label: "Published" },
                      { id: "scheduled", label: "Scheduled" },
                      { id: "draft", label: "Drafts" },
                      { id: "failed", label: "Failed" },
                    ] as const
                  ).map((tab) => {
                    const active = postStatusFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPostStatusFilter(tab.id)}
                        style={{
                          border: "none",
                          borderRadius: "7px",
                          padding: "4px 9px",
                          fontSize: "11.5px",
                          fontWeight: active ? 700 : 500,
                          cursor: "pointer",
                          background: active ? "var(--ink, #1c1917)" : "transparent",
                          color: active ? "#ffffff" : "var(--ink, #1c1917)",
                        }}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {recentPosts.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", opacity: 0.6, fontSize: "13px" }}>
                No posts found for this selection.
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  maxHeight: "460px",
                  overflowY: "auto",
                  paddingRight: "4px",
                }}
              >
                {recentPosts.map((p) => {
                  const KindIcon = kindIcons[p.kind];
                  const st = getPostStatusForAccounts(p, scopedAccountIds);
                  const relevantDeliveries = scopedAccountIds
                    ? p.deliveries.filter((d) => scopedAccountIds.has(d.account))
                    : p.deliveries;
                  const firstError = relevantDeliveries.find((d) => d.error)?.error;
                  const liveUrl = relevantDeliveries.find(
                    (d) => d.remote && d.remote.startsWith("http"),
                  )?.remote;
                  const pStats = postStatsMap[p.id];

                  return (
                    <div
                      key={p.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        border: "1px solid rgba(28, 25, 23, 0.08)",
                        background: "var(--bg, #faf8f5)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        {p.thumbnail || p.media ? (
                          <img
                            src={p.thumbnail || mediaUrl(p.media!, true)}
                            alt=""
                            style={{
                              width: "40px",
                              height: "40px",
                              borderRadius: "8px",
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: "40px",
                              height: "40px",
                              borderRadius: "8px",
                              background: "rgba(28, 25, 23, 0.06)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            <KindIcon size={16} />
                          </div>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            className="truncate"
                            style={{ fontWeight: 600, fontSize: "13px" }}
                          >
                            {p.title || "Untitled post"}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              fontSize: "11.5px",
                              opacity: 0.7,
                              marginTop: "2px",
                              flexWrap: "wrap",
                            }}
                          >
                            <span>{kinds[p.kind]}</span>
                            <span>·</span>
                            <span>
                              {formatDate(p.due)} {formatTime(p.due)}
                            </span>
                            {relevantDeliveries.length > 0 && (
                              <>
                                <span>·</span>
                                <span>
                                  {relevantDeliveries.length} channel
                                  {relevantDeliveries.length === 1 ? "" : "s"}
                                </span>
                              </>
                            )}
                            {pStats &&
                              (pStats.views > 0 ||
                                pStats.likes > 0 ||
                                pStats.comments > 0 ||
                                pStats.shares > 0) && (
                                <>
                                  <span>·</span>
                                  <span style={{ fontWeight: 600, color: "#1c1917" }}>
                                    {pStats.views.toLocaleString()} views ·{" "}
                                    {pStats.likes.toLocaleString()} likes ·{" "}
                                    {pStats.comments.toLocaleString()} comments
                                  </span>
                                </>
                              )}
                          </div>
                          {firstError && (
                            <small
                              className="truncate"
                              style={{
                                display: "block",
                                color: "#dc2626",
                                fontSize: "11px",
                                marginTop: "2px",
                              }}
                            >
                              {firstError}
                            </small>
                          )}
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            fontSize: "11.5px",
                            fontWeight: 700,
                            padding: "3px 9px",
                            borderRadius: "999px",
                            background:
                              st === "published"
                                ? "#dcfce7"
                                : st === "failed"
                                ? "#fee2e2"
                                : st === "scheduled"
                                ? "#fef3c7"
                                : "rgba(28, 25, 23, 0.08)",
                            color:
                              st === "published"
                                ? "#15803d"
                                : st === "failed"
                                ? "#b91c1c"
                                : st === "scheduled"
                                ? "#92400e"
                                : "#4b5563",
                          }}
                        >
                          {states[st] || st}
                        </span>

                        {liveUrl && (
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open live post"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              padding: "5px",
                              borderRadius: "7px",
                              border: "1px solid var(--line, #e2ddd5)",
                              background: "#ffffff",
                              color: "var(--ink, #1c1917)",
                            }}
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
                {filteredRecentPosts.length > 15 && (
                  <button
                    type="button"
                    className="outline"
                    onClick={() => setShowAllPosts((v) => !v)}
                    style={{
                      alignSelf: "center",
                      marginTop: "4px",
                      padding: "7px 16px",
                      borderRadius: "10px",
                      fontSize: "12.5px",
                      fontWeight: 600,
                    }}
                  >
                    {showAllPosts
                      ? "Show less"
                      : `Show all ${filteredRecentPosts.length} posts`}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
