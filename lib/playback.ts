import { length, loopSize, type Point, type Route } from "./route";

type Edge = { from: Point; to: Point; start: number; end: number };
function section() {
  return { edges: [] as Edge[], distance: 0 };
}
export function playbackPath(route: Route) {
  const loop = section(),
    onward = section(),
    size = loopSize(route);
  route.segments.forEach((s, index) => {
    const part = index < size ? loop : onward;
    for (let i = 1; i < s.line.length; i++) {
      const from = s.line[i - 1],
        to = s.line[i],
        meters = length([from, to]);
      if (meters > 0) {
        const start = part.distance;
        part.distance += meters;
        part.edges.push({ from, to, start, end: part.distance });
      }
    }
  });
  if (loop.distance && route.measuredLapMeters) {
    const scale = route.measuredLapMeters / loop.distance;
    for (const edge of loop.edges) {
      edge.start *= scale;
      edge.end *= scale;
    }
    loop.distance = route.measuredLapMeters;
  }
  return {
    loop,
    onward,
    laps: route.laps,
    total: loop.distance * route.laps + onward.distance,
  };
}
export function playbackFrame(
  path: ReturnType<typeof playbackPath>,
  fraction: number,
) {
  const meters = path.total * Math.max(0, Math.min(1, fraction)),
    circuit = path.loop.distance * path.laps;
  const inLoop =
    path.loop.distance > 0 && (meters < circuit || !path.onward.edges.length);
  const part = inLoop ? path.loop : path.onward;
  if (!part.edges.length) return null;
  const lap = inLoop
    ? Math.min(path.laps, Math.floor(meters / path.loop.distance) + 1)
    : 0;
  const offset = inLoop
    ? meters - (lap - 1) * path.loop.distance
    : meters - circuit;
  let low = 0,
    high = part.edges.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (part.edges[mid].end <= offset) low = mid + 1;
    else high = mid;
  }
  const { from, to, start, end } = part.edges[low],
    t = Math.max(0, Math.min(1, (offset - start) / (end - start)));
  const position: Point = [
    from[0] + t * (to[0] - from[0]),
    from[1] + t * (to[1] - from[1]),
  ];
  const angle =
    (Math.atan2(
      (to[1] - from[1]) * Math.cos((position[0] * Math.PI) / 180),
      to[0] - from[0],
    ) *
      180) /
    Math.PI;
  return { position, angle, meters, lap };
}
