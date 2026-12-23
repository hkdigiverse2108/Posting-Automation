import { useState } from "react";
import {
  Images,
  Send,
  CalendarPlus,
  Copy,
  Check,
  Trash2,
  Pencil,
  RefreshCw,
} from "lucide-react";
import { api } from "../../services/api";
import type { Scope, Post, Asset, Kind, CatalogFile } from "../../types";
import { iso } from "../../common/date";
import {
  Modal,
  Net,
  Preview,
  State,
  format,
  useHub,
  useJob,
  kinds,
  kindIcons,
  isCompatible,
  usable,
  editable,
} from "./ui";
import { Customise, QuickTimes, zone, timestamp, type Settings } from "./Schedule";
import { DatePicker, TimePicker, Select } from "./DateTimePicker";
import { kindOf, nameOf } from "./fileTools";
import Library from "./Library";
import { UploadButton } from "./MediaFile";

export type Entry = {
  date: string;
  time?: string;
  asset?: Asset;
  kind?: Kind;
  title?: string;
  post?: Post;
  copy?: boolean;
  view?: boolean;
};
export default function Composer({
  entry,
  scope,
  close,
  saved,
}: {
  entry: Entry;
  scope: Scope;
  close: () => void;
  saved: (due?: number) => void;
}) {
  const { w, edit, notify } = useHub();
  const p = entry.post;
  const [custom, setCustom] = useState<Settings>({});
  const [uploading, setUploading] = useState(false);
  const [folder, changeFolder] = useState<Scope>(scope);
  const [view, inspect] = useState(!!entry.view),
    [copy, duplicate] = useState(!!entry.copy),
    [library, pick] = useState(false),
    [customerFilter, setCustomerFilter] = useState<number>(0);
  const init = new Date(Math.ceil((Date.now() + 900000) / 900000) * 900000);
  const [date, setDate] = useState(entry.date),
    [time, setTime] = useState(
      entry.time ||
      (p
        ? new Date(p.due * 1000).toTimeString().slice(0, 5)
        : "18:00"),
    );
  const [kind, setKind] = useState<Kind>(
    p?.kind ||
    entry.kind ||
    (w.accounts.find((a) => a.id === scope.account)?.network === "youtube"
      ? "video"
      : "image"),
  );
  const [title, setTitle] = useState(p?.title || entry.title || ""),
    [caption, setCaption] = useState(p?.caption || ""),
    [media, setMedia] = useState<Asset | undefined>(
      p?.media ? { ...p, id: p.media, name: p.filename } : entry.asset,
    );
  const [ids, setIds] = useState<number[]>(
    p
      ? p.deliveries.map((d) => d.account)
      : w.accounts
        .filter(
          (a) =>
            usable(a, w) &&
            a.id === scope.account &&
            isCompatible(a.network, kind),
        )
        .map((a) => a.id),
  );
  const [privacy, setPrivacy] = useState(p?.privacy || "private"),
    [kids, setKids] = useState(!!p?.kids),
    [q, filter] = useState("");
  const { run, error, err, busy } = useJob();
  const accounts = w.accounts.filter((a) => ids.includes(a.id));
  const common =
    accounts.length && accounts.every((a) => a.company === accounts[0].company)
      ? accounts[0].company
      : 0;
  const destination = accounts.length
    ? { company: common, account: accounts.length === 1 ? accounts[0].id : 0 }
    : scope;
  const yt = accounts.some((a) => a.network === "youtube");
  const withTimes = accounts.some((a) => custom[a.id]?.when !== undefined);
  const limit =
    kind === "story"
      ? 5000
      : Math.min(
        5000,
        ...accounts
          .filter((a) => custom[a.id]?.caption === undefined)
          .map(
            (a) =>
              ({
                x: 280,
                linkedin: 3000,
                instagram: 2200,
                facebook: 5000,
                youtube: 5000,
              })[a.network],
          ),
      );
  const toggle = (id: number) =>
    setIds(ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id]);
  const submit = (action: string) =>
    run(async () => {
      if (accounts.some((a) => !usable(a, w) || !isCompatible(a.network, kind)))
        throw Error("Remove unavailable accounts or choose another post type.");
      if (!title.trim())
        throw Error("Add a title so you can find this post later.");
      const due = timestamp(date, time);
      const overrides = Object.fromEntries(
        accounts
          .filter((a) => custom[a.id])
          .map((a) => {
            const { caption, when } = custom[a.id];
            const [day, t] = (when || "").split("T");
            return [
              a.id,
              {
                caption,
                due: when !== undefined ? timestamp(day, t) : undefined,
              },
            ];
          }),
      );
      if (action === "now" && !ids.length)
        throw Error("Choose at least one destination.");
      if (
        action === "now" &&
        !confirm(
          (w.live ? "Publish" : "Simulate") +
          " now to " +
          ids.length +
          " account(s)?",
        )
      )
        return;
      const updating = p && !copy;
      const r = await api(
        updating ? "/posts/" + p.id : "/posts",
        updating ? "PUT" : "POST",
        {
          title,
          caption,
          kind,
          media: media?.id || null,
          accounts: ids,
          privacy,
          kids,
          action,
          due,
          overrides,
          revision: p?.revision || 0,
        },
      );
      notify(
        action === "draft"
          ? "Draft saved"
          : action === "now"
            ? "Queued for delivery"
            : r.ids.length > 1
              ? r.ids.length + " posts scheduled"
              : "Post scheduled",
      );
      saved(r.due);
    });
  function switchKind(k: Kind) {
    const next = accounts
      .filter((a) => isCompatible(a.network, k))
      .map((a) => a.id);
    if (next.length !== ids.length) {
      setIds(next);
      err(
        "Incompatible destinations were deselected. Review the remaining accounts.",
      );
    } else err("");
    setKind(k);
  }
  const choose = (m: Asset | CatalogFile) => {
    setMedia(m);
    pick(false);
    if (!title)
      setTitle(
        ("kinds" in m ? nameOf(m) : m.name.replace(/\.[^.]+$/, "")).slice(
          0,
          100,
        ),
      );
    if (
      kind !== "story" &&
      Boolean(m.video) !== ["reel", "video"].includes(kind)
    )
      switchKind("kinds" in m ? kindOf(m) : m.video ? "video" : "image");
  };
  const done = () => {
    if (!busy && !uploading) close();
  };
  const outputs = (
    <div className="stack targets">
      {p?.deliveries.map((d) => {
        const a = w.accounts.find((x) => x.id === d.account);
        if (!a) return null;
        return (
          <div key={d.id}>
            <div className="inline">
              <Net n={a.network} />
              <div className="grow truncate">
                <b>{a.name}</b>
                <small>{format(a.network, kind)}</small>
              </div>
              <State s={d.status} />
            </div>
            {d.remote && <small>Provider ID · {d.remote}</small>}
            {d.error && <p className="err">{d.error}</p>}
            {edit && ["failed", "review"].includes(d.status) && (
              <button
                disabled={busy || uploading}
                onClick={() =>
                  confirm(
                    "Check that the post is absent on this account first. Retry now?",
                  ) &&
                  run(async () => {
                    await api("/deliveries/" + d.id + "/retry", "POST");
                    saved();
                  })
                }
              >
                <RefreshCw />
                Retry account
              </button>
            )}
          </div>
        );
      })}
      {p?.deliveries.some((d) => d.status === "submitted") && (
        <small>
          Provider accepted the upload. Processing and visibility must be
          checked on the platform.
        </small>
      )}
    </div>
  );
  const preview = (
    <section className="proof">
      <div className="bar">
        <b>{view ? "Content" : "Preview"}</b>
        <small>{kinds[kind]}</small>
      </div>
      <div className={"preview " + kind}>
        {media ? (
          <Preview m={media} />
        ) : (
          <div className="placeholder">
            {kind === "text" ? (
              <b>{title || "Text post"}</b>
            ) : (
              <>
                <Images />
                <span>Upload or choose media</span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="caption">
        <b>{title || "Untitled post"}</b>
        {caption && <p>{caption}</p>}
      </div>
      {kind === "story" && (
        <small>
          Story captions are internal notes. Include any visible text in the
          media.
        </small>
      )}
      {media && (
        <small>
          {media.name} · {media.width} × {media.height}
          {media.video ? " · " + Math.round(media.duration) + "s" : ""}
        </small>
      )}
      {!view && (
        <div className="stack">
          {accounts.map((a) => (
            <div className="inline" key={a.id}>
              <Net n={a.network} />
              <span className="truncate">{a.name}</span>
              <small>
                {format(a.network, kind)}
                {custom[a.id]?.when &&
                  " · " + custom[a.id].when?.replace("T", " ")}
                {custom[a.id]?.caption !== undefined && " · Custom caption"}
              </small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
  if (view && p)
    return (
      <Modal title="Post details" close={done} wide>
        <div className="split">
          <section className="stack pad" style={{ height: "660px", overflowY: "auto" }}>
            <h2>
              {new Date(p.due * 1000).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </h2>
            <small>
              {zone}
              {yt ? " · YouTube " + privacy : ""}
            </small>
            {outputs}
            {error && <p className="err">{error}</p>}
          </section>
          {preview}
        </div>
        {edit && (
          <div className="foot">
            {editable(p) && (
              <button
                className="danger"
                onClick={() =>
                  confirm(
                    "Remove this draft or cancel all scheduled deliveries?",
                  ) &&
                  run(async () => {
                    await api(
                      "/posts/" + p.id + "?revision=" + p.revision,
                      "DELETE",
                    );
                    saved();
                  })
                }
              >
                <Trash2 />
                Delete
              </button>
            )}
            <button
              onClick={() => {
                duplicate(true);
                inspect(false);
                setDate(iso(init));
                setTime(init.toTimeString().slice(0, 5));
              }}
            >
              <Copy />
              Duplicate
            </button>
            {editable(p) && (
              <button className="dark" onClick={() => inspect(false)}>
                <Pencil />
                Edit post
              </button>
            )}
          </div>
        )}
      </Modal>
    );
  return (
    <Modal
      title={p && !copy ? "Edit post" : copy ? "Duplicate post" : "Create post"}
      close={done}
      wide
    >
      <div className="split">
        <section className="stack pad" style={{ height: "660px", overflowY: "auto" }}>
          <div className="types">
            {(Object.keys(kinds) as Kind[]).map((k) => {
              const I = kindIcons[k];
              return (
                <button
                  key={k}
                  disabled={busy || uploading}
                  aria-pressed={k === kind}
                  onClick={() => {
                    switchKind(k);
                    if (
                      k === "text" ||
                      (media &&
                        k !== "story" &&
                        !!media.video !== (k !== "image"))
                    )
                      setMedia(undefined);
                  }}
                >
                  <I />
                  {kinds[k]}
                </button>
              );
            })}
          </div>
          <div className="stack">
            <div className="split" style={{ gap: "12px" }}>
              <label>
                Date
                <DatePicker value={date} onChange={setDate} />
              </label>
              <label>
                Time
                <TimePicker value={time} onChange={setTime} />
              </label>
            </div>
            <QuickTimes day={date} onSelect={setTime} />
            <small>
              {zone} ·{" "}
              {w.live ? "Live publishing" : "Sandbox · no public posts"}
            </small>
          </div>
          <label>
            {yt ? "YouTube title / calendar title" : "Calendar title"}
            <input
              placeholder="e.g. Winter collection launch"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
            />
          </label>
          <div>
            <div className="bar" style={{ gap: "8px" }}>
              <b>Publish to · {ids.length}</b>
              <div className="row" style={{ gap: "8px", alignItems: "center" }}>
                {!!ids.length && (
                  <button className="link" onClick={() => setIds([])}>
                    Clear selection
                  </button>
                )}
                <Select
                  value={customerFilter}
                  options={[
                    { value: 0, label: "All companies" },
                    ...w.companies.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                  onChange={(val) => {
                    const cid = Number(val);
                    setCustomerFilter(cid);
                    if (cid) {
                      const compIds = w.accounts
                        .filter(
                          (a) =>
                            a.company === cid &&
                            usable(a, w) &&
                            isCompatible(a.network, kind),
                        )
                        .map((a) => a.id);
                      setIds(compIds);
                    }
                  }}
                />
              </div>
            </div>
            {w.accounts.length > 5 && (
              <input
                placeholder="Find company or account"
                value={q}
                onChange={(e) => filter(e.target.value)}
              />
            )}
            <div className="targets">
              {[...w.companies]
                .filter((g) => !customerFilter || g.id === customerFilter)
                .sort(
                  (a, b) =>
                    Number(
                      b.id ===
                      (scope.company ||
                        w.accounts.find((x) => x.id === scope.account)
                          ?.company),
                    ) -
                    Number(
                      a.id ===
                      (scope.company ||
                        w.accounts.find((x) => x.id === scope.account)
                          ?.company),
                    ),
                )
                .map((g) => {
                  const list = w.accounts.filter(
                    (a) =>
                      a.company === g.id &&
                      (usable(a, w) || ids.includes(a.id)) &&
                      (g.name + a.name + a.network)
                        .toLowerCase()
                        .includes(q.toLowerCase()),
                  );
                  if (!list.length) return null;
                  const enabled = list
                    .filter(
                      (a) => isCompatible(a.network, kind) && usable(a, w),
                    )
                    .map((a) => a.id);
                  return (
                    <div key={g.id}>
                      <div className="bar">
                        <b>{g.name}</b>
                        <button
                          className="link"
                          disabled={!enabled.length}
                          onClick={() =>
                            setIds(
                              enabled.every((id) => ids.includes(id))
                                ? ids.filter((id) => !enabled.includes(id))
                                : [...new Set([...ids, ...enabled])],
                            )
                          }
                        >
                          {enabled.length > 0 &&
                            enabled.every((id) => ids.includes(id))
                            ? "Clear group"
                            : "Select all"}
                        </button>
                      </div>
                      <div className="row">
                        {list.map((a) => {
                          const invalid =
                            !usable(a, w) || !isCompatible(a.network, kind);
                          return (
                            <button
                              key={a.id}
                              className={"choice " + (invalid ? "invalid" : "")}
                              disabled={invalid && !ids.includes(a.id)}
                              aria-pressed={ids.includes(a.id)}
                              onClick={() => toggle(a.id)}
                            >
                              <Net n={a.network} />
                              {a.name}
                              {ids.includes(a.id) && <Check />}
                              {invalid ? " · unavailable" : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
            </div>
            {!w.accounts.some((a) => usable(a, w)) && (
              <small>
                Save a draft or add accounts from the sidebar first.
              </small>
            )}
            {kind === "story" && (
              <small>Facebook Pages and Instagram Business only.</small>
            )}
            {kind === "reel" && (
              <small>
                Use vertical MP4. Facebook reels require 9:16, 540 × 960 or
                higher and 4–60 seconds.
              </small>
            )}
          </div>
          {kind !== "text" && (
            <div>
              <div className="row">
                <button
                  disabled={busy || uploading}
                  onClick={() => {
                    changeFolder(destination);
                    pick(true);
                  }}
                >
                  <Images />
                  Library
                </button>
                {media && (
                  <button
                    aria-label="Remove attachment"
                    onClick={() => setMedia(undefined)}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
              <small>
                {kind === "story"
                  ? "Photo or MP4"
                  : kind === "image"
                    ? "JPG, PNG, WebP"
                    : "MP4 · H.264 / AAC"}{" "}
                · {w.limit} MB max
              </small>
            </div>
          )}
          <label>
            <span className="bar">
              {kind === "story"
                ? "Story notes"
                : kind === "text"
                  ? "Post text"
                  : "Caption"}
              <small className={caption.length > limit ? "err" : ""}>
                {caption.length} / {limit}
              </small>
            </span>
            <textarea
              rows={4}
              placeholder="Write your content…"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </label>
          {yt && (
            <div className="stack">
              <label>
                YouTube visibility
                <select
                  value={privacy}
                  onChange={(e) => setPrivacy(e.target.value)}
                >
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </select>
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={kids}
                  onChange={(e) => setKids(e.target.checked)}
                />
                Made for kids
              </label>
              <small>
                By submitting to YouTube, you agree to the{" "}
                <a
                  target="_blank"
                  rel="noreferrer"
                  href="https://www.youtube.com/t/terms"
                >
                  YouTube Terms of Service
                </a>
                . Only upload content you have rights to use.
              </small>
            </div>
          )}
          <Customise
            accounts={accounts}
            values={custom}
            update={setCustom}
            date={date}
            time={time}
            caption={caption}
            story={kind === "story"}
          />
          {withTimes && (
            <small>Clear custom times to publish immediately.</small>
          )}
        </section>
        {preview}
      </div>
      <div className="foot">
        {error && (
          <p role="alert" className="err">
            {error}
          </p>
        )}
        <button disabled={busy || uploading} onClick={() => submit("draft")}>
          Save draft
        </button>
        <button
          disabled={busy || uploading || withTimes}
          onClick={() => submit("now")}
        >
          <Send />
          {w.live ? "Post now" : "Simulate now"}
        </button>
        <button
          className="primary"
          disabled={busy || uploading}
          onClick={() => submit("schedule")}
        >
          <CalendarPlus />
          Schedule
        </button>
      </div>
      {library && (
        <Modal wide title="Choose media" close={() => pick(false)}>
          <div className="pad">
            <Library scope={folder} setScope={changeFolder} onPick={choose} />
          </div>
        </Modal>
      )}
    </Modal>
  );
}
