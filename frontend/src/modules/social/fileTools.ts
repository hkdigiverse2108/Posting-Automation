import { useEffect, useState } from "react";
import { api } from "../../services/api";
import type { Scope, Post, CatalogFile, Kind, Workspace } from "../../types";

export const root: Scope = { company: 0, account: 0 };
export const countText = (n: number, noun = "file") =>
  n + " " + noun + (n === 1 ? "" : "s");
export const duration = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
export const when = (t: number, clock = false) =>
  new Date(t * 1000).toLocaleString("en-GB", {
    dateStyle: "medium",
    ...(clock ? { timeStyle: "short" } : {}),
  });
export const nameOf = (a: CatalogFile) =>
  a.title || a.example || a.name.replace(/\.[^.]+$/, "") || a.name;
export const kindOf = (a: CatalogFile): Kind =>
  a.kinds[0] || a.kind || (a.video ? "video" : "image");
export const source = (w: Workspace, s: Scope) =>
  w.accounts.find((a) => a.id === s.account)?.company || s.company;
export function dayBoundary(value: string, next = false) {
  const d = new Date(value + "T00:00:00");
  if (next) d.setDate(d.getDate() + 1);
  return String(Math.floor(d.getTime() / 1000));
}
export type Page<T> = { items: T[]; total: number };
export function useResource<T>(url: string, version: number, watch = false) {
  const [data, set] = useState<T>(),
    [error, fail] = useState(""),
    [loading, wait] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const result = await api<T>(url, "GET", undefined, abort.signal);
        if (!abort.signal.aborted) {
          set(result);
          fail("");
        }
      } catch (e) {
        if (!abort.signal.aborted) fail((e as Error).message);
      } finally {
        pending = false;
        if (!abort.signal.aborted) wait(false);
      }
    };
    set(undefined);
    fail("");
    wait(true);
    load();
    const id = watch
      ? setInterval(() => {
          if (document.visibilityState === "visible") load();
        }, 15000)
      : undefined;
    return () => {
      abort.abort();
      clearInterval(id);
    };
  }, [url, version, watch]);
  return { data, error, loading };
}
export const targets = (
  post: Post,
  w: Workspace,
  scope: Scope,
  network: string,
  state: string,
) =>
  post.deliveries.filter((d) => {
    const a = w.accounts.find((x) => x.id === d.account);
    return (
      (!scope.account || d.account === scope.account) &&
      (!scope.company || a?.company === scope.company) &&
      (!network || a?.network === network) &&
      (!state || state === d.status)
    );
  });
