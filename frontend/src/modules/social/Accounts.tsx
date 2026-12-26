import { useState, useEffect } from "react";
import { Plus, Pencil, Check, Trash2, ArrowUpRight, Copy } from "lucide-react";
import { Net, Modal, networks, platforms, useJob, useHub } from "./ui";
import { api } from "../../services/api";
import type { Network, Account, Company } from "../../types";

export default function Accounts({
  initial,
  invite = false,
  close,
  pick,
}: {
  initial: number;
  invite?: boolean;
  close: () => void;
  pick: string;
}) {
  const { w, reload, notify } = useHub();
  const [group, setGroup] = useState(initial || w.companies[0]?.id || 0),
    [network, choose] = useState<Network>("instagram"),
    [editing, setEdit] = useState<Account>(),
    [renaming, rename] = useState<Company>(),
    [creating, create] = useState(!group),
    [name, label] = useState(""),
    [company, companyName] = useState(""),
    [org, setOrg] = useState(""),
    [generatedUrl, setGeneratedUrl] = useState(""),
    [selection, select] = useState<{ network: Network; items: string[][] }>(),
    [ids, setIds] = useState<string[]>([]),
    [accQuery, setAccQuery] = useState("");
  const { run, error, err, busy } = useJob();
  useEffect(() => {
    if (pick)
      api("/selection/" + pick)
        .then(select)
        .catch((e) => err(e.message));
  }, []);
  const current = w.companies.find((g) => g.id === group);
  const list = w.accounts.filter((a) => a.company === group);
  const done = () => {
    reload();
    notify("Accounts updated");
    close();
  };
  if (pick) {
    const filteredItems = (selection?.items || []).filter(([, n]) =>
      !accQuery.trim() || n.toLowerCase().includes(accQuery.trim().toLowerCase()),
    );
    return (
      <Modal close={close} title="Choose accounts">
        <div className="stack pad">
          {(selection?.items.length || 0) > 6 && (
            <div className="row" style={{ gap: "8px", alignItems: "center" }}>
              <input
                type="search"
                placeholder="Search pages or accounts…"
                value={accQuery}
                onChange={(e) => setAccQuery(e.target.value)}
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="chip"
                onClick={() => {
                  const allIds = filteredItems.map(([id]) => id);
                  const allSelected =
                    allIds.length > 0 && allIds.every((id) => ids.includes(id));
                  setIds(
                    allSelected
                      ? ids.filter((id) => !allIds.includes(id))
                      : Array.from(new Set([...ids, ...allIds])),
                  );
                }}
              >
                {filteredItems.length > 0 &&
                filteredItems.every(([id]) => ids.includes(id))
                  ? "Clear"
                  : "Select all"}
              </button>
            </div>
          )}
          <div className="stack" style={{ maxHeight: "360px", overflowY: "auto", gap: "8px" }}>
            {filteredItems.map(([id, n, avatar]) => (
              <label key={id} className="row" style={{ alignItems: "center", gap: "10px" }}>
                <input
                  type="checkbox"
                  checked={ids.includes(id)}
                  onChange={() =>
                    setIds(
                      ids.includes(id)
                        ? ids.filter((k) => k !== id)
                        : [...ids, id],
                    )
                  }
                />
                {avatar ? (
                  <img
                    src={avatar}
                    alt=""
                    style={{
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      objectFit: "cover",
                      flexShrink: 0,
                      border: "1px solid var(--line, #e7e2d8)",
                    }}
                  />
                ) : (
                  <Net n={selection!.network} />
                )}
                <span style={{ fontWeight: 500 }}>{n}</span>
              </label>
            ))}
          </div>
          <small>
            Existing accounts are reconnected in their original company.
          </small>
          {error && <p className="err">{error}</p>}
          <button
            className="dark"
            disabled={!ids.length || busy}
            onClick={() =>
              run(async () => {
                await api("/selection/" + pick, "POST", ids);
                done();
              })
            }
          >
            Connect selected ({ids.length})
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal close={close} title={invite ? "Generate Connection URI" : "Add Channel"}>
      <div className="stack pad">
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
            gap: "10px",
          }}
        >
          {networks.map((n) => (
            <button
              type="button"
              key={n}
              aria-label={platforms[n]}
              disabled={busy || (w.live && !w.ready.includes(n))}
              onClick={() => {
                choose(n);
                setGeneratedUrl("");
                if (!w.live) {
                  err("Enable LIVE_PUBLISH=1 and provider credentials in backend/.env");
                  return;
                }
                if (w.ready.includes(n)) {
                  run(async () => {
                    let targetCompany = group;
                    if (!targetCompany) {
                      const created = await api("/companies", "POST", { name: "My Brand" });
                      targetCompany = created.id;
                      setGroup(targetCompany);
                      reload();
                    }
                    const result = await api("/connect", "POST", {
                      company: targetCompany,
                      network: n,
                      name: "",
                      org: "",
                    });
                    if (result.url) {
                      if (invite) {
                        try {
                          await navigator.clipboard?.writeText(result.url);
                          notify("Invite link copied to clipboard, link will be available for 10 minutes");
                          close();
                        } catch {
                          setGeneratedUrl(result.url);
                          notify("Connection URI generated — copy it below");
                        }
                        return;
                      }
                      location.assign(result.url);
                    }
                  });
                }
              }}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "10px",
                height: "100px",
                padding: "10px",
                borderRadius: "10px",
                border: "1px solid var(--line, #e2ddd5)",
                background: "var(--soft, #f8f6f2)",
                cursor: "pointer",
                fontSize: "13px",
                fontWeight: 500,
              }}
            >
              <Net n={n} />
              <span>{platforms[n]}</span>
            </button>
          ))}
        </div>
        {generatedUrl && (
          <div className="notice" style={{ wordBreak: "break-all" }}>
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "6px",
              }}
            >
              <strong>Connection URI (valid 10 min)</strong>
              <button
                type="button"
                className="icon"
                aria-label="Copy URI"
                onClick={async () => {
                  try {
                    await navigator.clipboard?.writeText(generatedUrl);
                    notify("Connection URI copied to clipboard");
                  } catch {
                    notify("Copy manually from the box below");
                  }
                }}
              >
                <Copy />
              </button>
            </div>
            <code>{generatedUrl}</code>
          </div>
        )}
      </div>
    </Modal>
  );
}
