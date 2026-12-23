import { useEffect, useState, useMemo } from "react";
import { api } from "../services/api";
import { Net, platforms, kinds, useHub } from "../modules/social/ui";
import type { Post, Network, Kind } from "../types";

export default function Dashboard() {
  const { w } = useHub();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/posts?limit=500")
      .then((res) => setPosts(Array.isArray(res) ? res : res.items || []))
      .catch(() => setPosts([]))
      .finally(() => setLoading(false));
  }, []);

  const stats = useMemo(() => {
    const counts = { total: posts.length, scheduled: 0, published: 0, draft: 0, failed: 0 };
    const byNetwork: Record<string, number> = {};
    const byKind: Record<string, number> = {};

    for (const p of posts) {
      byKind[p.kind] = (byKind[p.kind] || 0) + 1;
      const statuses = p.deliveries.map((d) => d.status);
      if (!p.deliveries.length || statuses.every((s) => s === "draft")) counts.draft++;
      else if (statuses.some((s) => s === "failed")) counts.failed++;
      else if (statuses.some((s) => s === "scheduled" || s === "publishing")) counts.scheduled++;
      else counts.published++;

      for (const d of p.deliveries) {
        const acc = w.accounts.find((a) => a.id === d.account);
        if (acc) byNetwork[acc.network] = (byNetwork[acc.network] || 0) + 1;
      }
    }
    return { counts, byNetwork, byKind };
  }, [posts, w.accounts]);

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>Content Analytics</h1>
          <small>Overview of your content calendar, channels, and post performance</small>
        </div>
      </div>

      {loading ? (
        <p>Loading analytics...</p>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: "12px",
            }}
          >
            {[
              { label: "Total Posts", value: stats.counts.total },
              { label: "Scheduled", value: stats.counts.scheduled },
              { label: "Published", value: stats.counts.published },
              { label: "Drafts", value: stats.counts.draft },
              { label: "Failed", value: stats.counts.failed },
            ].map((card) => (
              <div
                key={card.label}
                style={{
                  padding: "16px",
                  borderRadius: "14px",
                  border: "1px solid var(--line, #e2ddd5)",
                  background: "var(--card, #ffffff)",
                }}
              >
                <small style={{ opacity: 0.7 }}>{card.label}</small>
                <div style={{ fontSize: "28px", fontWeight: 700, marginTop: "4px" }}>
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          <div className="split" style={{ gap: "16px", marginTop: "16px" }}>
            <div
              style={{
                padding: "16px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
              }}
            >
              <strong style={{ display: "block", marginBottom: "12px" }}>
                Posts by Platform
              </strong>
              <div className="stack" style={{ gap: "8px" }}>
                {(Object.keys(platforms) as Network[]).map((n) => (
                  <div
                    key={n}
                    className="row"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <span className="inline">
                      <Net n={n} /> {platforms[n]}
                    </span>
                    <strong>{stats.byNetwork[n] || 0}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                padding: "16px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
              }}
            >
              <strong style={{ display: "block", marginBottom: "12px" }}>
                Posts by Format
              </strong>
              <div className="stack" style={{ gap: "8px" }}>
                {(Object.keys(kinds) as Kind[]).map((k) => (
                  <div
                    key={k}
                    className="row"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <span>{kinds[k]}</span>
                    <strong>{stats.byKind[k] || 0}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
