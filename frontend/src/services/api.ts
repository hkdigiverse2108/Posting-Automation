export const base = import.meta.env.VITE_API_URL || "/api";
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const file = body instanceof FormData;
  const r = await fetch(base + path, {
    method,
    signal,
    headers: {
      "X-Planner": "1",
      ...(!file && body ? { "Content-Type": "application/json" } : {}),
    },
    body: file ? body : body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => null);
  if (r.status === 401 && !["/login", "/me"].includes(path)) location.reload();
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
