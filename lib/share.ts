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
const maxJsonBytes = 2_000_000;

export async function shareLink(route: Route) {
  if (
    route.points.length < 2 ||
    route.segments.some((s) => s.status !== "ready")
  )
    throw Error("Complete the route before sharing.");
  const data = JSON.stringify({
    name: route.name,
    points: route.points,
    mode: route.mode,
    loop: loopSize(route),
    laps: route.laps,
    measuredLapMeters: route.measuredLapMeters,
    segments: route.segments.map(({ mode, line }) => [mode, line]),
  });
  const blob = new Blob([data]);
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
  const url = new URL(
    process.env.NEXT_PUBLIC_SHARE_URL || location.pathname,
    location.origin,
  );
  if (!["http:", "https:"].includes(url.protocol))
    throw Error("Configure an HTTP or HTTPS sharing URL.");
  url.search = "";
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
  if (
    hash.length > maxLinkData + 10 ||
    !/^#route=v1\.[A-Za-z0-9_-]+$/.test(hash)
  )
    throw invalid();
  const bytes = Uint8Array.from(
    atob(hash.slice(10).replaceAll("-", "+").replaceAll("_", "/")),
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
  const d = JSON.parse(await new Blob(chunks).text());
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
      (!d.loop ||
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
