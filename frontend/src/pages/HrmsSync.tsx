import { useEffect, useState } from "react";
import { DownloadCloud, RefreshCw, CheckCircle2, ExternalLink, Search, Calendar } from "lucide-react";
import { api } from "../services/api";
import { iso } from "../common/date";
import { Net, usable, useDelay, useHub } from "../modules/social/ui";

interface HrmsProject {
  id: string;
  name: string;
}

interface HrmsCcItem {
  id: string;
  project_id: string;
  project_name: string;
  schedule_date: string;
  content_type: string;
  topic_title: string;
  topic_description: string;
  caption_text: string;
  media_url: string;
  thumbnail_url: string;
  approval_status: string;
  actual_posting_date: string;
  instagram_link: string;
  already_imported?: boolean;
}

export default function HrmsSync() {
  const { w, edit, reload, notify } = useHub();
  const todayStr = iso(new Date());

  const [configured, setConfigured] = useState(true);
  const [projects, setProjects] = useState<HrmsProject[]>([]);
  const [items, setItems] = useState<HrmsCcItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [dateFilter, setDateFilter] = useState<string>(todayStr);
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchInput, setSearchInput] = useState("");
  const search = useDelay(searchInput);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const [selectedItem, setSelectedItem] = useState<HrmsCcItem | null>(null);
  const [companyId, setCompanyId] = useState(0);
  const [accountIds, setAccountIds] = useState<number[]>([]);
  const [scheduleTime, setScheduleTime] = useState("18:00");
  const [action, setAction] = useState<"schedule" | "draft" | "now">("schedule");
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState("");

  useEffect(() => {
    api<{ configured: boolean; items: HrmsProject[] }>("/hrms/projects")
      .then((res) => {
        if (res.configured) setProjects(res.items || []);
      })
      .catch(() => {
        // Handled by cc-items banner if HRMS is unreachable
      });
  }, []);

  const load = () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (dateFilter) params.set("date", dateFilter);
    if (projectFilter) params.set("project_id", projectFilter);
    if (statusFilter) params.set("approval_status", statusFilter);
    if (statusFilter === "Published" || statusFilter === "ALL") {
      params.set("include_published", "true");
      if (statusFilter === "ALL") params.delete("approval_status");
    }
    if (search.trim()) params.set("search", search.trim());
    const qs = params.toString();
    api<{ configured: boolean; items: HrmsCcItem[] }>("/hrms/cc-items" + (qs ? "?" + qs : ""))
      .then((res) => {
        setConfigured(Boolean(res.configured));
        setItems(res.items || []);
      })
      .catch((e) => setError((e as Error).message || "Failed to load HRMS Content Calendar"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [dateFilter, projectFilter, statusFilter, search]);

  const usableAccounts = w.accounts.filter((a) => usable(a, w));
  const filteredAccounts =
    companyId > 0 ? usableAccounts.filter((a) => a.company === companyId) : usableAccounts;

  const openImport = (item: HrmsCcItem) => {
    const matched = w.companies.find(
      (c) => c.name.trim().toLowerCase() === item.project_name.trim().toLowerCase(),
    );
    setCompanyId(matched?.id ?? 0);
    setAccountIds([]);
    setScheduleTime("18:00");
    setAction("schedule");
    setImportErr("");
    setSelectedItem(item);
  };

  const submitImport = async () => {
    if (!selectedItem || importing) return;
    setImporting(true);
    setImportErr("");
    try {
      await api("/hrms/import", "POST", {
        content_id: selectedItem.id,
        project_name: selectedItem.project_name,
        topic_title: selectedItem.topic_title || "HRMS Post",
        caption_text: selectedItem.caption_text || "",
        content_type: selectedItem.content_type || "Post",
        schedule_date: selectedItem.schedule_date || dateFilter || todayStr,
        schedule_time: scheduleTime,
        media_url: selectedItem.media_url || "",
        company_id: companyId,
        accounts: accountIds,
        action,
      });
      setSelectedItem(null);
      notify("Imported from HRMS CC & downloaded media");
      reload();
      load();
    } catch (e) {
      setImportErr((e as Error).message || "Import failed");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>HRMS Content Calendar</h1>
          <small>
            {dateFilter
              ? `Showing approved posts for ${dateFilter === todayStr ? "Today (" + dateFilter + ")" : dateFilter}`
              : "Showing all upcoming approved posts"}{" "}
            · {items.length} item{items.length === 1 ? "" : "s"}
          </small>
        </div>
        <div className="row" style={{ gap: "10px", alignItems: "center" }}>
          <button type="button" className="chip" onClick={load} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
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
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: "180px" }}>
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
            placeholder="Search title, caption, or remark…"
            style={{ paddingLeft: "34px", width: "100%" }}
          />
        </div>

        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          style={{ width: "auto", minWidth: "180px", flex: "0 1 220px" }}
        >
          <option value="">All active brands ({projects.length})</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ width: "auto", minWidth: "160px", flex: "0 1 180px" }}
        >
          <option value="">All pending/approved</option>
          <option value="Approved">Approved</option>
          <option value="Pending Approval">Pending Approval</option>
          <option value="In Progress">In Progress</option>
          <option value="In Review">In Review</option>
          <option value="Published">Published</option>
          <option value="ALL">Include Published</option>
        </select>

        <div className="row" style={{ gap: "6px", alignItems: "center", flex: "0 0 auto" }}>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by schedule date"
            style={{ width: "auto", minWidth: "150px" }}
          />
          <button
            type="button"
            className={dateFilter === todayStr ? "dark" : "chip"}
            onClick={() => setDateFilter(todayStr)}
            style={{ padding: "8px 12px" }}
          >
            Today
          </button>
          <button
            type="button"
            className={!dateFilter ? "dark" : "chip"}
            onClick={() => setDateFilter("")}
            style={{ padding: "8px 12px" }}
          >
            All dates
          </button>
        </div>
      </div>

      {!configured && !loading && (
        <div className="card" style={{ padding: "20px", marginBottom: "16px" }}>
          <strong>HRMS sync is not configured</strong>
          <small style={{ marginTop: "4px" }}>
            Set <code>HRMS_API_URL</code> and <code>HRMS_INTERNAL_API_KEY</code> in{" "}
            <code>backend/.env</code> to enable live Content Calendar import.
          </small>
        </div>
      )}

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
          {[1, 2, 3].map((n) => (
            <div key={n} className="skeleton" style={{ height: "90px", borderRadius: "12px" }} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div
          className="card"
          style={{
            padding: "40px 24px",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <Calendar size={28} style={{ opacity: 0.45 }} />
          <p style={{ fontWeight: 600 }}>
            {dateFilter
              ? `No approved CC items scheduled for ${dateFilter}`
              : "No approved CC items found in HRMS"}
          </p>
          <small>
            {dateFilter
              ? 'Try another date or click "All dates" to browse upcoming approved content.'
              : "Approve items in New-HRMS Content Calendar to import them here."}
          </small>
        </div>
      ) : (
        <div className="stack" style={{ gap: "10px" }}>
          {items.map((item) => {
            const expanded = Boolean(expandedIds[item.id]);
            const isLong = (item.caption_text || "").length > 180;
            return (
              <div key={item.id} className="card" style={{ padding: "16px 18px" }}>
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: "14px",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ flex: "1 1 340px", minWidth: 0 }}>
                    <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "15px" }}>
                        {item.topic_title || "Untitled CC Item"}
                      </strong>
                      <span
                        className="chip"
                        style={{ background: "var(--soft)", fontWeight: 600 }}
                      >
                        {item.project_name}
                      </span>
                      <span className="chip">{item.content_type}</span>
                      <span
                        className="chip"
                        style={
                          item.approval_status === "Approved"
                            ? { background: "#dcfce7", color: "#15803d", borderColor: "#86efac" }
                            : item.approval_status === "Pending Approval"
                              ? { background: "#fef3c7", color: "#92400e", borderColor: "#fde68a" }
                              : undefined
                        }
                      >
                        {item.approval_status || "Draft"}
                      </span>
                      <small style={{ display: "inline" }}>
                        {item.schedule_date || "Unscheduled"}
                      </small>
                      {item.already_imported && (
                        <span
                          className="chip"
                          style={{ background: "#dcfce7", color: "#15803d", borderColor: "#86efac" }}
                        >
                          <CheckCircle2 size={13} /> Imported
                        </span>
                      )}
                    </div>

                    {item.caption_text && (
                      <div style={{ marginTop: "8px" }}>
                        <p
                          style={{
                            fontSize: "13px",
                            opacity: 0.88,
                            whiteSpace: "pre-wrap",
                            overflow: "hidden",
                            display: expanded ? "block" : "-webkit-box",
                            WebkitLineClamp: expanded ? undefined : 3,
                            WebkitBoxOrient: "vertical",
                          }}
                        >
                          {item.caption_text}
                        </p>
                        {isLong && (
                          <button
                            type="button"
                            className="link"
                            style={{ padding: "2px 0", marginTop: "2px", fontSize: "12px" }}
                            onClick={() =>
                              setExpandedIds((prev) => ({ ...prev, [item.id]: !expanded }))
                            }
                          >
                            {expanded ? "Show less" : "Show more"}
                          </button>
                        )}
                      </div>
                    )}

                    {item.media_url && (
                      <div style={{ marginTop: "8px", fontSize: "12px", opacity: 0.75 }}>
                        <a
                          href={item.media_url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                        >
                          Media source <ExternalLink size={12} />
                        </a>
                      </div>
                    )}
                  </div>

                  {edit && (
                    <button
                      type="button"
                      className="dark"
                      style={{ flexShrink: 0 }}
                      onClick={() => openImport(item)}
                    >
                      <DownloadCloud size={15} /> Import &amp; Schedule
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedItem && (
        <div className="overlay">
          <div className="modal" style={{ maxWidth: "460px" }}>
            <h2>Import from HRMS CC</h2>
            <p style={{ fontSize: "13px", opacity: 0.8, marginBottom: "12px" }}>
              <strong>{selectedItem.topic_title}</strong> ({selectedItem.project_name} ·{" "}
              {selectedItem.content_type})
            </p>
            <div className="stack" style={{ gap: "10px" }}>
              <label>
                Target Brand
                <select value={companyId} onChange={(e) => setCompanyId(Number(e.target.value))}>
                  <option value={0}>Auto-create / match "{selectedItem.project_name}"</option>
                  {w.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <div>
                <span style={{ fontWeight: 600, fontSize: "13px" }}>Destination Accounts</span>
                <div className="stack" style={{ gap: "6px", marginTop: "6px" }}>
                  {filteredAccounts.length === 0 ? (
                    <small>No active accounts for this brand. You can still save as draft.</small>
                  ) : (
                    filteredAccounts.map((a) => (
                      <label key={a.id} className="row" style={{ gap: "8px" }}>
                        <input
                          type="checkbox"
                          checked={accountIds.includes(a.id)}
                          onChange={() =>
                            setAccountIds((prev) =>
                              prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id],
                            )
                          }
                        />
                        <Net n={a.network} />
                        <span>{a.name}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              <div className="row" style={{ gap: "10px" }}>
                <label style={{ flex: 1 }}>
                  Time
                  <input
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  Action
                  <select
                    value={action}
                    onChange={(e) => setAction(e.target.value as "schedule" | "draft" | "now")}
                  >
                    <option value="schedule">Schedule</option>
                    <option value="draft">Save draft</option>
                    <option value="now">Post now</option>
                  </select>
                </label>
              </div>

              {importErr && (
                <p className="err" role="alert">
                  {importErr}
                </p>
              )}

              <div className="head" style={{ marginTop: "8px" }}>
                <button
                  type="button"
                  className="chip"
                  disabled={importing}
                  onClick={() => setSelectedItem(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="dark"
                  disabled={importing}
                  aria-busy={importing}
                  onClick={submitImport}
                >
                  {importing ? "Downloading & saving…" : "Confirm Import"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
