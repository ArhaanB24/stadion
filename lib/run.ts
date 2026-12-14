import { length, uid, type Point, type Route } from "./route";
import { playbackPath } from "./playback";

export type Goal = {
  kind: "planned" | "laps" | "distance";
  value: number;
  reverse: boolean;
};
type Edge = { from: Point; to: Point; start: number; end: number };
type Section = { edges: Edge[]; distance: number };
export type Course = {
  loop: Section;
  tail: Section;
  loopEnd: number;
  target: number;
};
export type Check = {
  meters: number;
  time: number;
  elapsed: number;
  lap: boolean;
  km: boolean;
  estimated: boolean;
  recovered?: boolean;
};
export type Session = {
  id: string;
  route: Route;
  goal: Goal;
  target: number;
  lapMeters: number;
  started: number;
  since: number | null;
  banked: number;
  ended: number | null;
  state: "running" | "paused" | "finished" | "ended";
  checks: Check[];
  averagePace: number | null;
  lapSplits: Split[];
  kmSplits: Split[];
};
export type Split = {
  number: number;
  elapsed: number;
  duration: number;
  estimated: boolean;
};
export type RunBook = { active: Session | null; history: Session[] };
export const runKey = "stadion.runs.v1";
export const meters = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 0.00051;

function orient(part: Section, size: number, reverse: boolean): Section {
  if (!part.edges.length) return { edges: [], distance: 0 };
  let sum = 0;
  const ordered = reverse ? [...part.edges].reverse() : part.edges;
  const edges = ordered.map((e) => {
    const start = sum;
    sum += ((e.end - e.start) * size) / part.distance;
    return {
      from: reverse ? e.to : e.from,
      to: reverse ? e.from : e.to,
      start,
      end: sum,
    };
  });
  return { edges, distance: size };
}
export function courseFor(route: Route, goal: Goal): Course {
  const path = playbackPath(route);
  // Older drafts have total measured distance and a lap count, including any
  // single onward leg. Preserve their measurement when constructing a circuit.
  const saved =
    Number.isFinite(route.distance) && route.distance > 0
      ? route.distance
      : path.total;
  const inferredLap = (saved - path.onward.distance) / route.laps;
  const lap = path.loop.distance
    ? meters(
        route.measuredLapMeters && route.measuredLapMeters > 0
          ? route.measuredLapMeters
          : inferredLap > 0
            ? inferredLap
            : path.loop.distance,
      )
    : 0;
  const loop = orient(path.loop, lap, goal.reverse);
  const tail = orient(
    path.onward,
    lap ? path.onward.distance : saved,
    !lap && goal.reverse,
  );
  const target = meters(
    goal.kind === "planned"
      ? lap * route.laps + tail.distance
      : goal.kind === "laps"
        ? goal.value * lap
        : goal.value,
  );
  return {
    loop,
    tail: lap && goal.kind !== "planned" ? { edges: [], distance: 0 } : tail,
    loopEnd: lap
      ? goal.kind === "planned"
        ? meters(lap * route.laps)
        : target
      : 0,
    target,
  };
}
function edgeAt(part: Section, d: number) {
  let lo = 0,
    hi = part.edges.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (part.edges[mid].end < d) lo = mid + 1;
    else hi = mid;
  }
  return part.edges[lo];
}
export function at(course: Course, d: number): Point {
  const loop = course.loop.distance;
  const inLoop = loop > 0 && (d < course.loopEnd || !course.tail.edges.length);
  const part = inLoop ? course.loop : course.tail;
  const offset = inLoop
    ? Math.max(0, d) % loop
    : Math.max(0, d - course.loopEnd);
  const e = edgeAt(part, offset);
  const t = Math.min(1, Math.max(0, (offset - e.start) / (e.end - e.start)));
  return [
    e.from[0] + (e.to[0] - e.from[0]) * t,
    e.from[1] + (e.to[1] - e.from[1]) * t,
  ];
}
export const reminders = [500, 100] as const;
export function nextGate(c: Course, last: number) {
  const next = (step: number) =>
    meters((Math.floor((last + EPS) / step) + 1) * step);
  const boundary = c.loop.distance ? next(c.loop.distance) : Infinity;
  return Math.min(
    next(25),
    next(1000),
    ...reminders.map((remaining) => {
      const gate = meters(c.target - remaining);
      // Leave room for a reliable forward approach on short runs.
      return gate >= 15 && gate > last + EPS ? gate : Infinity;
    }),
    boundary <= c.loopEnd + EPS ? boundary : Infinity,
    c.target,
  );
}
export function elapsed(s: Session, now: number) {
  return s.banked + (s.since === null ? 0 : Math.max(0, now - s.since));
}
export function confirmed(s: Session) {
  return s.checks.at(-1)?.meters ?? 0;
}
export function hasRecovery(s: Session) {
  return s.checks.some((check) => check.recovered);
}
export function startRun(route: Route, goal: Goal, now: number): Session {
  const c = courseFor(route, goal);
  if (
    !Number.isFinite(c.target) ||
    c.target <= 0 ||
    (goal.kind === "laps" &&
      (!Number.isInteger(goal.value) || goal.value > 9999)) ||
    (!route.closed && c.target > c.tail.distance + EPS) ||
    route.segments.some((s) => s.status !== "ready")
  )
    throw Error("Choose a valid route and goal.");
  return {
    id: uid(),
    route: structuredClone(route),
    goal: { ...goal },
    target: c.target,
    lapMeters: c.loop.distance,
    started: now,
    since: now,
    banked: 0,
    ended: null,
    state: "running",
    checks: [],
    averagePace: null,
    lapSplits: [],
    kmSplits: [],
  };
}
export function pauseRun(s: Session, now: number): Session {
  return s.state === "running"
    ? { ...s, state: "paused", banked: elapsed(s, now), since: null }
    : s;
}
export function resumeRun(s: Session, now: number): Session {
  return s.state === "paused" ? { ...s, state: "running", since: now } : s;
}
export function finishRun(s: Session, now: number, complete: boolean): Session {
  const duration = elapsed(s, now),
    d = confirmed(s);
  const splits = (key: "lap" | "km") => {
    let previous = 0;
    let previousEstimated = false;
    return s.checks
      .filter((c) => c[key])
      .map((c, i) => {
        const split = {
          number: i + 1,
          elapsed: c.elapsed,
          duration: c.elapsed - previous,
          estimated: previousEstimated || c.estimated,
        };
        previous = c.elapsed;
        previousEstimated = c.estimated;
        return split;
      });
  };
  return {
    ...s,
    ended: now,
    state: complete ? "finished" : "ended",
    banked: duration,
    since: null,
    averagePace: d ? duration / d : null,
    lapSplits: splits("lap"),
    kmSplits: splits("km"),
  };
}
export function recentPace(checks: Check[]) {
  const recent = checks.slice(-5),
    a = recent[0],
    b = recent.at(-1);
  return a && b && b.meters > a.meters
    ? (b.elapsed - a.elapsed) / (b.meters - a.meters)
    : null;
}
export type Fix = { p: Point; t: number; accuracy: number };
type Sample = Fix & { station: number };
type Anchor = Pick<Sample, "station" | "t">;
export type Evidence = {
  lastTime: number;
  samples: Sample[];
  anchor?: Anchor;
  reconnect?: Sample;
  interrupted?: boolean;
};
export const freshEvidence = (): Evidence => ({
  lastTime: -Infinity,
  samples: [],
});
export const gapMs = 10000;
const delta = (a: Point, b: Point): [number, number] => [
  (b[1] - a[1]) * 111195 * Math.cos(((a[0] + b[0]) * Math.PI) / 360),
  (b[0] - a[0]) * 111195,
];
function projection(p: Point, a: Point, b: Point) {
  const [x, y] = delta(a, p),
    [dx, dy] = delta(a, b),
    sq = dx * dx + dy * dy;
  const raw = sq ? (x * dx + y * dy) / sq : 0,
    t = Math.min(1, Math.max(0, raw));
  return { t, raw, miss: Math.hypot(x - t * dx, y - t * dy) };
}
function locate(
  c: Course,
  fix: Fix,
  reference: number,
  recovering = false,
): number | null {
  const choices: { s: number; miss: number; edge: Edge }[] = [];
  const project = (part: Section, isLoop: boolean) => {
    for (const e of part.edges) {
      let { t, raw, miss } = projection(fix.p, e.from, e.to);
      // Allow a short, aligned run-out beyond an open finish during a gap.
      if (
        recovering &&
        !isLoop &&
        e === part.edges.at(-1) &&
        raw > 1 &&
        miss <= 50
      ) {
        const along = (raw - 1) * length([e.from, e.to]);
        miss = Math.sqrt(Math.max(0, miss * miss - along * along));
        t = raw;
      }
      if (miss > Math.min(13, fix.accuracy + 4)) continue;
      let s = e.start + t * (e.end - e.start);
      if (isLoop) {
        s += Math.round((reference - s) / part.distance) * part.distance;
        // Pick the first forward occurrence, never additional laps based on pace.
        if (recovering && s < reference - Math.max(15, 2 * fix.accuracy))
          s += part.distance;
        if (
          c.tail.edges.length &&
          (s > c.loopEnd + EPS || reference > c.loopEnd + EPS)
        )
          continue;
      } else {
        s += c.loopEnd;
        if (
          c.loopEnd &&
          reference < c.loopEnd - (recovering ? c.loop.distance : 25)
        )
          continue;
      }
      choices.push({ s, miss, edge: e });
    }
  };
  project(c.loop, true);
  project(c.tail, false);
  choices.sort(
    (a, b) =>
      meters(a.miss) - meters(b.miss) ||
      Math.abs(a.s - reference) - Math.abs(b.s - reference),
  );
  const best = choices[0];
  if (!best) return null;
  // Identical streets traversed in opposite directions share a projection.
  // Stay on the current traversal. Distinct parallel streets and unrelated
  // intersections must still hold progress until the next unambiguous fix.
  const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
  const retraced = choices.some(
    (v) =>
      Math.abs(v.s - best.s) > 10 &&
      same(v.edge.from, best.edge.to) &&
      same(v.edge.to, best.edge.from),
  );
  for (const v of choices) {
    if (
      v.miss > best.miss + Math.max(2, fix.accuracy) ||
      Math.abs(v.s - best.s) <= Math.max(10, 2 * fix.accuracy)
    )
      continue;
    if (
      !recovering &&
      retraced &&
      (same(v.edge.from, best.edge.to) ||
        same(v.edge.to, best.edge.from) ||
        same(v.edge.from, best.edge.from) ||
        same(v.edge.to, best.edge.to))
    )
      continue;
    return null;
  }
  return best.s;
}
function signedGate(c: Course, d: number, p: Point) {
  const center = at(c, d),
    before = at(c, Math.max(0, d - 1)),
    after = at(c, Math.min(c.target, d + 1));
  const [x, y] = delta(center, p),
    [dx, dy] = delta(before, after);
  return (x * dx + y * dy) / (Math.hypot(dx, dy) || 1);
}
const recoverySpeedLimit = 8; // m/s, used only to reject impossible jumps
const hold =
  "Progress unconfirmed. Keep moving forward on the route to reconnect.";

function checkpoint(
  c: Course,
  s: Session,
  gate: number,
  time: number,
  estimated: boolean,
): Check {
  const lap = c.loop.distance;
  return {
    meters: gate,
    time,
    elapsed: elapsed(s, time),
    lap:
      lap > 0 &&
      gate <= c.loopEnd + EPS &&
      Math.abs(gate - Math.round(gate / lap) * lap) < EPS,
    km: Math.abs(gate / 1000 - Math.round(gate / 1000)) < 1e-8,
    estimated,
  };
}

// Only interpolate the missing interval after independent evidence of forward
// travel. The measured course supplies all distances, including the exit leg.
function recover(
  s: Session,
  c: Course,
  memory: Evidence,
  anchor: Anchor,
  fix: Fix,
) {
  const first = memory.reconnect;
  const station = locate(c, fix, first?.station ?? anchor.station, true);
  const lap = c.loop.distance;
  const margin = Math.max(3, fix.accuracy + (first?.accuracy ?? 0));
  const limit =
    lap && anchor.station < c.loopEnd
      ? (Math.floor(anchor.station / lap) + 2) * lap
      : Infinity;
  if (
    station === null ||
    station <= anchor.station ||
    Math.min(station, c.loopEnd) >= limit ||
    station - anchor.station >
      (recoverySpeedLimit * (fix.t - anchor.t)) / 1000 + fix.accuracy
  ) {
    memory.reconnect = undefined;
    return null;
  }
  const current = { ...fix, station };
  if (!first || fix.t - first.t > gapMs) {
    memory.reconnect = current;
    return null;
  }
  const advance = station - first.station;
  const chord = length([first.p, fix.p]);
  if (
    advance < -margin ||
    advance > (recoverySpeedLimit * (fix.t - first.t)) / 1000 + margin ||
    Math.abs(advance - chord) > margin + 2
  ) {
    memory.reconnect = undefined;
    return null;
  }
  if (advance <= margin || chord <= margin) return null;

  const end = Math.min(c.target, meters(station));
  if (end <= confirmed(s)) return null;
  const hits: Check[] = [];
  let last = confirmed(s);
  while (last < end) {
    const gate = Math.min(nextGate(c, last), end);
    const from = gate > first.station ? first : anchor;
    const to = gate > first.station ? current : first;
    const fraction = Math.min(
      1,
      Math.max(0, (gate - from.station) / (to.station - from.station)),
    );
    const time = from.t + fraction * (to.t - from.t);
    hits.push({ ...checkpoint(c, s, gate, time, true), recovered: true });
    last = gate;
  }
  memory.reconnect = undefined;
  memory.interrupted = false;
  memory.samples = [first, current];
  memory.anchor = current;
  const updated = { ...s, checks: [...s.checks, ...hits] };
  return end === c.target
    ? finishRun(updated, hits.at(-1)!.time, true)
    : updated;
}
export function trackFix(
  s: Session,
  c: Course,
  memory: Evidence,
  fix: Fix,
): { session: Session; message: string } {
  const result = (message: string, session = s) => ({ session, message });
  const lose = () => {
    memory.reconnect = undefined;
    memory.samples = [];
    return result(hold);
  };
  if (
    s.state !== "running" ||
    s.since === null ||
    fix.t < s.since ||
    fix.t <= memory.lastTime
  )
    return result("");
  if (!Number.isFinite(fix.t)) return lose();
  const gap = fix.t - memory.lastTime;
  memory.lastTime = fix.t;
  if (
    !fix.p.every(Number.isFinite) ||
    !Number.isFinite(fix.accuracy) ||
    fix.accuracy < 0 ||
    fix.accuracy > 15
  ) {
    memory.interrupted = true;
    return lose();
  }
  if (
    gap > gapMs ||
    (memory.samples.length &&
      fix.t - memory.samples[memory.samples.length - 1].t > gapMs)
  ) {
    memory.samples = [];
    memory.reconnect = undefined;
  }
  const last = confirmed(s),
    previous = memory.samples.at(-1);
  const check = s.checks.at(-1);
  const anchor =
    memory.anchor &&
    memory.anchor.station + EPS >= last &&
    memory.anchor.t >= s.since
      ? memory.anchor
      : check && check.time >= s.since
        ? { station: last, t: check.time }
        : undefined;
  if (anchor && fix.t <= anchor.t) return lose();
  const station = locate(c, fix, previous?.station ?? last);
  const near = Math.min(7, Math.max(3, fix.accuracy));
  if (
    !previous &&
    anchor &&
    (memory.interrupted || fix.t - anchor.t > gapMs) &&
    (memory.reconnect || station === null || Math.abs(station - last) > near)
  ) {
    const recovered = recover(s, c, memory, anchor, fix);
    return recovered
      ? result("GPS reconnected · gap estimated", recovered)
      : result(hold);
  }
  // Keep the last trustworthy approach briefly through an intersection.
  // A later fix must still pass the time, direction and chord checks.
  if (station === null) return result(hold);

  const current = { ...fix, station };
  if (!previous) {
    if (Math.abs(station - last) > near) return lose();
    memory.interrupted = false;
    memory.samples = [current];
    memory.anchor = { station: Math.max(last, station), t: fix.t };
    return result("Waiting for forward movement");
  }
  const travel = station - previous.station,
    dt = (fix.t - previous.t) / 1000,
    chord = length([previous.p, fix.p]);
  const tolerance = Math.max(2, previous.accuracy, fix.accuracy);
  if (
    travel < -tolerance ||
    Math.abs(travel) > 12 * dt + tolerance ||
    chord > 12 * dt + tolerance ||
    travel > chord + 2 * tolerance + 2
  )
    return lose();
  // A chord through a bend, or across the infield, is not evidence of running its arc.
  for (let d = previous.station + 4; d < station; d += 4) {
    if (
      projection(at(c, Math.max(0, d)), previous.p, fix.p).miss >
      tolerance + 2
    )
      return lose();
  }
  memory.samples.push(current);
  memory.samples = memory.samples.filter((f) => fix.t - f.t <= gapMs);
  const hits: Check[] = [];
  let gate = nextGate(c, last);
  while (gate <= station + EPS && gate > last) {
    const samples = memory.samples;
    // Check approach distance along the verified path as a bend just before
    // the line can put the entire incoming leg parallel to the crossing gate.
    const approach = samples.some((old) => {
      const margin = Math.max(3, old.accuracy + fix.accuracy);
      return gate - old.station > margin && length([old.p, fix.p]) > margin;
    });
    if (!approach || travel <= 0) break;
    const pre = [...samples]
      .reverse()
      .find((f) => f.t < fix.t && f.station < gate - EPS);
    if (!pre) break;
    // Retain the physical finish gate for fixes beyond a clamped endpoint.
    const side = signedGate(c, gate, fix.p);
    const back = signedGate(c, gate, pre.p);
    if (gate === c.target && side < -0.03) break;
    const fraction =
      Math.abs(station - gate) < EPS && Math.abs(side) < EPS
        ? 1
        : gate === c.target && back < 0 && side >= 0
          ? -back / (side - back)
          : Math.min(
              1,
              Math.max(0, (gate - pre.station) / (station - pre.station)),
            );
    const time = pre.t + fraction * (fix.t - pre.t);
    hits.push(
      checkpoint(c, s, gate, time, fraction > 0.0001 && fraction < 0.9999),
    );
    if (gate === c.target) break;
    gate = nextGate(c, gate);
  }
  const updated = hits.length ? { ...s, checks: [...s.checks, ...hits] } : s;
  if (confirmed(updated) === c.target)
    return result(
      "Target crossing confirmed",
      finishRun(updated, hits.at(-1)!.time, true),
    );
  if (station > nextGate(c, confirmed(updated)) + tolerance) {
    memory.samples = [];
    return result(hold, updated);
  }
  if (
    station >= confirmed(updated) &&
    station < nextGate(c, confirmed(updated))
  )
    memory.anchor = current;
  return result("Confirming checkpoints", updated);
}

// Draw only the portion used by this goal. Repeated full laps share one line.
export function coursePreview(route: Route, c: Course): Route {
  const segments: Route["segments"] = [];
  const append = (part: Section, limit: number) => {
    let line: Point[] = [];
    for (const e of part.edges) {
      if (e.start >= limit) break;
      const t = Math.min(1, (limit - e.start) / (e.end - e.start));
      const end: Point = [
        e.from[0] + t * (e.to[0] - e.from[0]),
        e.from[1] + t * (e.to[1] - e.from[1]),
      ];
      const prev = line.at(-1);
      if (!prev || prev[0] !== e.from[0] || prev[1] !== e.from[1]) {
        line = [e.from];
        segments.push({
          key: String(segments.length),
          mode: "manual",
          status: "ready",
          line,
        });
      }
      line.push(end);
    }
  };
  append(c.loop, c.loopEnd);
  const loopCount = segments.length;
  append(c.tail, c.target - c.loopEnd);
  return {
    ...route,
    closed: loopCount > 0,
    loopSize: loopCount,
    segments,
    points: [at(c, 0), at(c, c.target)],
    distance: c.target,
  };
}
