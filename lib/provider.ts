const queues = new Map<string, Promise<void>>();
const caches = new Map<string, { at: number; value: unknown }>();
export async function provider(url: URL, service: string) {
  const key = url.href,
    hit = caches.get(key);
  if (hit && Date.now() - hit.at < 86400000) return hit.value;
  const last = queues.get(service) ?? Promise.resolve();
  queues.set(
    service,
    last.then(() => new Promise<void>((resolve) => setTimeout(resolve, 1100))),
  );
  await last;
  const token =
    service === "walking"
      ? process.env.WALKING_ROUTE_TOKEN
      : process.env.PLACE_SEARCH_TOKEN;
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        process.env.PROVIDER_USER_AGENT ||
        "Stadion/1.0 (running route planner)",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Provider unavailable");
  const value = await response.json();
  if (caches.size >= 500) caches.delete(caches.keys().next().value!);
  caches.set(key, { at: Date.now(), value });
  return value;
}
