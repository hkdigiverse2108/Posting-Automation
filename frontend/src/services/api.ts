export const base = import.meta.env.VITE_API_URL || "/api";
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("You appear to be offline. Check your internet connection.");
  }
  const file = body instanceof FormData;
  const effectiveTimeout =
    timeoutMs ??
    (file ||
    path.startsWith("/media") ||
    path.startsWith("/hrms/prepare") ||
    path.startsWith("/hrms/import") ||
    path.startsWith("/ai/captions")
      ? 300000
      : 30000);
  const timeoutSignal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(effectiveTimeout)
      : undefined;
  const mergedSignal =
    signal && timeoutSignal && "any" in AbortSignal
      ? AbortSignal.any([signal, timeoutSignal])
      : signal || timeoutSignal;

  let r: Response;
  try {
    r = await fetch(base + path, {
      method,
      signal: mergedSignal,
      headers: {
        "X-Planner": "1",
        ...(!file && body ? { "Content-Type": "application/json" } : {}),
      },
      body: file ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if ((err as Error)?.name === "TimeoutError") {
      throw new Error("Request timed out. Please try again.");
    }
    if ((err as Error)?.name === "AbortError") {
      throw err;
    }
    throw new Error("Network error. Check your connection and try again.");
  }

  const d = await r.json().catch(() => null);
  if (r.status === 401 && !["/login", "/me"].includes(path)) {
    window.dispatchEvent(new CustomEvent("planner:unauthorized"));
    throw new Error("Session expired. Please sign in again.");
  }
  if (r.status === 502 || r.status === 503) {
    throw new Error("Service temporarily unavailable. Please try again shortly.");
  }
  if (!r.ok)
    throw new Error(
      typeof d?.detail === "string"
        ? d.detail
        : d?.detail?.[0]?.msg ||
            (r.status === 413
              ? "File too large"
              : "Request failed. Please try again."),
    );
  return d;
}
