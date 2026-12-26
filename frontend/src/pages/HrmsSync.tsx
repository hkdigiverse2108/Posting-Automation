import { useEffect, useState } from "react";
import {
  DownloadCloud,
  RefreshCw,
  CheckCircle2,
  ExternalLink,
  Search,
  Calendar,
  Copy,
  Check,
  Clapperboard,
  Image as ImageIcon,
  CircleDashed,
  Layers,
} from "lucide-react";
import { api } from "../services/api";
import { iso } from "../common/date";
import { DatePicker, Select, TimePicker } from "../modules/social/DateTimePicker";
import { defaultTimeForDate } from "../modules/social/Schedule";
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

const isValidUrl = (u?: string) => Boolean(u && /^(https?:\/\/|\/)/i.test(u.trim()));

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    const targetDate = item.schedule_date || dateFilter || todayStr;
    setCompanyId(matched?.id ?? 0);
    setAccountIds([]);
    setScheduleTime(defaultTimeForDate(targetDate));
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
        thumbnail_url: selectedItem.thumbnail_url || "",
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

        <div style={{ minWidth: "200px", flex: "0 1 230px" }}>
          <Select
            value={projectFilter}
            onChange={setProjectFilter}
            searchPlaceholder="Search brand…"
            options={[
              { value: "", label: `All active brands (${projects.length})` },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </div>

        <div style={{ minWidth: "175px", flex: "0 1 190px" }}>
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            searchPlaceholder="Search status…"
            options={[
              { value: "", label: "All pending/approved" },
              { value: "Approved", label: "Approved" },
              { value: "Pending Approval", label: "Pending Approval" },
              { value: "In Progress", label: "In Progress" },
              { value: "In Review", label: "In Review" },
              { value: "Published", label: "Published" },
              { value: "ALL", label: "Include Published" },
            ]}
          />
        </div>

        <div className="row" style={{ gap: "6px", alignItems: "center", flex: "0 0 auto" }}>
          <DatePicker value={dateFilter} onChange={setDateFilter} align="right" />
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
                        style={{
                          background: "#eef2ff",
                          color: "#3730a3",
                          borderColor: "#c7d2fe",
                          fontWeight: 600,
                        }}
                      >
                        {item.project_name}
                      </span>
                      {(() => {
                        const ct = (item.content_type || "Post").toLowerCase();
                        const styleMap: Record<string, { bg: string; color: string; border: string }> = {
                          reel: { bg: "#fdf2f8", color: "#be185d", border: "#fbcfe8" },
                          post: { bg: "#eff6ff", color: "#1d4ed8", border: "#bfdbfe" },
                          story: { bg: "#fff7ed", color: "#c2410c", border: "#fed7aa" },
                          carousel: { bg: "#f0fdfa", color: "#0f766e", border: "#99f6e4" },
                        };
                        const st = styleMap[ct] || styleMap.post;
                        return (
                          <span
                            className="chip"
                            style={{
                              background: st.bg,
                              color: st.color,
                              borderColor: st.border,
                              fontWeight: 600,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            {ct === "reel" ? (
                              <Clapperboard size={12} />
                            ) : ct === "story" ? (
                              <CircleDashed size={12} />
                            ) : ct === "carousel" ? (
                              <Layers size={12} />
                            ) : (
                              <ImageIcon size={12} />
                            )}
                            {item.content_type}
                          </span>
                        );
                      })()}
                      <span
                        className="chip"
                        style={
                          item.approval_status === "Approved"
                            ? { background: "#dcfce7", color: "#15803d", borderColor: "#86efac", fontWeight: 600 }
                            : item.approval_status === "Pending Approval"
                              ? { background: "#fef3c7", color: "#92400e", borderColor: "#fde68a", fontWeight: 600 }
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
                            opacity: 0.9,
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                            overflow: "hidden",
                            display: expanded ? "block" : "-webkit-box",
                            WebkitLineClamp: expanded ? undefined : 3,
                            WebkitBoxOrient: "vertical",
                          }}
                        >
                          {item.caption_text}
                        </p>
                        <div className="row" style={{ gap: "10px", alignItems: "center", marginTop: "4px" }}>
                          {isLong && (
                            <button
                              type="button"
                              className="link"
                              style={{ padding: "2px 0", fontSize: "12px" }}
                              onClick={() =>
                                setExpandedIds((prev) => ({ ...prev, [item.id]: !expanded }))
                              }
                            >
                              {expanded ? "Show less" : "Show more"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="chip"
                            style={{ padding: "3px 10px", fontSize: "12px" }}
                            onClick={async () => {
                              try {
                                await navigator.clipboard?.writeText(item.caption_text);
                                setCopiedId(item.id);
                                notify("Caption copied as-is");
                                setTimeout(() => setCopiedId((id) => (id === item.id ? null : id)), 2000);
                              } catch {
                                notify("Copy failed — select caption manually");
                              }
                            }}
                          >
                            {copiedId === item.id ? <Check size={12} /> : <Copy size={12} />}
                            {copiedId === item.id ? "Copied" : "Copy caption"}
                          </button>
                        </div>
                      </div>
                    )}

                    {(isValidUrl(item.media_url) || isValidUrl(item.thumbnail_url)) && (
                      <div className="row" style={{ marginTop: "8px", gap: "14px", fontSize: "12px", opacity: 0.85, flexWrap: "wrap" }}>
                        {isValidUrl(item.media_url) && (
                          <a
                            href={item.media_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                          >
                            Media source <ExternalLink size={12} />
                          </a>
                        )}
                        {isValidUrl(item.thumbnail_url) && (
                          <a
                            href={item.thumbnail_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                          >
                            Thumbnail source <ExternalLink size={12} />
                          </a>
                        )}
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
                <Select
                  value={companyId}
                  onChange={(v) => setCompanyId(Number(v))}
                  searchPlaceholder="Search brand…"
                  options={[
                    { value: 0, label: `Auto-create / match "${selectedItem.project_name}"` },
                    ...w.companies.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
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
                  <TimePicker
                    value={scheduleTime}
                    minTime={
                      (selectedItem.schedule_date || dateFilter || todayStr) === todayStr
                        ? new Date().toTimeString().slice(0, 5)
                        : undefined
                    }
                    onChange={setScheduleTime}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  Action
                  <Select
                    value={action}
                    onChange={(v) => setAction(v as "schedule" | "draft" | "now")}
                    searchPlaceholder="Search action…"
                    options={[
                      { value: "schedule", label: "Schedule" },
                      { value: "draft", label: "Save draft" },
                      { value: "now", label: "Post now" },
                    ]}
                  />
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
