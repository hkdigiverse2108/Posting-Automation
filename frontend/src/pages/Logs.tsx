import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, AlertCircle, CheckCircle2, Clock, ExternalLink, Copy } from "lucide-react";
import { api } from "../services/api";
import { Select } from "../modules/social/DateTimePicker";
import { Net, State, platforms, states, useDelay, useHub } from "../modules/social/ui";
import type { Network } from "../types";

interface DeliveryLog {
  id: number;
  delivery_id: number | null;
  post_id: number | null;
  post_title: string;
  kind: string;
  company_id: number | null;
  company_name: string;
  account_id: number | null;
  account_name: string;
  network: Network | string;
  status: string;
  remote: string;
  release_url?: string;
  error: string;
  created_at: number;
}

function formatDayHeading(ts: number): string {
  const d = new Date(ts * 1000);
  const now = new Date();
  const todayStr = now.toDateString();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === todayStr) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatClock(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function Logs() {
  const { w, notify } = useHub();
  const [items, setItems] = useState<DeliveryLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [networkFilter, setNetworkFilter] = useState("");
  const [companyFilter, setCompanyFilter] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const search = useDelay(searchInput);

  const load = () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (networkFilter) params.set("network", networkFilter);
    if (companyFilter > 0) params.set("company", String(companyFilter));
    if (search.trim()) params.set("search", search.trim());
    const qs = params.toString();
    api<{ total: number; items: DeliveryLog[] }>("/logs" + (qs ? "?" + qs : ""))
      .then((res) => {
        setItems(res.items || []);
        setTotal(res.total || 0);
      })
      .catch((e) => setError((e as Error).message || "Failed to load logs"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [statusFilter, networkFilter, companyFilter, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, DeliveryLog[]>();
    for (const item of items) {
      const day = formatDayHeading(item.created_at);
      const list = map.get(day) || [];
      list.push(item);
      map.set(day, list);
    }
    return Array.from(map.entries());
  }, [items]);

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>Publishing Logs</h1>
          <small>
            Daily delivery history &amp; error details (automatically kept for 14 days · {total} total)
          </small>
        </div>
        <button type="button" className="chip" onClick={load} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div
        className="card"
        style={{
          padding: "12px 14px",
          marginBottom: "16px",
          display: "flex",
          flexWrap: "wrap",
          gap: "10px",
          alignItems: "center",
        }}
      >
        <div style={{ position: "relative", flex: "1 1 260px", minWidth: "200px" }}>
          <Search
            size={15}
            style={{
              position: "absolute",
              left: "11px",
              top: "50%",
              transform: "translateY(-50%)",
              opacity: 0.55,
              pointerEvents: "none",
            }}
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search post, brand, account, or error…"
            style={{ paddingLeft: "34px", width: "100%" }}
          />
        </div>
        <div style={{ minWidth: "160px", flex: "0 1 190px" }}>
          <Select
            value={companyFilter}
            onChange={(v) => setCompanyFilter(Number(v))}
            searchPlaceholder="Search brand…"
            options={[
              { value: 0, label: "All brands" },
              ...w.companies.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </div>
        <div style={{ minWidth: "155px", flex: "0 1 175px" }}>
          <Select
            value={networkFilter}
            onChange={setNetworkFilter}
            searchPlaceholder="Search platform…"
            options={[
              { value: "", label: "All platforms" },
              ...(Object.keys(platforms) as Network[]).map((n) => ({
                value: n,
                label: platforms[n],
              })),
            ]}
          />
        </div>
        <div style={{ minWidth: "155px", flex: "0 1 175px" }}>
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            searchPlaceholder="Search status…"
            options={[
              { value: "", label: "All statuses" },
              { value: "published", label: "Published" },
              { value: "simulated", label: "Simulated" },
              { value: "failed", label: "Failed" },
              { value: "review", label: "Check delivery" },
            ]}
          />
        </div>
      </div>

      {error && (
        <p className="err" role="alert">
          {error}{" "}
          <button type="button" onClick={load}>
            Retry
          </button>
        </p>
      )}

      {loading ? (
        <div className="stack" style={{ gap: "10px" }} aria-busy="true">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="skeleton" style={{ height: "72px", borderRadius: "12px" }} />
          ))}
        </div>
      ) : grouped.length === 0 ? (
        <div
          className="card"
          style={{
            padding: "40px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "6px",
          }}
        >
          <Clock size={30} style={{ opacity: 0.45, marginBottom: "4px" }} />
          <p style={{ fontWeight: 600 }}>No publishing logs in the last 14 days</p>
          <small>Logs appear here automatically whenever a post succeeds or fails.</small>
        </div>
      ) : (
        <div className="stack" style={{ gap: "18px" }}>
          {grouped.map(([day, dayLogs]) => (
            <div key={day} className="stack" style={{ gap: "8px" }}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: "13px", opacity: 0.75 }}>{day}</strong>
                <small>{dayLogs.length} entries</small>
              </div>
              {dayLogs.map((log) => {
                const isError = log.status === "failed" || log.status === "review";
                return (
                  <div
                    key={log.id}
                    className="card"
                    style={{
                      padding: "14px 16px",
                      borderLeft: `4px solid ${isError ? "#dc2626" : "#16a34a"}`,
                    }}
                  >
                    <div
                      className="row"
                      style={{
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "8px",
                      }}
                    >
                      <div className="row" style={{ alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                        {log.network in platforms && <Net n={log.network as Network} />}
                        <strong>{log.post_title || `Post #${log.post_id ?? log.id}`}</strong>
                        <small style={{ display: "inline" }}>
                          {log.company_name ? `${log.company_name} · ` : ""}
                          {log.account_name || "Account"}
                          {log.kind ? ` · ${log.kind}` : ""}
                        </small>
                      </div>
                      <div className="row" style={{ alignItems: "center", gap: "10px" }}>
                        <State s={log.status in states ? log.status : "failed"} />
                        <small>{formatClock(log.created_at)}</small>
                      </div>
                    </div>

                    {log.error ? (
                      <div
                        role="alert"
                        style={{
                          marginTop: "10px",
                          padding: "8px 12px",
                          borderRadius: "8px",
                          background: "rgba(220, 38, 38, 0.08)",
                          color: "#b91c1c",
                          fontSize: "13px",
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "8px",
                        }}
                      >
                        <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
                        <span>{log.error}</span>
                      </div>
                    ) : (
                      <div
                        style={{
                          marginTop: "8px",
                          fontSize: "12px",
                          opacity: 0.85,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: "8px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <CheckCircle2 size={14} color="#16a34a" />
                          <span>
                            {log.release_url || (log.remote && /^https?:\/\//i.test(log.remote))
                              ? `Published: ${log.release_url || log.remote}`
                              : log.remote
                                ? `Delivered successfully (Remote ID: ${log.remote})`
                                : "Completed successfully"}
                          </span>
                        </div>
                        {(log.release_url || log.remote) && (
                          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                            {(log.release_url || /^https?:\/\//i.test(log.remote)) && (
                              <>
                                <button
                                  type="button"
                                  className="ghost"
                                  style={{ padding: "3px 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                  onClick={() => window.open(log.release_url || log.remote, "_blank", "noopener,noreferrer")}
                                >
                                  <ExternalLink size={12} /> Open
                                </button>
                                <button
                                  type="button"
                                  className="ghost"
                                  style={{ padding: "3px 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(log.release_url || log.remote);
                                      notify("Post URL copied");
                                    } catch {
                                      notify("Failed to copy URL");
                                    }
                                  }}
                                >
                                  <Copy size={12} /> Copy URL
                                </button>
                              </>
                            )}
                            {log.remote && (
                              <button
                                type="button"
                                className="ghost"
                                style={{ padding: "3px 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(log.remote);
                                    notify("Post ID copied");
                                  } catch {
                                    notify("Failed to copy ID");
                                  }
                                }}
                              >
                                <Copy size={12} /> Copy ID
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
