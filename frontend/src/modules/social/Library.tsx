import { useState, useEffect, useRef } from "react";
import { Select, DatePicker } from "./DateTimePicker";
import {
  Folder,
  FolderOpen,
  Inbox,
  ChevronRight,
  X,
  Search,
  Images,
  SlidersHorizontal,
  Upload,
  ArrowLeft,
  ArrowRight,
  LayoutGrid,
  Rows3,
  Play,
  CalendarDays,
  FileText,
  Check,
  Settings2,
} from "lucide-react";
import type {
  Asset,
  CatalogFile,
  FolderCounts,
  Kind,
  Post,
  Scope,
} from "../../types";
import {
  Modal,
  Net,
  State,
  useHub,
  mediaUrl,
  kinds,
  kindIcons,
  states,
  platforms,
  useDelay,
  status,
} from "./ui";
import { FileEditor, FileDetails } from "./MediaFile";
import {
  root,
  countText,
  dayBoundary,
  duration,
  kindOf,
  nameOf,
  source,
  targets,
  useResource,
  when,
  type Page,
} from "./fileTools";

const size = 24;
const emptyFilters = { network: "", status: "", from: "", to: "" };
type Props = {
  scope: Scope;
  setScope: (scope: Scope) => void;
  refresh?: number;
  onPick?: (m: Asset) => void;
  openPost?: (p: Post) => void;
  reuse?: (f: CatalogFile) => void;
};

function Folders({
  scope,
  go,
  counts,
  files,
  unfiled,
  loose,
  picker,
}: {
  scope: Scope;
  go: (s: Scope) => void;
  counts?: FolderCounts;
  files: boolean;
  unfiled: boolean;
  loose: () => void;
  picker: boolean;
}) {
  const { w, owner, manage } = useHub();
  const company = w.companies.find((c) => c.id === source(w, scope)),
    account = w.accounts.find((a) => a.id === scope.account);
  const list = w.accounts.filter((a) => a.company === company?.id);
  const [expanded, more] = useState(false);
  const visible = expanded ? list : list.slice(0, 4);
  if (account && !visible.includes(account)) visible[3] = account;
  useEffect(() => more(false), [company?.id]);
  const n = company ? list.length : w.companies.length;
  return (
    <div className="browse">
      <div className="bar">
        <div className="crumbs">
          {(!!scope.company || !!scope.account) && (
            <button
              className="outline"
              style={{ padding: "4px 10px", fontSize: "13px", display: "inline-flex", alignItems: "center", gap: "4px", marginRight: "6px" }}
              onClick={() =>
                go(
                  scope.account
                    ? { company: scope.company, account: 0 }
                    : root,
                )
              }
            >
              <ArrowLeft size={14} />
              Back
            </button>
          )}
          <button className="link" onClick={() => go(root)}>
            <FolderOpen />
            All companies
          </button>
          {company && (
            <>
              <ChevronRight />
              <button
                className="link truncate"
                onClick={() => go({ company: company.id, account: 0 })}
              >
                {company.name}
              </button>
            </>
          )}
          {account && (
            <>
              <ChevronRight />
              <span className="inline">
                <Net n={account.network} />
                {account.name}
              </span>
            </>
          )}
          {unfiled && (
            <>
              <ChevronRight />
              <span>Unfiled</span>
            </>
          )}
        </div>
        <div className="inline">
          {n > 4 && (
            <button className="link" onClick={() => more(!expanded)}>
              {expanded ? "Show fewer" : "View all " + n}
            </button>
          )}
          {owner && !picker && (
            <button className="link" onClick={() => manage(company?.id)}>
              <Settings2 />
              Manage
            </button>
          )}
        </div>
      </div>
      {!unfiled && (
        <div className="folderlist">
          {company ? (
            <>
              {visible.map((a) => (
                <button
                  key={a.id}
                  aria-pressed={a.id === scope.account}
                  className="folder"
                  onClick={() =>
                    go(
                      a.id === scope.account
                        ? { company: company.id, account: 0 }
                        : { company: 0, account: a.id },
                    )
                  }
                >
                  <Net n={a.network} />
                  <span className="grow">
                    <b className="truncate">{a.name}</b>
                    <small className="truncate">
                      {platforms[a.network]} ·{" "}
                      {files
                        ? countText(counts?.accounts[a.id] || 0)
                        : countText(counts?.account_posts[a.id] || 0, "post")}
                      {!a.enabled ? " · Off" : ""}
                    </small>
                  </span>
                  {a.id === scope.account ? <Check /> : <ChevronRight />}
                </button>
              ))}
              {!list.length && <small>No accounts in this company yet.</small>}
            </>
          ) : (
            <>
              {w.companies.slice(0, expanded ? n : 4).map((c) => (
                <button
                  key={c.id}
                  className="folder"
                  onClick={() => go({ company: c.id, account: 0 })}
                >
                  <Folder className="foldermark" />
                  <span className="grow">
                    <b className="truncate">{c.name}</b>
                    <small>
                      {countText(
                        w.accounts.filter((a) => a.company === c.id).length,
                        "account",
                      )}{" "}
                      ·{" "}
                      {files
                        ? countText(counts?.companies[c.id] || 0)
                        : countText(counts?.company_posts[c.id] || 0, "post")}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {files && (!!counts?.unfiled || !n) && (
                <button onClick={loose} className="folder">
                  <Inbox className="inboxmark" />
                  <span className="grow">
                    <b>Unfiled</b>
                    <small>{countText(counts?.unfiled || 0)}</small>
                  </span>
                  <ChevronRight />
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
function Item({
  item,
  scope,
  network,
  state,
  open,
}: {
  item: CatalogFile | Post;
  scope: Scope;
  network: string;
  state: string;
  open: () => void;
}) {
  const { w } = useHub();
  const file = "kinds" in item;
  const kind = file ? kindOf(item) : item.kind;
  const Icon = kindIcons[kind];
  const caption = file
    ? item.name
    : item.caption || item.filename || "No caption";
  const name = file ? nameOf(item) : item.title;
  const id = file ? item.id : item.media;
  const matches = file ? [] : targets(item, w, scope, network, state);
  const ids = file ? item.accounts : matches.map((d) => d.account);
  const accounts = ids
    .map((i) => w.accounts.find((a) => a.id === i))
    .filter((a) => !!a);
  const companies = file
    ? item.companies
    : [...new Set(accounts.map((a) => a.company))];
  const label = companies
    .map((i) => w.companies.find((c) => c.id === i)?.name)
    .filter(Boolean)
    .join(", ");
  return (
    <button className="asset-card" onClick={open} title={name}>
      <div className="visual">
        {id ? (
          <img alt="" loading="lazy" src={mediaUrl(id, true)} />
        ) : (
          <div className="textshot">
            <FileText />
            {caption || name}
          </div>
        )}
        <span className="kind">
          <Icon />
          {kinds[kind]}
          {file && item.kinds.length > 1 ? " +" + (item.kinds.length - 1) : ""}
        </span>
        {!!item.video && (
          <span className="runtime">
            <Play />
            {duration(item.duration)}
          </span>
        )}
      </div>
      <div className="asset-body">
        <b className="truncate">{name}</b>
        <small className="truncate">{caption}</small>
        <div className="inline asset-owner">
          <span className="badges">
            {accounts.slice(0, 3).map((a) => (
              <Net key={a.id} n={a.network} />
            ))}
          </span>
          <span className="truncate">
            {label || "Unfiled"}
            {accounts.length === 1 && " · " + accounts[0].name}
          </span>
        </div>
      </div>
      <div className="bar asset-foot">
        <small>{when(file ? item.created : item.due, !file)}</small>
        {file ? (
          <small>
            {item.uses
              ? countText(item.uses, "post")
              : (item.size / 1048576).toFixed(2) + " MB"}
          </small>
        ) : (
          <State s={status({ ...item, deliveries: matches })} />
        )}
      </div>
    </button>
  );
}
export default function Library({
  scope,
  setScope,
  onPick,
  openPost,
  reuse,
  refresh = 0,
}: Props) {
  const { w, edit, notify } = useHub();
  const [query, text] = useState(""),
    [kind, setKind] = useState(""),
    [order, sort] = useState("recent"),
    [page, move] = useState(0),
    [rows, layout] = useState(false);
  const [filters, apply] = useState(emptyFilters),
    [working, configure] = useState(emptyFilters),
    [filtering, showFilters] = useState(false);
  const [mode, switchMode] = useState<"files" | "posts">("files"),
    [unfiled, loose] = useState(false);
  const [selected, pick] = useState<CatalogFile>(),
    [editor, modify] = useState<CatalogFile | boolean>(false),
    [v, update] = useState(0);
  const search = useDelay(query),
    ref = useRef<HTMLInputElement>(null);
  const files = mode === "files";
  const tick = v + refresh;
  useEffect(() => {
    update((i) => i + 1);
  }, [w]);
  const folders = useResource<FolderCounts>("/library/folders", tick, true);
  const looseOnly = unfiled && !scope.account && !scope.company && files;
  const params = new URLSearchParams({
    company: String(scope.company),
    account: String(scope.account),
    kind,
    search,
    network: filters.network,
    order,
    limit: String(size),
  });
  if (files) {
    params.set("unfiled", String(looseOnly));
  } else params.set("status", filters.status);
  if (filters.from) params.set("start", dayBoundary(filters.from));
  if (filters.to) params.set("end", dayBoundary(filters.to, true));
  const key = (files ? "/library?" : "/posts?") + params;
  const { data, loading, error } = useResource<Page<CatalogFile | Post>>(
    key + "&offset=" + size * page,
    tick,
    !files,
  );
  const total = data?.total || 0;
  useEffect(() => {
    move(0);
  }, [key]);
  useEffect(() => {
    if (data && page && page * size >= total)
      move(Math.max(0, Math.ceil(total / size) - 1));
  }, [data, page, total]);
  useEffect(() => {
    loose(false);
    if (scope.account) apply((f) => (f.network ? { ...f, network: "" } : f));
  }, [scope]);
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        (onPick || !document.querySelector("dialog[open]"))
      ) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [onPick]);
  function reset() {
    apply(emptyFilters);
    setKind("");
    text("");
    move(0);
    sort("recent");
  }
  function go(s: Scope) {
    loose(false);
    setScope(s.account ? { company: 0, account: s.account } : s);
    move(0);
    if (s.account) apply((f) => ({ ...f, network: "" }));
  }
  function switchTab(tab: "files" | "posts") {
    switchMode(tab);
    loose(false);
    if (tab === "files" && kind === "text") setKind("");
    apply((f) => ({ ...f, status: "", from: "", to: "" }));
    move(0);
  }
  const active = Object.values(filters).filter(Boolean).length;
  function after(s: Scope, m?: Asset) {
    modify(false);
    pick(undefined);
    if (onPick && m) {
      onPick(m);
      return;
    }
    reset();
    go(s);
    switchMode("files");
    update((v) => v + 1);
    notify(m ? "Media uploaded" : "File details saved");
  }
  return (
    <div className={"catalog stack " + (onPick ? "picker" : "")}>
      <div className="bar media-heading">
        {!onPick && <h1>Media library</h1>}
        <div className="row catalog-actions">
          <div className="search">
            <Search />
            <input
              aria-label="Search content"
              ref={ref}
              placeholder="Search content…"
              title="Search names, captions, filenames or accounts"
              maxLength={200}
              value={query}
              onChange={(e) => text(e.target.value)}
            />
            {query ? (
              <button
                className="icon"
                aria-label="Clear search"
                onClick={() => text("")}
              >
                <X />
              </button>
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </div>
          <button
            className={"outline " + (active ? "picked" : "")}
            onClick={() => {
              configure(filters);
              showFilters(true);
            }}
          >
            <SlidersHorizontal />
            Filters {active || ""}
          </button>
          {edit && (
            <button className="primary" onClick={() => modify(true)}>
              <Upload />
              Upload media
            </button>
          )}
        </div>
      </div>
      <Folders
        scope={scope}
        go={go}
        files={files}
        counts={folders.data}
        picker={!!onPick}
        unfiled={looseOnly}
        loose={() => {
          switchTab("files");
          apply(emptyFilters);
          loose(true);
        }}
      />
      <div className="shelf stack">
        <div className="bar">
          <div className="row">
            {!onPick && (
              <div className="shelf-tabs">
                <button aria-pressed={files} onClick={() => switchTab("files")}>
                  <Images />
                  Files
                </button>
                <button
                  aria-pressed={!files}
                  onClick={() => switchTab("posts")}
                >
                  <CalendarDays />
                  Posts
                </button>
              </div>
            )}
            <small aria-live="polite">
              {loading ? "Loading…" : countText(total, files ? "file" : "post")}
            </small>
          </div>
          <div className="inline">
            <Select
              value={order}
              options={[
                { value: "recent", label: "Newest first" },
                { value: "oldest", label: "Oldest first" },
                { value: "name", label: "Name A–Z" },
              ]}
              onChange={(v) => sort(v)}
            />
            <button
              className="icon"
              aria-label="Grid view"
              aria-pressed={!rows}
              onClick={() => layout(false)}
            >
              <LayoutGrid />
            </button>
            <button
              className="icon"
              aria-label="List view"
              aria-pressed={rows}
              onClick={() => layout(true)}
            >
              <Rows3 />
            </button>
          </div>
        </div>
        <div className="row content-tabs">
          <button aria-pressed={!kind} onClick={() => setKind("")}>
            All
          </button>
          {(Object.keys(kinds) as Kind[])
            .filter((k) => !files || k !== "text")
            .map((k) => {
              const I = kindIcons[k];
              return (
                <button
                  key={k}
                  aria-pressed={kind === k}
                  onClick={() => setKind(k === kind ? "" : k)}
                >
                  <I />
                  {kinds[k]}
                </button>
              );
            })}
          {(active > 0 || query || kind) && (
            <button className="link" onClick={reset}>
              Clear filters <X />
            </button>
          )}
        </div>
        {!!active && (
          <div className="row tags">
            {[
              filters.from && "From " + filters.from,
              filters.to && "To " + filters.to,
              states[filters.status],
              platforms[filters.network as keyof typeof platforms],
            ]
              .filter(Boolean)
              .map((f, i) => (
                <span key={i}>{f}</span>
              ))}
          </div>
        )}
        {(error || folders.error) && (
          <p className="err">
            {error || folders.error}{" "}
            <button onClick={() => update(v + 1)}>Retry</button>
          </p>
        )}
        <div className={"asset-grid " + (rows ? "asset-rows" : "")}>
          {data?.items.map((item) => (
            <Item
              item={item}
              key={item.id}
              scope={scope}
              network={filters.network}
              state={filters.status}
              open={() => {
                if ("kinds" in item) {
                  if (onPick) onPick(item);
                  else pick(item);
                } else openPost?.(item);
              }}
            />
          ))}
        </div>
        {!loading && !error && !total && (
          <div className="empty">
            <Images />
            <b>
              {kind || active || query
                ? "No matches in this folder"
                : files
                  ? "No files in this folder yet"
                  : "No posts here yet"}
            </b>
            {kind || active || query ? (
              <button onClick={reset}>Reset search and filters</button>
            ) : (
              <small>
                {files
                  ? "Upload a file here or attach one to a calendar post."
                  : "Posts will appear when you save a draft or schedule content."}
              </small>
            )}
            {scope.company || scope.account || looseOnly ? (
              <button className="outline" onClick={() => go(root)}>
                Browse all companies
              </button>
            ) : null}
          </div>
        )}
        {total > size && (
          <div className="bar">
            <button disabled={!page} onClick={() => move(page - 1)}>
              <ArrowLeft />
              Previous
            </button>
            <small>
              Page {page + 1} of {Math.ceil(total / size)}
            </small>
            <button
              disabled={(page + 1) * size >= total}
              onClick={() => move(page + 1)}
            >
              Next
              <ArrowRight />
            </button>
          </div>
        )}
      </div>
      {filtering && (
        <Modal title="Filter content" close={() => showFilters(false)}>
          <form
            className="pad stack"
            onSubmit={(e) => {
              e.preventDefault();
              apply(working);
              showFilters(false);
            }}
          >
            <b>{files ? "Upload date" : "Calendar date"}</b>
            <div className="pair">
              <label>
                From
                <DatePicker
                  value={working.from}
                  onChange={(v) => configure({ ...working, from: v })}
                />
              </label>
              <label>
                To
                <DatePicker
                  align="right"
                  value={working.to}
                  onChange={(v) => configure({ ...working, to: v })}
                />
              </label>
            </div>
            {!scope.account && !looseOnly && (
              <label>
                Platform
                <Select
                  align="left"
                  value={working.network}
                  options={[
                    { value: "", label: "All platforms" },
                    ...Object.entries(platforms).map(([v, n]) => ({
                      value: v,
                      label: n,
                    })),
                  ]}
                  onChange={(v) => configure({ ...working, network: v })}
                />
              </label>
            )}
            {!files && (
              <label>
                Delivery status
                <select
                  value={working.status}
                  onChange={(e) =>
                    configure({ ...working, status: e.target.value })
                  }
                >
                  <option value="">All statuses</option>
                  {Object.entries(states).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="bar">
              <button type="button" onClick={() => configure(emptyFilters)}>
                Reset
              </button>
              <button className="primary">Apply filters</button>
            </div>
          </form>
        </Modal>
      )}
      {!!editor && (
        <FileEditor
          initial={typeof editor === "boolean" ? undefined : editor}
          scope={scope}
          saved={after}
          close={() => modify(false)}
        />
      )}
      {selected && !editor && (
        <FileDetails
          item={selected}
          close={() => pick(undefined)}
          removed={() => {
            pick(undefined);
            update(v + 1);
            notify("File deleted");
          }}
          modify={() => modify(selected)}
          inspect={(p) => {
            pick(undefined);
            openPost?.(p);
          }}
          reuse={() => {
            pick(undefined);
            reuse?.(selected);
          }}
        />
      )}
    </div>
  );
}
