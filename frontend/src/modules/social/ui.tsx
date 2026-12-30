import {
  useRef,
  useEffect,
  useState,
  ReactNode,
  createContext,
  useContext,
} from "react";
import {
  CalendarDays,
  X,
  Image,
  Clapperboard,
  CircleDashed,
  Video,
  Type,
} from "lucide-react";
import {
  FaInstagram,
  FaLinkedinIn,
  FaFacebookF,
  FaYoutube,
  FaThreads,
  FaPinterestP,
} from "react-icons/fa6";
import type {
  Network,
  Kind,
  Account,
  Workspace,
  Asset,
  Post,
} from "../../types";
import { base } from "../../services/api";

export const platforms = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  x: "Threads",
  pinterest: "Pinterest",
};
export const networks = Object.keys(platforms) as Network[];
const icons = {
  instagram: FaInstagram,
  facebook: FaFacebookF,
  linkedin: FaLinkedinIn,
  youtube: FaYoutube,
  x: FaThreads,
  pinterest: FaPinterestP,
};
export const kinds = {
  image: "Image post",
  reel: "Reel",
  story: "Story",
  video: "Video",
  text: "Text",
};
export const kindIcons = {
  image: Image,
  reel: Clapperboard,
  story: CircleDashed,
  video: Video,
  text: Type,
};
export const states: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  submitted: "Submitted",
  simulated: "Simulated",
  failed: "Failed",
  review: "Check delivery",
};
export const format = (n: Network, k: Kind) =>
  n === "pinterest"
    ? k === "image"
      ? "Pin"
      : "Video Pin"
    : k === "reel" && n === "youtube"
      ? "Video · Shorts eligible if qualified"
      : k === "reel" && ["x", "linkedin"].includes(n)
        ? "Video post"
        : k === "video" && n === "instagram"
          ? "Reel"
          : kinds[k];
export const usable = (a: Account, w: Workspace) =>
  a.enabled && !!a.sandbox !== w.live;
export const isCompatible = (n: Network, k: Kind) =>
  k === "story"
    ? ["instagram", "facebook"].includes(n)
    : n === "youtube" || n === "pinterest"
      ? n === "pinterest"
        ? ["image", "reel", "video"].includes(k)
        : ["video", "reel"].includes(k)
      : !(n === "instagram" && k === "text");
export const status = (p: Post) =>
  [
    "review",
    "failed",
    "publishing",
    "scheduled",
    "draft",
    "submitted",
    "published",
    "simulated",
  ].find((s) => p.deliveries.some((d) => d.status === s)) || "draft";
export const editable = (p: Post) =>
  p.deliveries.every((d) => ["draft", "scheduled"].includes(d.status));
export const mediaUrl = (id: string, thumb = false) =>
  base + "/media/" + id + (thumb ? "?preview=true" : "");
export const Hub = createContext<{
  w: Workspace;
  reload: () => void;
  manage: (company?: number, invite?: boolean) => void;
  edit: boolean;
  owner: boolean;
  notify: (s: string) => void;
}>(null!);
export const useHub = () => useContext(Hub);
export function Brand() {
  return (
    <div className="brand">
      <span>
        <CalendarDays size={22} strokeWidth={2.3} />
      </span>
      Posting
    </div>
  );
}
export function Net({ n }: { n: Network }) {
  const I = icons[n];
  return (
    <span className={"net " + n} title={platforms[n]} aria-label={platforms[n]}>
      <I />
    </span>
  );
}
export function State({ s }: { s: string }) {
  return (
    <span className={"state " + s}>
      <i />
      {states[s]}
    </span>
  );
}
export function Preview({ m, poster }: { m: Asset; poster?: string }) {
  return m.video ? (
    <video
      controls
      playsInline
      poster={poster || mediaUrl(m.id, true)}
      src={mediaUrl(m.id)}
      onEnded={(e) => e.currentTarget.load()}
    />
  ) : (
    <img src={mediaUrl(m.id)} alt={m.name} />
  );
}
export function Modal({
  children,
  close,
  title,
  wide = false,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={wide ? "wide" : ""}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        close();
      }}
    >
      <div className="bar modalbar">
        <h2>{title}</h2>
        <button
          aria-label="Close"
          type="button"
          className="icon"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function useDelay(value: string) {
  const [v, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), 230);
    return () => clearTimeout(id);
  }, [value]);
  return v;
}
export function useJob() {
  const [busy, set] = useState(false),
    [error, err] = useState("");
  const lock = useRef(false);
  async function run(cb: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    set(true);
    err("");
    try {
      await cb();
    } catch (e) {
      err((e as Error).message);
    } finally {
      lock.current = false;
      set(false);
    }
  }
  return { busy, error, run, err };
}
