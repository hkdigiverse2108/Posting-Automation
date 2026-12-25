import { useEffect, useState } from "react";
import { api } from "../services/api";
import { Net, kinds, states, useHub } from "../modules/social/ui";
import type { Post } from "../types";

export default function Logs() {
  const { w } = useHub();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/posts?limit=500")
      .then((res) => setPosts(Array.isArray(res) ? res : res.items || []))
      .catch(() => setPosts([]))
      .finally(() => setLoading(false));
  }, []);

  const rows = posts
    .flatMap((p) =>
      p.deliveries.map((d) => ({
        id: `${p.id}-${d.account}`,
        title: p.title,
        kind: p.kind,
        due: p.due,
        account: w.accounts.find((a) => a.id === d.account),
        status: d.status,
        error: d.error,
        remote: d.remote,
      })),
    )
    .sort((a, b) => b.due - a.due);

  return (
    <div className="page">
      <div className="head">
        <div>
          <h1>Publish Logs</h1>
          <small>Delivery status, uploaded post IDs, and failure reasons</small>
        </div>
      </div>

      {loading ? (
        <p>Loading logs...</p>
      ) : !rows.length ? (
        <div
          style={{
            padding: "24px",
            borderRadius: "14px",
            border: "1px solid var(--line, #e2ddd5)",
            background: "var(--card, #ffffff)",
          }}
        >
          No publish logs yet.
        </div>
      ) : (
        <div className="stack" style={{ gap: "10px" }}>
          {rows.map((r) => (
            <div
              key={r.id}
              style={{
                padding: "14px 16px",
                borderRadius: "14px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--card, #ffffff)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: "220px" }}>
                {r.account && <Net n={r.account.network} />}
                <div>
                  <strong style={{ display: "block" }}>{r.title}</strong>
                  <small style={{ opacity: 0.75 }}>
                    {r.account?.name || "Channel"} · {kinds[r.kind]} ·{" "}
                    {new Date(r.due * 1000).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </small>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                {r.error && (
                  <small style={{ color: "#b91c1c", maxWidth: "420px" }}>
                    {r.error}
                  </small>
                )}
                {!r.error && r.remote && (
                  <small style={{ opacity: 0.7 }}>ID: {r.remote}</small>
                )}
                <span
                  style={{
                    padding: "4px 10px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    fontWeight: 600,
                    background:
                      r.status === "failed"
                        ? "#fee2e2"
                        : r.status === "published"
                          ? "#dcfce7"
                          : "var(--soft, #f4f1ea)",
                    color:
                      r.status === "failed"
                        ? "#b91c1c"
                        : r.status === "published"
                          ? "#166534"
                          : "inherit",
                  }}
                >
                  {states[r.status] || r.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
