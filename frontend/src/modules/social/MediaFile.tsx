import { useEffect, useRef, useState } from "react";
import {
  Upload,
  Trash2,
  ChevronRight,
  Plus,
  Pencil,
  Check,
  Download,
  CloudUpload,
} from "lucide-react";
import { api } from "../../services/api";
import {
  useHub,
  Preview,
  Modal,
  Net,
  State,
  useJob,
  platforms,
  kinds,
  mediaUrl,
  status,
} from "./ui";
import type { Kind, Asset, CatalogFile, Scope, Post } from "../../types";
import {
  nameOf,
  source,
  when,
  countText,
  useResource,
  type Page,
} from "./fileTools";
const videoAccept = "video/mp4,video/quicktime,.mov";
const accept = "image/jpeg,image/png,image/webp," + videoAccept;
const isVideoName = (name?: string) => /\.(mp4|mov)$/i.test(name || "");

export function UploadButton({
  done,
  disabled = false,
  kind,
  scope,
  onBusy,
}: {
  done: (item: Asset) => void;
  disabled?: boolean;
  kind: Kind;
  scope: Scope;
  onBusy: (busy: boolean) => void;
}) {
  const { w } = useHub();
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useJob();
  const types =
    kind === "story"
      ? accept
      : kind === "image"
        ? "image/jpeg,image/png,image/webp"
        : videoAccept;
  return (
    <div>
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Media file"
        accept={types}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          run(async () => {
            if (file.size > w.limit * 1024 ** 2)
              throw Error("File exceeds " + w.limit + " MB.");
            const data = new FormData();
            data.set("file", file);
            const params = new URLSearchParams({
              company: String(scope.company),
              account: String(scope.account),
              kind,
            });
            onBusy(true);
            try {
              done(await api("/media?" + params, "POST", data));
            } finally {
              onBusy(false);
            }
          });
        }}
      />
      <button
        className="dark"
        type="button"
        disabled={disabled || busy}
        onClick={() => input.current?.click()}
      >
        <Upload />
        {busy ? "Uploading…" : "Upload media"}
      </button>
      {error && <p className="err">{error}</p>}
    </div>
  );
}

type EditorProps = {
  initial?: CatalogFile;
  scope: Scope;
  close: () => void;
  saved: (s: Scope, m?: Asset) => void;
};
export function FileEditor({ initial, scope, close, saved }: EditorProps) {
  const { w } = useHub();
  const [target, setTarget] = useState<Scope>(
    initial ? { company: initial.company, account: initial.account } : scope,
  );
  const company = source(w, target);
  const [title, setTitle] = useState(initial?.title || ""),
    [kind, choose] = useState<Kind | "">(initial?.kind || "");
  const [file, select] = useState<File>(),
    [url, setUrl] = useState("");
  const { busy, run, error, err } = useJob();
  const video = initial
    ? !!initial.video
    : isVideoName(file?.name);
  useEffect(() => {
    if (file) {
      const u = URL.createObjectURL(file);
      setUrl(u);
      return () => URL.revokeObjectURL(u);
    }
  }, [file]);
  function load(f?: File) {
    if (!f) return;
    if (f.size > w.limit * 1024 ** 2) {
      err("File exceeds " + w.limit + " MB.");
      return;
    }
    err("");
    select(f);
    setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 150));
    choose(isVideoName(f.name) ? "video" : "image");
  }
  function submit() {
    run(async () => {
      const metadata = {
        title: title.trim(),
        company,
        account: target.account,
        kind,
      };
      if (initial) {
        await api("/media/" + initial.id, "PUT", {
          ...metadata,
          revision: initial.revision,
        });
        saved(target);
      } else if (file) {
        const form = new FormData();
        form.set("file", file);
        const params = new URLSearchParams({
          kind,
          company: String(company),
          account: String(target.account),
          title: metadata.title,
        });
        const asset = await api<Asset>("/media?" + params, "POST", form);
        saved(target, asset);
      }
    });
  }
  return (
    <Modal
      wide
      title={initial ? "Organise file" : "Upload media"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset className="filing" disabled={busy}>
          <div className="stack">
            {initial ? (
              <div className="preview">
                <Preview m={initial} />
              </div>
            ) : (
              <>
                <div
                  className="dropbox"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!busy) load(e.dataTransfer.files[0]);
                  }}
                >
                  {file && url ? (
                    video ? (
                      <video controls playsInline src={url} />
                    ) : (
                      <img alt={file.name} src={url} />
                    )
                  ) : (
                    <>
                      <CloudUpload />
                      <b>Drop a file here</b>
                      <small>JPG, PNG, WebP or MP4 · up to {w.limit} MB</small>
                    </>
                  )}
                  <label className="filebrowse">
                    <input
                      type="file"
                      aria-label="Choose file"
                      accept={accept}
                      onChange={(e) => {
                        load(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    {file ? "Choose another file" : "Choose file"}
                  </label>
                </div>
              </>
            )}
            <small className="truncate">
              {initial?.name ||
                file?.name ||
                "Videos require H.264 and AAC or no audio."}
            </small>
          </div>
          <div className="stack">
            <label>
              Content name
              <input
                value={title}
                maxLength={150}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Use the original filename"
              />
            </label>
            <label>
              Company
              <select
                aria-label="Company"
                value={company}
                onChange={(e) =>
                  setTarget({ company: +e.target.value, account: 0 })
                }
              >
                <option value={0}>Unfiled</option>
                {w.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Account
              <select
                aria-label="Account"
                value={target.account}
                disabled={!company}
                onChange={(e) =>
                  setTarget({ company, account: +e.target.value })
                }
              >
                <option value={0}>
                  {company ? "Company folder only" : "Choose a company first"}
                </option>
                {w.accounts
                  .filter((a) => a.company === company)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {platforms[a.network]} · {a.name}
                      {!a.enabled && " (off)"}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Content type
              <select
                aria-label="Content type"
                disabled={!initial && !file}
                value={kind}
                onChange={(e) => choose(e.target.value as Kind | "")}
              >
                <option value="">Automatic</option>
                {(video ? ["video", "reel", "story"] : ["image", "story"]).map(
                  (k) => (
                    <option value={k} key={k}>
                      {kinds[k as Kind]}
                    </option>
                  ),
                )}
              </select>
            </label>
            <small>
              {initial?.uses
                ? "The file will also appear under every account that uses it. Editing these details keeps existing posts unchanged."
                : "Filing a file here does not publish it."}
            </small>
          </div>
        </fieldset>
        <div className="foot">
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || (!file && !initial)}>
            {initial ? <Check /> : <Upload />}
            {busy ? "Saving…" : initial ? "Save changes" : "Upload file"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function FileDetails({
  item,
  close,
  removed,
  modify,
  reuse,
  inspect,
}: {
  item: CatalogFile;
  close: () => void;
  removed: () => void;
  modify: () => void;
  reuse: () => void;
  inspect: (p: Post) => void;
}) {
  const { w, edit } = useHub();
  const { busy, run, error } = useJob();
  const [page, setPage] = useState(0);
  const history = useResource<Page<Post>>(
    "/posts?media=" + item.id + "&order=recent&limit=5&offset=" + page * 5,
    0,
    true,
  );
  const account = w.accounts.find((a) => a.id === item.account);
  const company = w.companies.find((g) => g.id === source(w, item));
  const used = history.data?.total ?? item.uses;
  return (
    <Modal title={nameOf(item)} close={close} wide>
      <div className="fileview">
        <div className="stack">
          <div className="preview">
            <Preview m={item} />
          </div>
          <div>
            <b className="truncate">{item.name}</b>
            <small>
              {item.width} × {item.height} · {(item.size / 1048576).toFixed(2)}{" "}
              MB · Uploaded {when(item.created)}
            </small>
          </div>
          <div className="inline">
            <small>Home folder</small>
            <b>{company?.name || (used ? "Automatic" : "Unfiled")}</b>
            {account && (
              <>
                <Net n={account.network} />
                <b>{account.name}</b>
              </>
            )}
          </div>
        </div>
        <section className="stack">
          <h2>{countText(used, "linked post")}</h2>
          {history.error && <p className="err">{history.error}</p>}
          {history.data?.items.map((p) => (
            <button key={p.id} className="usage" onClick={() => inspect(p)}>
              <div className="bar">
                <small>
                  {kinds[p.kind]} · {when(p.due, true)}
                </small>
                <State s={status(p)} />
              </div>
              <b>{p.title}</b>
              {p.caption && <p>{p.caption}</p>}
              <div className="inline">
                <span className="row">
                  {p.deliveries.map((d) => {
                    const a = w.accounts.find((x) => x.id === d.account);
                    return (
                      a && (
                        <span className="inline" key={d.id}>
                          <Net n={a.network} />
                          {a.name}
                        </span>
                      )
                    );
                  })}
                </span>
                <ChevronRight />
              </div>
            </button>
          ))}
          {!used && <small>This file has no linked calendar posts yet.</small>}
          {used > 5 && (
            <div className="row">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button
                disabled={(page + 1) * 5 >= used}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
          {!!used && (
            <small>
              All uses of this file are shown here. Linked files stay in the
              library while a post references them.
            </small>
          )}
        </section>
      </div>
      <div className="foot">
        {error && <p className="err">{error}</p>}
        {edit && !used && (
          <button
            disabled={busy}
            className="danger"
            onClick={() =>
              confirm("Delete this unused file permanently?") &&
              run(async () => {
                await api("/media/" + item.id, "DELETE");
                removed();
              })
            }
          >
            <Trash2 />
            Delete
          </button>
        )}
        <a
          className="download"
          href={mediaUrl(item.id)}
          download={
            item.name.replace(/\.[^.]+$/, "") + (item.video ? ".mp4" : ".jpg")
          }
        >
          <Download />
          Download
        </a>
        {edit && (
          <>
            <button onClick={modify}>
              <Pencil />
              Organise
            </button>
            <button className="primary" onClick={reuse}>
              <Plus />
              Create post
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
