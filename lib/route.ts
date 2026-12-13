export type Point = [number, number];
export type Mode = "paths" | "manual";
export type Segment = {
  key: string;
  mode: Mode;
  status: "ready" | "pending" | "failed";
  line: Point[];
};
export type Route = {
  id: string;
  name: string;
  points: Point[];
  segments: Segment[];
  mode: Mode;
  closed: boolean;
  measuredLapMeters?: number;
  loopSize?: number; // Number of waypoints in the repeated circuit, before its continuation.
  laps: number;
  distance: number;
  edited: string;
};
export const uid = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
export function length(line: Point[]) {
  let d = 0;
  const rad = Math.PI / 180;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1],
      [c, e] = line[i];
    const h =
      Math.sin(((c - a) * rad) / 2) ** 2 +
      Math.cos(a * rad) *
        Math.cos(c * rad) *
        Math.sin(((e - b) * rad) / 2) ** 2;
    d += 12742008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
  }
  return d;
}
export function loopSize(r: Route) {
  return r.closed ? (r.loopSize ?? r.points.length) : 0;
}
export function endpoints(r: Route, index: number): [number, number] {
  const size = loopSize(r);
  if (size && index === size - 1) return [index, 0];
  if (size && index >= size) return [index === size ? 0 : index - 1, index];
  return [index, index + 1];
}
export function distances(r: Route) {
  const size = loopSize(r);
  let lap = 0,
    onward = 0;
  r.segments.forEach((s, i) => {
    if (s.status !== "ready") return;
    if (i < size) lap += length(s.line);
    else onward += length(s.line);
  });
  return {
    lap: lap && r.measuredLapMeters ? r.measuredLapMeters : lap,
    onward,
  };
}
export function measure(r: Route): Route {
  const { lap, onward } = distances(r);
  return {
    ...r,
    measuredLapMeters: r.closed ? r.measuredLapMeters : undefined,
    distance: lap * r.laps + onward,
  };
}
export function makeSegment(a: Point, b: Point, mode: Mode): Segment {
  return {
    key: uid(),
    mode,
    status: mode === "manual" ? "ready" : "pending",
    line: [a, b],
  };
}
export function empty(): Route {
  return {
    id: uid(),
    name: "Untitled route",
    points: [],
    segments: [],
    mode: "paths",
    closed: false,
    laps: 1,
    distance: 0,
    edited: new Date().toISOString(),
  };
}
export function reshape(
  route: Route,
  points: Point[],
  closed = route.closed,
): Route {
  const loopPoints = new Set(route.points.slice(0, loopSize(route)));
  const size = closed
    ? route.closed
      ? points.filter((p) => loopPoints.has(p)).length
      : points.length
    : 0;
  closed = size >= 3;
  const next = {
    ...route,
    points,
    closed,
    loopSize: closed ? size : undefined,
    laps: closed ? route.laps : 1,
  };
  const existing = new Map<Point, Map<Point, Segment>>();
  route.segments.forEach((segment, i) => {
    const [a, b] = endpoints(route, i);
    const from = route.points[a],
      to = route.points[b];
    if (!existing.has(from)) existing.set(from, new Map());
    existing.get(from)!.set(to, segment);
  });
  next.segments = Array.from(
    { length: Math.max(0, points.length - 1 + Number(closed)) },
    (_, i) => {
      const [a, b] = endpoints(next, i),
        from = points[a],
        to = points[b];
      return existing.get(from)?.get(to) ?? makeSegment(from, to, route.mode);
    },
  );
  return measure(next);
}
// Keep the finish in place while replacing its approach via a known ground exit.
export function exitToFinish(route: Route, cornerIndex: number): Route {
  const last = route.points.length - 1;
  if (
    cornerIndex < 0 ||
    cornerIndex >= last ||
    loopSize(route) === route.points.length
  )
    return route;
  const [from] = endpoints(route, route.segments.length - 1);
  const approach = route.points[from],
    corner = route.points[cornerIndex],
    finish = route.points[last];
  const alreadyAtCorner =
    approach[0] === corner[0] && approach[1] === corner[1];
  const points = route.points.slice(0, last);
  const segments = route.segments.slice(0, -1);
  if (!alreadyAtCorner) {
    points.push([...corner]);
    segments.push(makeSegment(approach, corner, "manual"));
  }
  points.push(finish);
  segments.push(makeSegment(corner, finish, "manual"));
  return measure({ ...route, points, segments });
}
export function unrepeat(r: Route): Route {
  const size = loopSize(r);
  if (size === r.points.length) return reshape(r, r.points, false);
  const points = [
    ...r.points.slice(0, size),
    [...r.points[0]] as Point,
    ...r.points.slice(size),
  ];
  return measure({ ...r, points, closed: false, loopSize: undefined, laps: 1 });
}
export function display(m: number, u: "km" | "mi") {
  return (m / (u === "km" ? 1000 : 1609.344)).toFixed(2);
}

// Offer to trim only when the last leg passes the start, reaches waypoint
// two again and then retraces the opening edge. Out-and-backs can be intentional.
export function trimLapOvershoot(r: Route): Route | null {
  const n = loopSize(r);
  if (n < 4) return null;
  const first = r.segments[0].line,
    back = r.segments[n - 1].line;
  const approach = r.segments[n - 2],
    line = approach.line;
  if (
    first.length !== 2 ||
    back.length !== 2 ||
    line.length < 2 ||
    length(first) < 5 ||
    length([first[0], back[1]]) > 1 ||
    length([first[1], back[0]]) > 1 ||
    length([line.at(-1)!, back[0]]) > 1
  )
    return null;
  const from = line.at(-2)!,
    start = first[0];
  const a = length([from, start]),
    b = length([start, back[0]]),
    c = length([from, back[0]]);
  // Cross-track distance to the final straight edge, by Heron's formula.
  if (a < 1 || c <= Math.max(a, b)) return null;
  const s = (a + b + c) / 2;
  if ((2 * Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c)))) / c > 2)
    return null;
  const closing = {
    ...approach,
    key: uid(),
    line: [...line.slice(0, -1), start],
  };
  return measure({
    ...r,
    loopSize: n - 1,
    measuredLapMeters: undefined,
    points: [...r.points.slice(0, n - 1), ...r.points.slice(n)],
    segments: [...r.segments.slice(0, n - 2), closing, ...r.segments.slice(n)],
  });
}
