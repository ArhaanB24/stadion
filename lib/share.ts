import {
  empty,
  loopSize,
  measure,
  uid,
  type Point,
  type Route,
  type Mode,
} from "./route";

const maxLinkData = 65536;
export const maxJsonBytes = 2_000_000;

export function snapshot(route: Route) {
  if (
    route.points.length < 2 ||
    route.segments.some((s) => s.status !== "ready")
  )
    throw Error("Complete the route before sharing.");
  return {
    name: route.name,
    points: route.points,
    mode: route.mode,
    loop: loopSize(route),
    laps: route.laps,
    measuredLapMeters: route.measuredLapMeters,
    segments: route.segments.map(({ mode, line }) => [mode, line]),
  };
}

function linkBase() {
  const url = new URL(
    process.env.NEXT_PUBLIC_SHARE_URL || "/",
    location.origin,
  );
  if (!["http:", "https:"].includes(url.protocol))
    throw Error("Configure an HTTP or HTTPS sharing URL.");
  url.search = "";
  return url;
}

export const validId = /^[A-Za-z0-9_-]{22}$/;

export async function createShortLink(route: Route) {
  const url = linkBase();
  const body = JSON.stringify(snapshot(route));
  if (new Blob([body]).size > maxJsonBytes)
    throw Error("This route is too large to share.");
  const response = await fetch("/api/shares", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (response.status === 429)
    throw Error("Too many links. Try again in a minute.");
  if (!response.ok)
    throw Error("Short link unavailable. Retry or create a long link.");
  const { id } = await response.json();
  if (typeof id !== "string" || !validId.test(id))
    throw Error("Invalid share response.");
  url.hash = "r=" + id;
  return url.href;
}

export async function shareLink(route: Route) {
  const blob = new Blob([JSON.stringify(snapshot(route))]);
  const tooLong = "This route has too much detail for a share link.";
  if (blob.size > maxJsonBytes) throw Error(tooLong);
  const bytes = new Uint8Array(
    await new Response(
      blob.stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer(),
  );
  if (Math.ceil((bytes.length * 4) / 3) > maxLinkData) throw Error(tooLong);
  const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const url = linkBase();
  url.hash = "route=v1." + base64;
  return url.href;
}

function point(p: unknown): p is Point {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    p.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Math.abs(p[0]) <= 90 &&
    Math.abs(p[1]) <= 180
  );
}
function mode(m: unknown): m is Mode {
  return m === "manual" || m === "paths";
}

export async function readShare(hash: string): Promise<Route> {
  const invalid = () =>
    new Error("This route link is incomplete or unsupported.");
  if (hash.startsWith("#r=")) {
    const id = hash.slice(3);
    if (!validId.test(id)) throw invalid();
    const response = await fetch("/api/shares?id=" + id, { cache: "no-store" });
    if (!response.ok)
      throw Error(
        response.status === 404
          ? "This route link no longer exists."
          : "Unable to load the route. Check your connection and retry.",
      );
    return parseSnapshot(await response.json());
  }
  if (hash.length > maxLinkData + 10 || !hash.startsWith("#route="))
    throw invalid();
  return decodePayload(hash.slice(7));
}

// Short links use the same format as legacy URLs but allow larger payloads.
export async function decodePayload(payload: unknown): Promise<Route> {
  const invalid = () => new Error("Invalid route payload.");
  if (
    typeof payload !== "string" ||
    payload.length > 2700000 ||
    !/^v1\.[A-Za-z0-9_-]+$/.test(payload)
  )
    throw invalid();
  const bytes = Uint8Array.from(
    atob(payload.slice(3).replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxJsonBytes) {
      await reader.cancel();
      throw invalid();
    }
    chunks.push(new Uint8Array(value));
  }
  return parseSnapshot(JSON.parse(await new Blob(chunks).text()));
}

export function parseSnapshot(data: unknown): Route {
  const invalid = () => new Error("Invalid route data.");
  if (!data || typeof data !== "object") throw invalid();
  const d = data as ReturnType<typeof snapshot>;
  if (
    !d ||
    typeof d.name !== "string" ||
    !d.name.trim() ||
    d.name.length > 80 ||
    !mode(d.mode) ||
    !Array.isArray(d.points) ||
    d.points.length < 2 ||
    !d.points.every(point) ||
    !Number.isInteger(d.loop) ||
    d.loop < 0 ||
    (d.loop > 0 && d.loop < 3) ||
    d.loop > d.points.length ||
    (d.measuredLapMeters !== undefined &&
      (typeof d.measuredLapMeters !== "number" ||
        !d.loop ||
        !Number.isFinite(d.measuredLapMeters) ||
        d.measuredLapMeters < 1 ||
        d.measuredLapMeters > 1000000)) ||
    !Number.isInteger(d.laps) ||
    d.laps < 1 ||
    d.laps > 9999 ||
    (!d.loop && d.laps !== 1) ||
    !Array.isArray(d.segments) ||
    d.segments.length !== d.points.length - 1 + Number(d.loop > 0)
  )
    throw invalid();
  const segments = d.segments.map((s: unknown) => {
    if (
      !Array.isArray(s) ||
      s.length !== 2 ||
      !mode(s[0]) ||
      !Array.isArray(s[1]) ||
      s[1].length < 2 ||
      !s[1].every(point)
    )
      throw invalid();
    return { key: uid(), mode: s[0], line: s[1], status: "ready" as const };
  });
  return measure({
    ...empty(),
    name: d.name,
    points: d.points,
    mode: d.mode,
    closed: d.loop > 0,
    loopSize: d.loop || undefined,
    laps: d.laps,
    measuredLapMeters: d.measuredLapMeters,
    segments,
  });
}
