import { useEffect, useRef, useState } from "react";
import EmojiPicker, { EmojiStyle } from "emoji-picker-react";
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
import { ConfirmModal } from "../../components/ui/ConfirmModal";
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
  platforms,
} from "./ui";
import { Customise, QuickTimes, zone, timestamp, defaultTimeForDate, type Settings } from "./Schedule";
import { DatePicker, TimePicker, Select } from "./DateTimePicker";
import { computeRestrictions, validateAttachments } from "./platformRules";
import { kindOf, nameOf } from "./fileTools";
import Library from "./Library";
import { UploadButton } from "./MediaFile";

export type Entry = {
  date: string;
  time?: string;
  asset?: Asset;
  extraAssets?: Asset[];
  kind?: Kind;
  title?: string;
  caption?: string;
  thumbnail?: string;
  hrms_content_id?: string;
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
  const [accountSettings, setAccountSettings] = useState<
    Record<number, Record<string, string | boolean>>
  >(() => {
    const raw = (p as { settings?: Record<string, Record<string, string | boolean>> } | undefined)?.settings;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<number, Record<string, string | boolean>> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === "object") out[Number(k)] = v;
    }
    return out;
  });
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [folder, changeFolder] = useState<Scope>(scope);
  const [view, inspect] = useState(!!entry.view),
    [copy, duplicate] = useState(!!entry.copy),
    [library, pick] = useState(false),
    [customerFilter, setCustomerFilter] = useState<number>(scope.company || 0),
    [browseOpen, setBrowseOpen] = useState(false),
    [browseQuery, setBrowseQuery] = useState(""),
    [browseNetwork, setBrowseNetwork] = useState<string>("all");
  const init = new Date(Math.ceil((Date.now() + 900000) / 900000) * 900000);
  const [date, setDate] = useState(entry.date),
    [time, setTime] = useState(
      entry.time ||
      (p
        ? new Date(p.due * 1000).toTimeString().slice(0, 5)
        : defaultTimeForDate(entry.date)),
    );
  const [kind, setKind] = useState<Kind>(
    p?.kind ||
    entry.kind ||
    (w.accounts.find((a) => a.id === scope.account)?.network === "youtube"
      ? "video"
      : "image"),
  );
  const [title, setTitle] = useState(p?.title || entry.title || ""),
    [caption, setCaption] = useState(p?.caption || entry.caption || ""),
    [media, setMedia] = useState<Asset | undefined>(
      p?.media ? { ...p, id: p.media, name: p.filename } : entry.asset,
    ),
    [extraMedia, setExtraMedia] = useState<Asset[]>(() => {
      if (entry.extraAssets?.length) return entry.extraAssets;
      const raw = (p as { media_ids?: string | string[] } | undefined)?.media_ids;
      const list: string[] = Array.isArray(raw)
        ? raw
        : typeof raw === "string" && raw.startsWith("[")
          ? (() => {
              try {
                return JSON.parse(raw);
              } catch {
                return [];
              }
            })()
          : [];
      return list
        .filter((mid) => mid && mid !== p?.media)
        .map((mid) => ({
          id: mid,
          name: p?.filename || "Slide",
          video: 0,
          size: 0,
          width: p?.width || 0,
          height: p?.height || 0,
          duration: 0,
          created: 0,
        }));
    }),
    [libraryMode, setLibraryMode] = useState<"main" | "add">("main"),
    [previewIdx, setPreviewIdx] = useState(0),
    [dragIdx, setDragIdx] = useState<number | null>(null),
    [rightTab, setRightTab] = useState<"preview" | "thumbnail">("preview"),
    [alsoStory, setAlsoStory] = useState(() =>
      Boolean(
        (p as { has_story?: boolean } | undefined)?.has_story ||
          (p?.settings as Record<string, unknown> | undefined)?.also_story,
      ),
    ),
    [storySlides, setStorySlides] = useState<"first" | "all">("first"),
    [aiBusy, setAiBusy] = useState(false);
  const [ids, setIds] = useState<number[]>(
    p
      ? p.deliveries.map((d) => d.account)
      : w.accounts
        .filter(
          (a) =>
            usable(a, w) &&
            (scope.account > 0
              ? a.id === scope.account
              : scope.company > 0 && a.company === scope.company) &&
            isCompatible(a.network, kind),
        )
        .map((a) => a.id),
  );
  const [privacy, setPrivacy] = useState(p?.privacy || "private"),
    [kids, setKids] = useState(!!p?.kids),
    [thumbnail, setThumbnail] = useState(
      (p as { thumbnail?: string } | undefined)?.thumbnail || entry.thumbnail || "",
    ),
    [defaultThumb, setDefaultThumb] = useState(""),
    [thumbModal, setThumbModal] = useState(false),
    [videoFrames, setVideoFrames] = useState<string[]>([]),
    [extractingFrames, setExtractingFrames] = useState(false),
    [scrubTime, setScrubTime] = useState(0),
    [scrubDuration, setScrubDuration] = useState(1),
    scrubberVideoRef = useRef<HTMLVideoElement>(null),
    [q, filter] = useState("");
  const initialIds = useRef<number[]>(ids);
  const initialTime = useRef<string>(time);
  const isDirty = Boolean(
    title !== (p?.title || entry.title || "") ||
      caption !== (p?.caption || "") ||
      media?.id !== (p?.media || entry.asset?.id) ||
      extraMedia.length > 0 ||
      thumbnail !== ((p as { thumbnail?: string } | undefined)?.thumbnail || "") ||
      date !== entry.date ||
      time !== initialTime.current ||
      JSON.stringify(ids) !== JSON.stringify(initialIds.current) ||
      Object.keys(custom).length > 0 ||
      Object.keys(accountSettings).length > 0,
  );
  useEffect(() => {
    if (!media?.video) {
      setDefaultThumb("");
      return;
    }
    let cancelled = false;
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "metadata";
    video.src = `/api/media/${media.id}`;
    video.onloadedmetadata = () => {
      if (cancelled) return;
      video.currentTime = Math.min(0.5, (video.duration || 1) * 0.1);
    };
    video.onseeked = () => {
      if (cancelled) return;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 360;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        setDefaultThumb(canvas.toDataURL("image/jpeg", 0.85));
      }
    };
    return () => {
      cancelled = true;
    };
  }, [media?.id, media?.video]);
  const openVideoScrubber = () => {
    if (!media) return;
    setScrubTime(0);
    setScrubDuration(media.duration || 1);
    setThumbModal(true);
    setExtractingFrames(true);
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.src = `/api/media/${media.id}`;
    video.onloadedmetadata = async () => {
      const dur = video.duration || 1;
      setScrubDuration(dur);
      const count = 8;
      const times = Array.from({ length: count }, (_, idx) => (dur * (idx + 0.5)) / count);
      const frames: string[] = [];
      const canvas = document.createElement("canvas");
      for (const t of times) {
        await new Promise<void>((res) => {
          video.currentTime = t;
          video.onseeked = () => {
            canvas.width = video.videoWidth || 320;
            canvas.height = video.videoHeight || 180;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              frames.push(canvas.toDataURL("image/jpeg", 0.75));
            }
            res();
          };
        });
      }
      setVideoFrames(frames);
      setExtractingFrames(false);
    };
    video.onerror = () => setExtractingFrames(false);
  };
  const captureCurrentScrubberFrame = () => {
    const v = scrubberVideoRef.current;
    if (!v) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth || 640;
    canvas.height = v.videoHeight || 360;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      setThumbnail(canvas.toDataURL("image/jpeg", 0.9));
      setThumbModal(false);
    }
  };
  useEffect(() => {
    if (!ids.length) return;
    setAccountSettings((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const accId of ids) {
        if (next[accId]) continue;
        const acc = w.accounts.find((a) => a.id === accId);
        if (!acc) continue;
        const comp = w.companies.find((c) => c.id === acc.company);
        const bs = comp?.settings;
        if (!bs) continue;
        const initAcc: Record<string, string | boolean> = {};
        if (acc.network === "instagram" && bs.ig_collaborators) {
          initAcc.collaborators = bs.ig_collaborators;
        } else if (acc.network === "youtube") {
          if (bs.yt_tags) initAcc.tags = bs.yt_tags;
          if (bs.yt_category) initAcc.categoryId = bs.yt_category;
        } else if (acc.network === "x" && bs.th_reply_control) {
          initAcc.replyControl = bs.th_reply_control;
        } else if (acc.network === "linkedin" && bs.li_visibility) {
          initAcc.visibility = bs.li_visibility;
        }
        if (Object.keys(initAcc).length > 0) {
          next[accId] = initAcc;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [ids, w.accounts, w.companies]);
  const { run, error, err, busy } = useJob();
  const accounts = w.accounts.filter((a) => ids.includes(a.id));
  const allCustomCaptions =
    accounts.length > 0 &&
    accounts.every((a) => custom[a.id]?.caption !== undefined);
  const restrictions = computeRestrictions(
    accounts.map((a) => a.network),
    kind,
  );
  const common =
    accounts.length && accounts.every((a) => a.company === accounts[0].company)
      ? accounts[0].company
      : 0;
  const destination = accounts.length
    ? { company: common, account: accounts.length === 1 ? accounts[0].id : 0 }
    : scope;
  const yt = accounts.some((a) => a.network === "youtube");
  const withTimes = accounts.some((a) => custom[a.id]?.when !== undefined);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [pinBoards, setPinBoards] = useState<
    Record<number, { id: string; name: string }[]>
  >({});
  useEffect(() => {
    for (const accId of ids) {
      const acc = w.accounts.find((a) => a.id === accId);
      if (acc?.network === "pinterest" && !pinBoards[acc.id]) {
        api<{ items: { id: string; name: string }[] }>(
          `/accounts/${acc.id}/pinterest-boards`,
        )
          .then((res) =>
            setPinBoards((prev) => ({ ...prev, [acc.id]: res.items || [] })),
          )
          .catch(() =>
            setPinBoards((prev) => ({ ...prev, [acc.id]: [] })),
          );
      }
    }
  }, [ids, w.accounts]);
  const [storyStats, setStoryStats] = useState<
    Record<number, { loading?: boolean; metrics?: Record<string, number>; note?: string }>
  >({});
  const platformLimits: Record<string, number> = {
    x: 500,
    linkedin: 3000,
    instagram: 2200,
    facebook: 63206,
    youtube: 5000,
  };
  const trimToLimit = (text: string, max: number) => {
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const lastBreak = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf(" "));
    return (lastBreak > max * 0.6 ? cut.slice(0, lastBreak) : cut).trimEnd();
  };
  const limit =
    kind === "story"
      ? 5000
      : Math.min(
        63206,
        ...accounts
          .filter((a) => custom[a.id]?.caption === undefined)
          .map((a) => platformLimits[a.network] ?? 5000),
      );
  const overLimitAccounts =
    kind === "story"
      ? []
      : accounts.filter((a) => {
          const text = custom[a.id]?.caption ?? caption;
          const max = platformLimits[a.network] ?? 5000;
          return text.length > max;
        });
  const autoTrimOverLimit = () => {
    setCustom((prev) => {
      const next = { ...prev };
      for (const a of overLimitAccounts) {
        const currentText = prev[a.id]?.caption ?? caption;
        const max = platformLimits[a.network] ?? 5000;
        next[a.id] = {
          ...(prev[a.id] || {}),
          caption: trimToLimit(currentText, max),
        };
      }
      return next;
    });
    err("");
  };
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
          thumbnail,
          media_ids: media ? [media.id, ...extraMedia.map((x) => x.id)] : [],
          settings: accountSettings,
          also_story: alsoStory,
          story_slides: storySlides,
          hrms_content_id: entry.hrms_content_id || "",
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
    if (k !== "video" && k !== "reel") setRightTab("preview");
    setKind(k);
  }
  const choose = (m: Asset | CatalogFile) => {
    if (libraryMode === "add") {
      setExtraMedia((prev) =>
        prev.some((x) => x.id === m.id) || media?.id === m.id ? prev : [...prev, m],
      );
      setLibraryMode("main");
      pick(false);
      return;
    }
    setMedia(m);
    setExtraMedia([]);
    setPreviewIdx(0);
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
            {d.remote && (
              <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <small style={{ wordBreak: "break-all" }}>
                  {d.remote.startsWith("http") ? d.remote : `Provider ID · ${d.remote}`}
                </small>
                {d.remote.startsWith("http") && (
                  <a
                    href={d.remote}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="chip"
                    style={{ fontSize: "12px", textDecoration: "none" }}
                  >
                    {kind === "story" ? "View Story" : "Open"}
                  </a>
                )}
                {kind === "story" &&
                  ["published", "submitted"].includes(d.status) &&
                  a.network === "instagram" && (
                    <button
                      type="button"
                      className="chip"
                      style={{ fontSize: "12px" }}
                      disabled={storyStats[d.id]?.loading}
                      onClick={async () => {
                        setStoryStats((prev) => ({ ...prev, [d.id]: { loading: true } }));
                        try {
                          const res = await api<{
                            available: boolean;
                            metrics?: Record<string, number>;
                            note?: string;
                          }>(`/deliveries/${d.id}/story-insights`);
                          setStoryStats((prev) => ({
                            ...prev,
                            [d.id]: {
                              metrics: res.available ? res.metrics : undefined,
                              note: res.note,
                            },
                          }));
                        } catch (x) {
                          setStoryStats((prev) => ({
                            ...prev,
                            [d.id]: { note: (x as Error).message },
                          }));
                        }
                      }}
                    >
                      {storyStats[d.id]?.loading ? "Loading…" : "Story Insights"}
                    </button>
                  )}
              </div>
            )}
            {storyStats[d.id]?.metrics && (
              <div className="row" style={{ gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
                {Object.entries(storyStats[d.id].metrics || {}).map(([k, v]) => (
                  <span key={k} className="chip" style={{ fontSize: "11.5px" }}>
                    {k}: <b>{v}</b>
                  </span>
                ))}
              </div>
            )}
            {storyStats[d.id]?.note && !storyStats[d.id]?.metrics && (
              <small style={{ opacity: 0.75 }}>{storyStats[d.id].note}</small>
            )}
            {d.error && <p className="err">{d.error}</p>}
            {edit && ["failed", "review"].includes(d.status) && (
              <button
                disabled={busy || uploading}
                onClick={() =>
                  setConfirmState({
                    title: "Retry Delivery",
                    message: "Check that the post is absent on this account first. Retry now?",
                    confirmLabel: "Retry",
                    onConfirm: () => {
                      setConfirmState(null);
                      run(async () => {
                        await api("/deliveries/" + d.id + "/retry", "POST");
                        saved();
                      });
                    },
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
        <div
          className="row"
          style={{
            gap: "2px",
            padding: "3px",
            borderRadius: "10px",
            background: "var(--soft, #f3efe6)",
            border: "1px solid var(--line, #e7e2d8)",
          }}
        >
          <button
            type="button"
            className={rightTab === "preview" ? "" : "link"}
            style={{
              padding: "5px 12px",
              fontSize: "12.5px",
              borderRadius: "7px",
              background: rightTab === "preview" ? "var(--card, #fff)" : "transparent",
              color: "var(--ink, #1c1917)",
              fontWeight: rightTab === "preview" ? 600 : 500,
              boxShadow: rightTab === "preview" ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
            }}
            onClick={() => setRightTab("preview")}
          >
            {view ? "Content" : "Preview"}
          </button>
          {(kind === "video" || kind === "reel") && (
            <button
              type="button"
              className={rightTab === "thumbnail" ? "" : "link"}
              style={{
                padding: "5px 12px",
                fontSize: "12.5px",
                borderRadius: "7px",
                background: rightTab === "thumbnail" ? "var(--card, #fff)" : "transparent",
                color: "var(--ink, #1c1917)",
                fontWeight: rightTab === "thumbnail" ? 600 : 500,
                boxShadow: rightTab === "thumbnail" ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
              }}
              onClick={() => setRightTab("thumbnail")}
            >
              Thumbnail
            </button>
          )}
        </div>
        <small>{kinds[kind]}</small>
      </div>
      {rightTab === "thumbnail" && (kind === "video" || kind === "reel") ? (
        <div
          className="stack"
          style={{
            gap: "12px",
            padding: "12px",
            borderRadius: "12px",
            border: "1px solid var(--line, #e7e2d8)",
            background: "var(--card, #ffffff)",
          }}
        >
          <div className="bar" style={{ padding: 0 }}>
            <b style={{ fontSize: "13px" }}>Thumbnail / Cover</b>
            <small style={{ opacity: 0.7 }}>
              {thumbnail ? "Custom cover" : defaultThumb ? "Auto preview" : "Optional"}
            </small>
          </div>
          {(thumbnail || defaultThumb) ? (
            <div
              style={{
                width: "100%",
                height: "320px",
                borderRadius: "10px",
                background: "#181614",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                border: "1px solid var(--line, #e7e2d8)",
              }}
            >
              <img
                src={thumbnail || defaultThumb}
                alt="Post thumbnail cover"
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  width: "auto",
                  height: "auto",
                  objectFit: "contain",
                  display: "block",
                }}
              />
            </div>
          ) : (
            <div
              style={{
                width: "100%",
                height: "220px",
                borderRadius: "10px",
                background: "var(--soft, #f3efe6)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "13px",
                opacity: 0.75,
              }}
            >
              Upload a video or cover image to preview thumbnail
            </div>
          )}
          <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <label
              className="outline"
              style={{
                padding: "6px 12px",
                fontSize: "12.5px",
                borderRadius: "8px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                border: "1px solid var(--line, #e7e2d8)",
              }}
            >
              Upload image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: "none" }}
                ref={(el) => {
                  if (el) el.oncancel = (ev) => ev.stopPropagation();
                }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === "string") setThumbnail(reader.result);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
            {media?.video && (
              <button
                type="button"
                className="outline"
                style={{ padding: "6px 12px", fontSize: "12.5px" }}
                onClick={openVideoScrubber}
              >
                Pick from video
              </button>
            )}
            {thumbnail && (
              <button
                type="button"
                className="link"
                style={{ fontSize: "12.5px" }}
                onClick={() => setThumbnail("")}
              >
                Reset
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className={"preview " + kind} style={{ position: "relative" }}>
        {media ? (
          (() => {
            const allMedia = [media, ...extraMedia];
            const idx = Math.min(previewIdx, allMedia.length - 1);
            return (
              <>
                <Preview m={allMedia[idx]} poster={thumbnail || undefined} />
                {allMedia.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous image"
                      onClick={() =>
                        setPreviewIdx((idx - 1 + allMedia.length) % allMedia.length)
                      }
                      style={{
                        position: "absolute",
                        left: "10px",
                        top: "50%",
                        transform: "translateY(-50%)",
                        width: "30px",
                        height: "30px",
                        borderRadius: "999px",
                        background: "rgba(28,25,23,0.7)",
                        color: "#fff",
                        border: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        zIndex: 2,
                      }}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      aria-label="Next image"
                      onClick={() => setPreviewIdx((idx + 1) % allMedia.length)}
                      style={{
                        position: "absolute",
                        right: "10px",
                        top: "50%",
                        transform: "translateY(-50%)",
                        width: "30px",
                        height: "30px",
                        borderRadius: "999px",
                        background: "rgba(28,25,23,0.7)",
                        color: "#fff",
                        border: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        zIndex: 2,
                      }}
                    >
                      ›
                    </button>
                    <div
                      style={{
                        position: "absolute",
                        bottom: "10px",
                        left: "50%",
                        transform: "translateX(-50%)",
                        display: "flex",
                        gap: "6px",
                        background: "rgba(28,25,23,0.55)",
                        padding: "4px 8px",
                        borderRadius: "999px",
                        zIndex: 2,
                      }}
                    >
                      {allMedia.map((item, i) => (
                        <button
                          key={item.id}
                          type="button"
                          aria-label={`Image ${i + 1}`}
                          onClick={() => setPreviewIdx(i)}
                          style={{
                            width: "7px",
                            height: "7px",
                            padding: 0,
                            borderRadius: "999px",
                            border: "none",
                            background: i === idx ? "#fff" : "rgba(255,255,255,0.45)",
                            cursor: "pointer",
                          }}
                        />
                      ))}
                    </div>
                  </>
                )}
              </>
            );
          })()
        ) : (
          <div className="placeholder">
            {kind === "text" ? (
              <b>{title || "Text post"}</b>
            ) : (
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  setLibraryMode("main");
                  changeFolder(destination);
                  pick(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setLibraryMode("main");
                    changeFolder(destination);
                    pick(true);
                  }
                }}
                style={{
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  width: "100%",
                  height: "100%",
                }}
              >
                <Images />
                <span>Upload or choose media</span>
              </div>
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
            <div className="stack" key={a.id} style={{ gap: "4px" }}>
              <div className="inline">
                <Net n={a.network} />
                <span className="truncate">{a.name}</span>
                <small>
                  {(accountSettings[a.id]?.postType as string) || format(a.network, kind)}
                  {custom[a.id]?.when &&
                    " · " + custom[a.id].when?.replace("T", " ")}
                  {custom[a.id]?.caption !== undefined && " · Custom caption"}
                </small>
              </div>
              {custom[a.id]?.caption && (
                <small
                  style={{
                    whiteSpace: "pre-wrap",
                    opacity: 0.85,
                    paddingLeft: "26px",
                    lineHeight: 1.4,
                  }}
                >
                  {custom[a.id].caption}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
        </>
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
            {((p as { author?: string; created_by?: string }).author ||
              (p as { created_by?: string }).created_by) && (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 10px",
                  borderRadius: "8px",
                  background: "rgba(28, 25, 23, 0.06)",
                  color: "var(--ink, #1c1917)",
                  fontSize: "12.5px",
                  fontWeight: 600,
                  width: "fit-content",
                }}
              >
                <span>Uploaded by:</span>
                <span>
                  {(p as { author?: string; created_by?: string }).author ||
                    (p as { created_by?: string }).created_by}
                </span>
              </div>
            )}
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
                  setConfirmState({
                    title: "Delete Post",
                    message: "Remove this draft or cancel all scheduled deliveries?",
                    confirmLabel: "Delete",
                    danger: true,
                    onConfirm: () => {
                      setConfirmState(null);
                      run(async () => {
                        await api(
                          "/posts/" + p.id + "?revision=" + p.revision,
                          "DELETE",
                        );
                        saved();
                      });
                    },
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
        {thumbModal && media && (
        <Modal
          title="Select cover frame from video"
          close={() => setThumbModal(false)}
        >
          <div className="pad stack" style={{ gap: "14px" }}>
            <div
              style={{
                width: "100%",
                height: "320px",
                borderRadius: "12px",
                background: "#181614",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              <video
                ref={scrubberVideoRef}
                src={`/api/media/${media.id}`}
                muted
                playsInline
                crossOrigin="anonymous"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration || 1;
                  setScrubDuration(d);
                  e.currentTarget.currentTime = scrubTime;
                }}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  objectFit: "contain",
                }}
              />
            </div>
            <div className="stack" style={{ gap: "6px" }}>
              <div className="bar" style={{ padding: 0 }}>
                <small>Scrub timeline to pick exact frame</small>
                <small style={{ fontWeight: 700 }}>
                  {scrubTime.toFixed(1)}s / {scrubDuration.toFixed(1)}s
                </small>
              </div>
              <input
                type="range"
                min={0}
                max={scrubDuration || 1}
                step={0.05}
                value={scrubTime}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setScrubTime(t);
                  if (scrubberVideoRef.current) {
                    scrubberVideoRef.current.currentTime = t;
                  }
                }}
                style={{ width: "100%", accentColor: "var(--accent, #f5b841)" }}
              />
            </div>
            {extractingFrames ? (
              <small style={{ opacity: 0.7 }}>Generating video filmstrip…</small>
            ) : (
              videoFrames.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${videoFrames.length}, 1fr)`,
                    gap: "4px",
                    borderRadius: "8px",
                    overflow: "hidden",
                    border: "1px solid var(--line, #e7e2d8)",
                  }}
                >
                  {videoFrames.map((frame, idx) => (
                    <button
                      key={idx}
                      type="button"
                      style={{
                        padding: 0,
                        border: "none",
                        background: "#181614",
                        cursor: "pointer",
                        height: "52px",
                      }}
                      onClick={() => {
                        const t = (scrubDuration * (idx + 0.5)) / videoFrames.length;
                        setScrubTime(t);
                        if (scrubberVideoRef.current) {
                          scrubberVideoRef.current.currentTime = t;
                        }
                      }}
                    >
                      <img
                        src={frame}
                        alt={`Frame ${idx + 1}`}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "contain",
                          display: "block",
                        }}
                      />
                    </button>
                  ))}
                </div>
              )
            )}
            <div className="bar" style={{ padding: 0 }}>
              <button
                type="button"
                className="outline"
                onClick={() => setThumbModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={captureCurrentScrubberFrame}
              >
                Use this frame as cover
              </button>
            </div>
          </div>
        </Modal>
      )}
      <ConfirmModal
          open={!!confirmState}
          title={confirmState?.title || ""}
          message={confirmState?.message || ""}
          confirmLabel={confirmState?.confirmLabel || "Confirm"}
          danger={confirmState?.danger}
          onCancel={() => setConfirmState(null)}
          onConfirm={() => confirmState?.onConfirm()}
        />
      </Modal>
    );
  function setAccSetting(id: number, key: string, val: string | boolean) {
    setAccountSettings((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [key]: val },
    }));
  }

  function toUnicode(text: string, mode: "bold" | "italic" | "underline") {
    if (mode === "underline") {
      return [...text].map((ch) => (ch === " " || ch === "\n" ? ch : ch + "\u0332")).join("");
    }
    return [...text]
      .map((ch) => {
        const c = ch.charCodeAt(0);
        if (mode === "bold") {
          if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d400 + (c - 65));
          if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d41a + (c - 97));
          if (c >= 48 && c <= 57) return String.fromCodePoint(0x1d7ce + (c - 48));
        } else {
          if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d434 + (c - 65));
          if (c >= 97 && c <= 122) return c === 104 ? "\u210e" : String.fromCodePoint(0x1d44e + (c - 97));
        }
        return ch;
      })
      .join("");
  }

  function handleCaptionPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const html = e.clipboardData.getData("text/html");
    if (!html) return;
    e.preventDefault();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const walk = (node: Node, b = false, it = false, u = false): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        let t = node.textContent || "";
        if (b) t = toUnicode(t, "bold");
        else if (it) t = toUnicode(t, "italic");
        if (u) t = toUnicode(t, "underline");
        return t;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      const st = el.getAttribute("style") || "";
      const nb = b || tag === "b" || tag === "strong" || /font-weight:\s*(bold|[6-9]00)/i.test(st);
      const ni = it || tag === "i" || tag === "em" || /font-style:\s*italic/i.test(st);
      const nu = u || tag === "u" || /text-decoration[^;]*underline/i.test(st);
      if (tag === "br") return "\n";
      const inner = Array.from(el.childNodes).map((c) => walk(c, nb, ni, nu)).join("");
      if (["p", "div", "li", "h1", "h2", "h3", "h4"].includes(tag) && inner) {
        return inner + "\n";
      }
      return inner;
    };
    const formatted = walk(doc.body).replace(/\n+$/, "");
    const el = captionRef.current;
    const start = el?.selectionStart ?? caption.length;
    const end = el?.selectionEnd ?? caption.length;
    const next = caption.slice(0, start) + formatted + caption.slice(end);
    setCaption(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + formatted.length, start + formatted.length);
    });
  }

  function formatSelection(mode: "bold" | "italic" | "underline") {
    const el = captionRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) return;
    const selected = caption.slice(start, end);
    let converted = selected;
    if (mode === "underline") {
      converted = [...selected].map((ch) => (ch === " " || ch === "\n" ? ch : ch + "\u0332")).join("");
    } else {
      const mapChar = (ch: string) => {
        const c = ch.charCodeAt(0);
        if (mode === "bold") {
          if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d400 + (c - 65));
          if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d41a + (c - 97));
          if (c >= 48 && c <= 57) return String.fromCodePoint(0x1d7ce + (c - 48));
        } else {
          if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d434 + (c - 65));
          if (c >= 97 && c <= 122) return c === 104 ? "\u210e" : String.fromCodePoint(0x1d44e + (c - 97));
        }
        return ch;
      };
      converted = [...selected].map(mapChar).join("");
    }
    const next = caption.slice(0, start) + converted + caption.slice(end);
    setCaption(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + converted.length);
    });
  }

  function insertEmoji(emoji: string) {
    const el = captionRef.current;
    const start = el?.selectionStart ?? caption.length;
    const end = el?.selectionEnd ?? caption.length;
    const next = caption.slice(0, start) + emoji + caption.slice(end);
    setCaption(next);
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  return (
    <Modal
      title={p && !copy ? "Edit post" : copy ? "Duplicate post" : "Create post"}
      close={() => {
        if (!isDirty) {
          done();
          return;
        }
        setConfirmState({
          title: "Close Post",
          message: "Close the post composer? Any unsaved changes will be lost.",
          confirmLabel: "Close",
          danger: true,
          onConfirm: () => {
            setConfirmState(null);
            done();
          },
        });
      }}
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
                <DatePicker
                  value={date}
                  minDate={iso(new Date())}
                  onChange={(nextDate) => {
                    setDate(nextDate);
                    if (
                      nextDate === iso(new Date()) &&
                      time < new Date().toTimeString().slice(0, 5)
                    ) {
                      setTime(defaultTimeForDate(nextDate));
                    }
                  }}
                />
              </label>
              <label>
                Time
                <TimePicker
                  value={time}
                  minTime={
                    date === iso(new Date())
                      ? new Date().toTimeString().slice(0, 5)
                      : undefined
                  }
                  onChange={setTime}
                />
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
                <button
                  type="button"
                  className="outline"
                  style={{ padding: "6px 12px", fontSize: "13px" }}
                  onClick={() => setBrowseOpen(true)}
                >
                  Browse all
                </button>
              </div>
            </div>
            <div className="targets">
              {customerFilter === 0 && ids.length === 0 ? (
                <small style={{ opacity: 0.72, padding: "6px 0", display: "block" }}>
                  Select a company from "All companies" or click "Browse all" to choose channels.
                </small>
              ) : (
                [...w.companies, ...(w.accounts.some((a) => a.company === 0) ? [{ id: 0, name: "Standalone" }] : [])]
                  .filter((g) => (customerFilter ? g.id === customerFilter : true))
                  .map((g) => {
                    const list = w.accounts.filter(
                      (a) =>
                        a.company === g.id &&
                        (customerFilter === g.id
                          ? usable(a, w) || ids.includes(a.id)
                          : ids.includes(a.id)),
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
                              <span
                                style={{
                                  position: "relative",
                                  width: "22px",
                                  height: "22px",
                                  borderRadius: "6px",
                                  background: "var(--sand, #e7e2d8)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 700,
                                  fontSize: "11px",
                                  flexShrink: 0,
                                }}
                              >
                                {(a as { avatar?: string }).avatar ? (
                                  <img
                                    src={`/api/accounts/${a.id}/avatar`}
                                    alt=""
                                    onError={(e) => {
                                      e.currentTarget.style.display = "none";
                                    }}
                                    style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "6px" }}
                                  />
                                ) : (
                                  a.name[0]?.toUpperCase()
                                )}
                                <span
                                  style={{
                                    position: "absolute",
                                    bottom: "-3px",
                                    right: "-3px",
                                    width: "12px",
                                    height: "12px",
                                    borderRadius: "999px",
                                    background: "var(--stone, #f5f5f4)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
                                    transform: "scale(0.75)",
                                  }}
                                >
                                  <Net n={a.network} />
                                </span>
                              </span>
                              {a.name}
                              {ids.includes(a.id) && <Check />}
                              {invalid ? " · unavailable" : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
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
                Use vertical MP4 for Reels/Shorts. Non-9:16 or &gt;90s videos
                automatically publish as a regular Facebook Video.
              </small>
            )}
          </div>
          {kind !== "text" && (
            <div>
              <div className="row">
                <button
                  disabled={busy || uploading}
                  onClick={() => {
                    setLibraryMode("main");
                    changeFolder(destination);
                    pick(true);
                  }}
                >
                  <Images />
                  Library
                </button>
                {kind === "image" &&
                  media &&
                  1 + extraMedia.length < restrictions.maxTotal &&
                  restrictions.maxImages > 1 && (
                    <button
                      type="button"
                      className="outline"
                      disabled={busy || uploading}
                      onClick={() => {
                        setLibraryMode("add");
                        changeFolder(destination);
                        pick(true);
                      }}
                    >
                      + Add image ({1 + extraMedia.length}/{restrictions.maxTotal})
                    </button>
                  )}
                {media && (
                  <button
                    aria-label="Remove attachment"
                    onClick={() =>
                      setConfirmState({
                        title: "Remove Media",
                        message: "Remove this attached media from the post?",
                        confirmLabel: "Remove",
                        danger: true,
                        onConfirm: () => {
                          setConfirmState(null);
                          setMedia(undefined);
                          setExtraMedia([]);
                          setPreviewIdx(0);
                        },
                      })
                    }
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
              {kind === "image" && media && extraMedia.length > 0 && (() => {
                const allItems = [media, ...extraMedia];
                const reorderMedia = (fromIdx: number, toIdx: number) => {
                  if (
                    fromIdx === toIdx ||
                    fromIdx < 0 ||
                    toIdx < 0 ||
                    fromIdx >= allItems.length ||
                    toIdx >= allItems.length
                  )
                    return;
                  const next = [...allItems];
                  const [moved] = next.splice(fromIdx, 1);
                  next.splice(toIdx, 0, moved);
                  setMedia(next[0]);
                  setExtraMedia(next.slice(1));
                  setPreviewIdx(toIdx);
                };
                return (
                <div className="stack" style={{ gap: "4px", marginTop: "8px" }}>
                  <small style={{ opacity: 0.72 }}>
                    Drag or use arrows to reorder carousel slides (1st is cover)
                  </small>
                  <div
                    className="row"
                    style={{ gap: "8px", flexWrap: "wrap" }}
                  >
                  {allItems.map((item, idx) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={() => setDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIdx !== null) reorderMedia(dragIdx, idx);
                        setDragIdx(null);
                      }}
                      onDragEnd={() => setDragIdx(null)}
                      style={{
                        position: "relative",
                        width: "62px",
                        height: "62px",
                        borderRadius: "8px",
                        overflow: "hidden",
                        border:
                          previewIdx === idx
                            ? "2px solid var(--ink, #1c1917)"
                            : "1px solid var(--line, #e7e2d8)",
                        cursor: "grab",
                        opacity: dragIdx === idx ? 0.55 : 1,
                      }}
                      onClick={() => setPreviewIdx(idx)}
                    >
                      <img
                        src={`/api/media/${item.id}?preview=true`}
                        alt=""
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "2px",
                          left: "2px",
                          minWidth: "16px",
                          height: "16px",
                          padding: "0 4px",
                          borderRadius: "999px",
                          background: "rgba(28,25,23,0.82)",
                          color: "#fff",
                          fontSize: "10px",
                          fontWeight: 700,
                          lineHeight: "16px",
                          textAlign: "center",
                        }}
                      >
                        {idx + 1}
                      </span>
                      {idx > 0 && (
                        <button
                          type="button"
                          aria-label="Remove image"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExtraMedia((prev) =>
                              prev.filter((x) => x.id !== item.id),
                            );
                            setPreviewIdx(0);
                          }}
                          style={{
                            position: "absolute",
                            top: "2px",
                            right: "2px",
                            width: "16px",
                            height: "16px",
                            padding: 0,
                            borderRadius: "999px",
                            background: "rgba(28,25,23,0.75)",
                            color: "#fff",
                            border: "none",
                            fontSize: "10px",
                            lineHeight: "16px",
                            cursor: "pointer",
                          }}
                        >
                          ×
                        </button>
                      )}
                      <div
                        style={{
                          position: "absolute",
                          bottom: "2px",
                          left: "2px",
                          right: "2px",
                          display: "flex",
                          justifyContent: "space-between",
                          gap: "2px",
                        }}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label="Move left"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderMedia(idx, idx - 1);
                          }}
                          style={{
                            width: "20px",
                            height: "16px",
                            padding: 0,
                            borderRadius: "4px",
                            background: "rgba(28,25,23,0.78)",
                            color: "#fff",
                            border: "none",
                            fontSize: "10px",
                            lineHeight: "16px",
                            cursor: idx === 0 ? "default" : "pointer",
                            opacity: idx === 0 ? 0.35 : 1,
                          }}
                        >
                          ‹
                        </button>
                        <button
                          type="button"
                          disabled={idx === allItems.length - 1}
                          aria-label="Move right"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorderMedia(idx, idx + 1);
                          }}
                          style={{
                            width: "20px",
                            height: "16px",
                            padding: 0,
                            borderRadius: "4px",
                            background: "rgba(28,25,23,0.78)",
                            color: "#fff",
                            border: "none",
                            fontSize: "10px",
                            lineHeight: "16px",
                            cursor: idx === allItems.length - 1 ? "default" : "pointer",
                            opacity: idx === allItems.length - 1 ? 0.35 : 1,
                          }}
                        >
                          ›
                        </button>
                      </div>
                    </div>
                  ))}
                  </div>
                </div>
                );
              })()}
              <small>
                {kind === "story"
                  ? "Photo or MP4"
                  : kind === "image"
                    ? "JPG, PNG, WebP"
                    : "MP4 · H.264 / AAC"}{" "}
                · {w.limit} MB max
              </small>
              {kind !== "story" &&
                media &&
                accounts.some(
                  (a) => a.network === "instagram" || a.network === "facebook",
                ) && (
                  <div
                    className="stack"
                    style={{
                      gap: "6px",
                      marginTop: "8px",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      background: "rgba(245, 184, 65, 0.12)",
                      border: "1px solid rgba(245, 184, 65, 0.35)",
                    }}
                  >
                    <label
                      className="row"
                      style={{
                        gap: "8px",
                        alignItems: "center",
                        cursor:
                          media.video && media.duration > 60
                            ? "not-allowed"
                            : "pointer",
                        fontWeight: 600,
                        fontSize: "13px",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={alsoStory}
                        disabled={Boolean(media.video && media.duration > 60)}
                        onChange={(e) => setAlsoStory(e.target.checked)}
                        style={{ width: "16px", height: "16px", margin: 0 }}
                      />
                      <span>
                        Also post as Story (Instagram & Facebook)
                      </span>
                    </label>
                    {media.video && media.duration > 60 ? (
                      <small style={{ color: "#b45309" }}>
                        Video is {Math.round(media.duration)}s — Meta Stories
                        allow up to 60s only.
                      </small>
                    ) : alsoStory && kind === "image" && extraMedia.length > 0 ? (
                      <div className="row" style={{ gap: "10px", fontSize: "12px" }}>
                        <label className="row" style={{ gap: "4px", cursor: "pointer" }}>
                          <input
                            type="radio"
                            name="storySlides"
                            checked={storySlides === "first"}
                            onChange={() => setStorySlides("first")}
                          />
                          <span>1st slide only</span>
                        </label>
                        <label className="row" style={{ gap: "4px", cursor: "pointer" }}>
                          <input
                            type="radio"
                            name="storySlides"
                            checked={storySlides === "all"}
                            onChange={() => setStorySlides("all")}
                          />
                          <span>
                            All {1 + extraMedia.length} slides as Stories
                          </span>
                        </label>
                      </div>
                    ) : alsoStory ? (
                      <small style={{ opacity: 0.78 }}>
                        Same {media.video ? "video" : "image"} will also be{" "}
                        {withTimes ? "scheduled" : "posted"} as Story on your
                        selected Instagram & Facebook accounts.
                      </small>
                    ) : null}
                  </div>
                )}
            </div>
          )}
          <label>
            <span className="bar">
              {kind === "story"
                ? "Story notes"
                : kind === "text"
                  ? "Post text"
                  : "Caption"}
              <span className="row" style={{ gap: "8px", alignItems: "center" }}>
                {overLimitAccounts.length > 0 && (
                  <button
                    type="button"
                    className="chip"
                    onClick={autoTrimOverLimit}
                    style={{
                      background: "#fef2f2",
                      color: "#b91c1c",
                      border: "1px solid #fecaca",
                      fontWeight: 600,
                      fontSize: "11.5px",
                      padding: "2px 8px",
                    }}
                  >
                    Auto-trim ({overLimitAccounts.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLimitsOpen((v) => !v)}
                  style={{
                    background: overLimitAccounts.length ? "#fef2f2" : "transparent",
                    color: overLimitAccounts.length ? "#b91c1c" : "inherit",
                    border: overLimitAccounts.length ? "1px solid #fecaca" : "1px solid transparent",
                    borderRadius: "8px",
                    padding: "2px 6px",
                    fontSize: "12px",
                    fontWeight: overLimitAccounts.length ? 700 : 500,
                    cursor: "pointer",
                  }}
                  title="View character limits per platform"
                >
                  {caption.length} / {limit}
                </button>
              </span>
            </span>
            {limitsOpen && accounts.length > 0 && (
              <div
                className="stack"
                style={{
                  gap: "4px",
                  padding: "8px 10px",
                  borderRadius: "10px",
                  border: "1px solid var(--line, #e7e2d8)",
                  background: "var(--soft, #f8f6f2)",
                  fontSize: "12px",
                }}
              >
                {accounts.map((a) => {
                  const max = kind === "story" ? 5000 : (platformLimits[a.network] ?? 5000);
                  const len = (custom[a.id]?.caption ?? caption).length;
                  const over = len > max;
                  return (
                    <div
                      key={a.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        color: over ? "#b91c1c" : "inherit",
                        fontWeight: over ? 600 : 400,
                      }}
                    >
                      <span>{a.name} ({platforms[a.network]})</span>
                      <span>{len} / {max}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <textarea
              ref={captionRef}
              rows={4}
              disabled={allCustomCaptions}
              placeholder={
                allCustomCaptions
                  ? "Custom captions active for all selected accounts"
                  : "Write your content…"
              }
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              onPaste={handleCaptionPaste}
            />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "4px",
                marginTop: "6px",
                position: "relative",
              }}
            >
              <button
                type="button"
                className="outline"
                title="Bold (select text)"
                onClick={() => formatSelection("bold")}
                style={{ padding: "4px 9px", fontWeight: 800, fontSize: "13px" }}
              >
                B
              </button>
              <button
                type="button"
                className="outline"
                title="Italic (select text)"
                onClick={() => formatSelection("italic")}
                style={{ padding: "4px 10px", fontStyle: "italic", fontWeight: 600, fontSize: "13px" }}
              >
                I
              </button>
              <button
                type="button"
                className="outline"
                title="Underline (select text)"
                onClick={() => formatSelection("underline")}
                style={{ padding: "4px 9px", textDecoration: "underline", fontWeight: 600, fontSize: "13px" }}
              >
                U
              </button>
              <button
                type="button"
                className="outline"
                title="Insert emoji"
                onClick={() => setEmojiOpen((v) => !v)}
                style={{ padding: "4px 8px", fontSize: "14px" }}
              >
                😊
              </button>
              {emojiOpen && (
                <>
                  <div
                    style={{ position: "fixed", inset: 0, zIndex: 39 }}
                    onClick={() => setEmojiOpen(false)}
                  />
                  <div
                    style={{
                      position: "absolute",
                      bottom: "38px",
                      left: 0,
                      zIndex: 40,
                      boxShadow: "0 10px 28px rgba(0,0,0,0.18)",
                      borderRadius: "10px",
                      overflow: "hidden",
                    }}
                  >
                  <EmojiPicker
                    emojiStyle={EmojiStyle.GOOGLE}
                    skinTonesDisabled
                    previewConfig={{ showPreview: false }}
                    onEmojiClick={(e) => insertEmoji(e.emoji)}
                    width={340}
                    height={330}
                  />
                  </div>
                </>
              )}
            </div>
          </label>
          {(() => {
            const activeDefaults = accounts
              .map((acc) => {
                const s = accountSettings[acc.id] || {};
                const collabs = String(s.collaborators || "")
                  .split(",")
                  .map((x) => x.trim().replace(/^@+/, ""))
                  .filter(Boolean)
                  .slice(0, 3);
                const tags = String(s.tags || "").trim();
                const replyCtrl = String(s.replyControl || "");
                const vis = String(s.visibility || "");
                const hasAny =
                  collabs.length > 0 ||
                  Boolean(tags) ||
                  (replyCtrl && replyCtrl !== "everyone") ||
                  (vis && vis !== "PUBLIC");
                return hasAny ? { acc, collabs, tags, replyCtrl, vis } : null;
              })
              .filter(Boolean) as Array<{
              acc: (typeof accounts)[number];
              collabs: string[];
              tags: string;
              replyCtrl: string;
              vis: string;
            }>;
            if (!activeDefaults.length) return null;
            return (
              <div
                className="stack"
                style={{
                  gap: "8px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid var(--line, #e7e2d8)",
                  background: "var(--soft, #f8f6f2)",
                }}
              >
                <b style={{ fontSize: "12.5px" }}>Active Collaborators &amp; Brand Tags</b>
                {activeDefaults.map(({ acc, collabs, tags, replyCtrl, vis }) => (
                  <div key={acc.id} className="stack" style={{ gap: "4px" }}>
                    <div className="inline" style={{ gap: "6px" }}>
                      <Net n={acc.network} />
                      <span style={{ fontSize: "12.5px", fontWeight: 600 }}>{acc.name}</span>
                    </div>
                    {collabs.length > 0 && (
                      <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                        {collabs.map((c) => (
                          <span
                            key={c}
                            className="chip on"
                            style={{ fontSize: "11.5px", padding: "2px 8px", display: "inline-flex", alignItems: "center", gap: "5px" }}
                          >
                            @{c}
                            <button
                              type="button"
                              aria-label={`Remove @${c}`}
                              onClick={() =>
                                setAccSetting(
                                  acc.id,
                                  "collaborators",
                                  collabs.filter((x) => x !== c).join(", "),
                                )
                              }
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontWeight: 700 }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    {tags && (
                      <small style={{ opacity: 0.8 }}>YouTube tags: {tags}</small>
                    )}
                    {replyCtrl && replyCtrl !== "everyone" && (
                      <small style={{ opacity: 0.8 }}>Threads replies: {replyCtrl}</small>
                    )}
                    {vis && vis !== "PUBLIC" && (
                      <small style={{ opacity: 0.8 }}>LinkedIn visibility: {vis}</small>
                    )}
                  </div>
                ))}
              </div>
            );
          })()}
          {ids.length > 0 && (
            <div
              className="card"
              style={{
                marginTop: "10px",
                padding: "0",
                overflow: "hidden",
                border: "1px solid rgba(28, 25, 23, 0.12)",
              }}
            >
              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 14px",
                  background: "rgba(217, 119, 6, 0.12)",
                  border: "none",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: "13px",
                  color: "var(--ink, #1c1917)",
                }}
              >
                <span>⚙ Settings (Customize by account)</span>
                <span>{settingsOpen ? "▲" : "▼"}</span>
              </button>
              {settingsOpen && (
                <div className="stack" style={{ padding: "12px 14px", gap: "14px" }}>
                  {w.accounts.filter((a) => ids.includes(a.id)).map((acc) => {
                    const s = accountSettings[acc.id] || {};
                    return (
                      <div
                        key={acc.id}
                        className="stack"
                        style={{
                          gap: "8px",
                          paddingBottom: "12px",
                          borderBottom: "1px solid rgba(28, 25, 23, 0.08)",
                        }}
                      >
                        <div className="inline" style={{ gap: "8px" }}>
                          <Net n={acc.network} />
                          <b style={{ fontSize: "13px" }}>{acc.name}</b>
                        </div>
                        {acc.network === "facebook" && (
                          <>
                            <label>
                              Post Type
                              <select
                                value={(s.postType as string) || "Post"}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "postType", e.target.value)
                                }
                              >
                                <option value="Post">Post</option>
                                <option value="Story">Story</option>
                                <option value="Reel">Reel</option>
                              </select>
                            </label>
                            <label>
                              Embedded URL (only for text Post)
                              <input
                                placeholder="https://..."
                                value={(s.embeddedUrl as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "embeddedUrl", e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Video Title (only for video Post)
                              <input
                                placeholder="Video title..."
                                value={(s.videoTitle as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "videoTitle", e.target.value)
                                }
                              />
                            </label>
                          </>
                        )}
                        {acc.network === "instagram" && (
                          <>
                            <label>
                              Post Type
                              <select
                                value={(s.postType as string) || "Post / Reel"}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "postType", e.target.value)
                                }
                              >
                                <option value="Post / Reel">Post / Reel</option>
                                <option value="Story">Story</option>
                              </select>
                            </label>
                            <label>
                              Collaborators (max 3, comma-separated)
                              <input
                                placeholder="@user1, @user2"
                                value={(s.collaborators as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "collaborators", e.target.value)
                                }
                              />
                            </label>
                            <label className="inline" style={{ gap: "8px", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={!!s.trialReel}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "trialReel", e.target.checked)
                                }
                              />
                              <span>Trial Reel (share only to non-followers first)</span>
                            </label>
                          </>
                        )}
                        {acc.network === "youtube" && (
                          <>
                            <label>
                              YouTube Tags (comma-separated)
                              <input
                                placeholder="brand, product, shorts"
                                value={(s.tags as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "tags", e.target.value)
                                }
                              />
                            </label>
                            <label>
                              YouTube Category
                              <select
                                value={(s.categoryId as string) || "22"}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "categoryId", e.target.value)
                                }
                              >
                                <option value="22">People &amp; Blogs</option>
                                <option value="24">Entertainment</option>
                                <option value="26">Howto &amp; Style</option>
                                <option value="27">Education</option>
                                <option value="28">Science &amp; Technology</option>
                                <option value="10">Music</option>
                                <option value="1">Film &amp; Animation</option>
                              </select>
                            </label>
                          </>
                        )}
                        {acc.network === "x" && (
                          <>
                            <label>
                              Who can reply (Threads)
                              <select
                                value={(s.replyControl as string) || "everyone"}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "replyControl", e.target.value)
                                }
                              >
                                <option value="everyone">Everyone</option>
                                <option value="accounts_you_follow">Accounts you follow</option>
                                <option value="mentioned_only">Mentioned only</option>
                              </select>
                            </label>
                            <label>
                              Thread finisher
                              <input
                                placeholder="Optional closing reply for thread..."
                                value={(s.finisher as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "finisher", e.target.value)
                                }
                              />
                            </label>
                          </>
                        )}
                        {acc.network === "linkedin" && (
                          <div className="stack" style={{ gap: "10px" }}>
                            <label>
                              Visibility
                              <select
                                value={(s.visibility as string) || "PUBLIC"}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "visibility", e.target.value)
                                }
                              >
                                <option value="PUBLIC">Public (Anyone)</option>
                                <option value="CONNECTIONS">Connections only</option>
                              </select>
                            </label>
                            <label className="inline" style={{ gap: "8px", cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={!!s.carousel}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "carousel", e.target.checked)
                                }
                              />
                              <span>Post as images carousel</span>
                            </label>
                            {!!s.carousel && (
                              <label>
                                Carousel slide name
                                <input
                                  placeholder="slides"
                                  value={(s.carouselName as string) || ""}
                                  onChange={(e) =>
                                    setAccSetting(acc.id, "carouselName", e.target.value)
                                  }
                                />
                              </label>
                            )}
                            <div
                              className="card"
                              style={{ padding: "10px 12px", background: "rgba(28, 25, 23, 0.02)" }}
                            >
                              <label
                                className="bar"
                                style={{ cursor: "pointer", marginBottom: s.autoComment ? "8px" : 0 }}
                              >
                                <span style={{ fontWeight: 600, fontSize: "13px" }}>
                                  Add comments by a different account
                                </span>
                                <input
                                  type="checkbox"
                                  checked={!!s.autoComment}
                                  onChange={(e) =>
                                    setAccSetting(acc.id, "autoComment", e.target.checked)
                                  }
                                />
                              </label>
                              {!!s.autoComment && (
                                <div className="stack" style={{ gap: "8px" }}>
                                  <label>
                                    Delay
                                    <select
                                      value={(s.commentDelay as string) || "Immediately"}
                                      onChange={(e) =>
                                        setAccSetting(acc.id, "commentDelay", e.target.value)
                                      }
                                    >
                                      <option value="Immediately">Immediately</option>
                                      <option value="5 minutes">5 minutes</option>
                                      <option value="15 minutes">15 minutes</option>
                                      <option value="1 hour">1 hour</option>
                                    </select>
                                  </label>
                                  <label>
                                    The comment to add to the post
                                    <textarea
                                      rows={2}
                                      placeholder="Enter your comment here"
                                      value={(s.commentText as string) || ""}
                                      onChange={(e) =>
                                        setAccSetting(acc.id, "commentText", e.target.value)
                                      }
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                            <div
                              className="card"
                              style={{ padding: "10px 12px", background: "rgba(28, 25, 23, 0.02)" }}
                            >
                              <label
                                className="bar"
                                style={{ cursor: "pointer", marginBottom: s.autoRepost ? "8px" : 0 }}
                              >
                                <span style={{ fontWeight: 600, fontSize: "13px" }}>
                                  Add Re-posters
                                </span>
                                <input
                                  type="checkbox"
                                  checked={!!s.autoRepost}
                                  onChange={(e) =>
                                    setAccSetting(acc.id, "autoRepost", e.target.checked)
                                  }
                                />
                              </label>
                              {!!s.autoRepost && (
                                <label>
                                  Delay
                                  <select
                                    value={(s.repostDelay as string) || "Immediately"}
                                    onChange={(e) =>
                                      setAccSetting(acc.id, "repostDelay", e.target.value)
                                    }
                                  >
                                    <option value="Immediately">Immediately</option>
                                    <option value="5 minutes">5 minutes</option>
                                    <option value="15 minutes">15 minutes</option>
                                    <option value="1 hour">1 hour</option>
                                  </select>
                                </label>
                              )}
                            </div>
                          </div>
                        )}
                        {acc.network === "youtube" && (
                          <label>
                            YouTube visibility
                            <select
                              value={privacy}
                              onChange={(e) => setPrivacy(e.target.value)}
                            >
                              <option value="public">Public</option>
                              <option value="unlisted">Unlisted</option>
                              <option value="private">Private</option>
                            </select>
                          </label>
                        )}
                        {acc.network === "pinterest" && (
                          <div className="stack" style={{ gap: "8px" }}>
                            <label>
                              Pinterest Board
                              {(pinBoards[acc.id] || []).length > 0 ? (
                                <select
                                  value={(s.board as string) || ""}
                                  onChange={(e) =>
                                    setAccSetting(acc.id, "board", e.target.value)
                                  }
                                >
                                  <option value="">Auto (first board)</option>
                                  {(pinBoards[acc.id] || []).map((b) => (
                                    <option key={b.id} value={b.id}>
                                      {b.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  placeholder="Board ID (leave blank for auto)"
                                  value={(s.board as string) || ""}
                                  onChange={(e) =>
                                    setAccSetting(acc.id, "board", e.target.value)
                                  }
                                />
                              )}
                            </label>
                            <label>
                              Pin title (optional)
                              <input
                                maxLength={100}
                                placeholder="Defaults to Calendar title"
                                value={(s.pinTitle as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "pinTitle", e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Destination link (optional)
                              <input
                                placeholder="https://example.com"
                                value={(s.pinLink as string) || ""}
                                onChange={(e) =>
                                  setAccSetting(acc.id, "pinLink", e.target.value)
                                }
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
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
            aiBusy={aiBusy}
            onGenerateAi={async () => {
              setAiBusy(true);
              try {
                const res = await api<{
                  title?: string;
                  captions: Record<string, string>;
                }>(
                  "/ai/captions",
                  "POST",
                  {
                    title,
                    base_caption: caption,
                    kind,
                    company_name:
                      w.companies.find(
                        (c) => c.id === (common || accounts[0]?.company),
                      )?.name || "",
                    account_name: accounts[0]?.name || "",
                    is_short: Boolean(
                      media?.video &&
                        media.duration <= 180 &&
                        media.height >= media.width,
                    ),
                    media_id: media?.id,
                    media_ids: media
                      ? [media.id, ...extraMedia.map((x) => x.id)]
                      : [],
                    platforms: accounts.map((a) => a.network),
                  },
                );
                if (res.title) {
                  setTitle(res.title);
                }
                const next = { ...custom };
                for (const a of accounts) {
                  const gen = res.captions?.[a.network];
                  if (gen) {
                    next[a.id] = { ...(next[a.id] || {}), caption: gen };
                  }
                }
                setCustom(next);
              } catch (e) {
                err((e as Error).message);
              } finally {
                setAiBusy(false);
              }
            }}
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
            <Library
              scope={folder}
              setScope={changeFolder}
              onPick={choose}
              onPickMany={(picked) => {
                if (!picked.length) return;
                setMedia(picked[0]);
                setExtraMedia(picked.slice(1));
                setPreviewIdx(0);
                setLibraryMode("main");
                pick(false);
              }}
            />
          </div>
        </Modal>
      )}
      {browseOpen && (
        <Modal
          title="Select companies & accounts"
          close={() => setBrowseOpen(false)}
        >
          <div className="pad stack" style={{ gap: "14px" }}>
            <input
              placeholder="Search company, account, or platform…"
              value={browseQuery}
              onChange={(e) => setBrowseQuery(e.target.value)}
            />
            <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className={browseNetwork === "all" ? "primary" : "outline"}
                style={{ padding: "4px 12px", fontSize: "12px", borderRadius: "999px" }}
                onClick={() => setBrowseNetwork("all")}
              >
                All platforms
              </button>
              {Array.from(new Set(w.accounts.map((a) => a.network))).map((net) => (
                <button
                  key={net}
                  type="button"
                  className={browseNetwork === net ? "primary" : "outline"}
                  style={{
                    padding: "4px 12px",
                    fontSize: "12px",
                    borderRadius: "999px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                  onClick={() => setBrowseNetwork(net)}
                >
                  <Net n={net} />
                  {platforms[net] || net}
                </button>
              ))}
            </div>
            <div className="targets" style={{ maxHeight: "360px", overflowY: "auto" }}>
              {w.companies.map((g) => {
                const list = w.accounts.filter(
                  (a) =>
                    a.company === g.id &&
                    (usable(a, w) || ids.includes(a.id)) &&
                    (browseNetwork === "all" || a.network === browseNetwork) &&
                    (g.name + " " + a.name + " " + (platforms[a.network] || a.network))
                      .toLowerCase()
                      .includes(browseQuery.toLowerCase()),
                );
                if (!list.length) return null;
                const enabled = list
                  .filter((a) => usable(a, w) && isCompatible(a.network, kind))
                  .map((a) => a.id);
                const allSelected =
                  enabled.length > 0 && enabled.every((id) => ids.includes(id));
                return (
                  <div key={g.id} className="stack" style={{ gap: "8px" }}>
                    <div className="bar">
                      <b>{g.name}</b>
                      {enabled.length > 0 && (
                        <button
                          type="button"
                          className="link"
                          onClick={() =>
                            setIds(
                              allSelected
                                ? ids.filter((id) => !enabled.includes(id))
                                : Array.from(new Set([...ids, ...enabled])),
                            )
                          }
                        >
                          {allSelected ? "Clear" : "Select all"}
                        </button>
                      )}
                    </div>
                    <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                      {list.map((a) => {
                        const ok = usable(a, w) && isCompatible(a.network, kind);
                        const selected = ids.includes(a.id);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            disabled={!ok}
                            className={selected ? "primary" : "outline"}
                            style={{
                              padding: "6px 12px 6px 8px",
                              fontSize: "13px",
                              borderRadius: "999px",
                              opacity: ok ? 1 : 0.5,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "8px",
                            }}
                            onClick={() =>
                              setIds(
                                selected
                                  ? ids.filter((id) => id !== a.id)
                                  : [...ids, a.id],
                              )
                            }
                          >
                            <span
                              style={{
                                position: "relative",
                                width: "24px",
                                height: "24px",
                                borderRadius: "6px",
                                background: "var(--sand, #e7e2d8)",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                fontSize: "11px",
                                flexShrink: 0,
                              }}
                            >
                              {(a as { avatar?: string }).avatar ? (
                                <img
                                  src={`/api/accounts/${a.id}/avatar`}
                                  alt=""
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                  style={{
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "cover",
                                    borderRadius: "6px",
                                  }}
                                />
                              ) : (
                                a.name[0]?.toUpperCase()
                              )}
                              <span
                                style={{
                                  position: "absolute",
                                  bottom: "-4px",
                                  right: "-4px",
                                  width: "17px",
                                  height: "17px",
                                  borderRadius: "999px",
                                  background: "var(--stone, #f5f5f4)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  boxShadow: "0 1px 2px rgba(0,0,0,0.22)",
                                }}
                              >
                                <span
                                  style={{
                                    display: "inline-flex",
                                    transform: "scale(0.68)",
                                    transformOrigin: "center",
                                  }}
                                >
                                  <Net n={a.network} />
                                </span>
                              </span>
                            </span>
                            <span>{a.name}</span>
                            {!usable(a, w) && (
                              <small style={{ opacity: 0.75 }}>· unavailable</small>
                            )}
                            {selected && <Check size={14} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="bar">
              <small>{ids.length} selected</small>
              <div className="row" style={{ gap: "8px" }}>
                {(() => {
            const activeDefaults = accounts
              .map((acc) => {
                const s = accountSettings[acc.id] || {};
                const collabs = String(s.collaborators || "")
                  .split(",")
                  .map((x) => x.trim().replace(/^@+/, ""))
                  .filter(Boolean)
                  .slice(0, 3);
                const tags = String(s.tags || "").trim();
                const replyCtrl = String(s.replyControl || "");
                const vis = String(s.visibility || "");
                const hasAny =
                  collabs.length > 0 ||
                  Boolean(tags) ||
                  (replyCtrl && replyCtrl !== "everyone") ||
                  (vis && vis !== "PUBLIC");
                return hasAny ? { acc, collabs, tags, replyCtrl, vis } : null;
              })
              .filter(Boolean) as Array<{
              acc: (typeof accounts)[number];
              collabs: string[];
              tags: string;
              replyCtrl: string;
              vis: string;
            }>;
            if (!activeDefaults.length) return null;
            return (
              <div
                className="stack"
                style={{
                  gap: "8px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid var(--line, #e7e2d8)",
                  background: "var(--soft, #f8f6f2)",
                }}
              >
                <b style={{ fontSize: "12.5px" }}>Active Collaborators &amp; Brand Tags</b>
                {activeDefaults.map(({ acc, collabs, tags, replyCtrl, vis }) => (
                  <div key={acc.id} className="stack" style={{ gap: "4px" }}>
                    <div className="inline" style={{ gap: "6px" }}>
                      <Net n={acc.network} />
                      <span style={{ fontSize: "12.5px", fontWeight: 600 }}>{acc.name}</span>
                    </div>
                    {collabs.length > 0 && (
                      <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                        {collabs.map((c) => (
                          <span
                            key={c}
                            className="chip on"
                            style={{ fontSize: "11.5px", padding: "2px 8px", display: "inline-flex", alignItems: "center", gap: "5px" }}
                          >
                            @{c}
                            <button
                              type="button"
                              aria-label={`Remove @${c}`}
                              onClick={() =>
                                setAccSetting(
                                  acc.id,
                                  "collaborators",
                                  collabs.filter((x) => x !== c).join(", "),
                                )
                              }
                              style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontWeight: 700 }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    {tags && (
                      <small style={{ opacity: 0.8 }}>YouTube tags: {tags}</small>
                    )}
                    {replyCtrl && replyCtrl !== "everyone" && (
                      <small style={{ opacity: 0.8 }}>Threads replies: {replyCtrl}</small>
                    )}
                    {vis && vis !== "PUBLIC" && (
                      <small style={{ opacity: 0.8 }}>LinkedIn visibility: {vis}</small>
                    )}
                  </div>
                ))}
              </div>
            );
          })()}
          {ids.length > 0 && (
                  <button
                    type="button"
                    className="outline"
                    onClick={() => setIds([])}
                  >
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  className="primary"
                  onClick={() => setBrowseOpen(false)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
      {thumbModal && media && (
        <Modal
          title="Select cover frame from video"
          close={() => setThumbModal(false)}
        >
          <div className="pad stack" style={{ gap: "14px" }}>
            <div
              style={{
                width: "100%",
                height: "320px",
                borderRadius: "12px",
                background: "#181614",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              <video
                ref={scrubberVideoRef}
                src={`/api/media/${media.id}`}
                muted
                playsInline
                crossOrigin="anonymous"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration || 1;
                  setScrubDuration(d);
                  e.currentTarget.currentTime = scrubTime;
                }}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  objectFit: "contain",
                }}
              />
            </div>
            <div className="stack" style={{ gap: "6px" }}>
              <div className="bar" style={{ padding: 0 }}>
                <small>Scrub timeline to pick exact frame</small>
                <small style={{ fontWeight: 700 }}>
                  {scrubTime.toFixed(1)}s / {scrubDuration.toFixed(1)}s
                </small>
              </div>
              <input
                type="range"
                min={0}
                max={scrubDuration || 1}
                step={0.05}
                value={scrubTime}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setScrubTime(t);
                  if (scrubberVideoRef.current) {
                    scrubberVideoRef.current.currentTime = t;
                  }
                }}
                style={{ width: "100%", accentColor: "var(--accent, #f5b841)" }}
              />
            </div>
            {extractingFrames ? (
              <small style={{ opacity: 0.7 }}>Generating video filmstrip…</small>
            ) : (
              videoFrames.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${videoFrames.length}, 1fr)`,
                    gap: "4px",
                    borderRadius: "8px",
                    overflow: "hidden",
                    border: "1px solid var(--line, #e7e2d8)",
                  }}
                >
                  {videoFrames.map((frame, idx) => (
                    <button
                      key={idx}
                      type="button"
                      style={{
                        padding: 0,
                        border: "none",
                        background: "#181614",
                        cursor: "pointer",
                        height: "52px",
                      }}
                      onClick={() => {
                        const t = (scrubDuration * (idx + 0.5)) / videoFrames.length;
                        setScrubTime(t);
                        if (scrubberVideoRef.current) {
                          scrubberVideoRef.current.currentTime = t;
                        }
                      }}
                    >
                      <img
                        src={frame}
                        alt={`Frame ${idx + 1}`}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "contain",
                          display: "block",
                        }}
                      />
                    </button>
                  ))}
                </div>
              )
            )}
            <div className="bar" style={{ padding: 0 }}>
              <button
                type="button"
                className="outline"
                onClick={() => setThumbModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={captureCurrentScrubberFrame}
              >
                Use this frame as cover
              </button>
            </div>
          </div>
        </Modal>
      )}
      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel || "Confirm"}
        danger={confirmState?.danger}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />
    </Modal>
  );
}
