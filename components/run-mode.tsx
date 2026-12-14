"use client";
import { useRunVoice } from "./run-voice";
import ShareRun from "./share-run";
import PocketMode from "./pocket-mode";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Flag,
  Footprints,
  MapPin,
  Pause,
  Play,
  Route as RouteIcon,
  Timer,
  Share2,
} from "lucide-react";
import {
  display,
  distances,
  measure,
  trimLapOvershoot,
  uid,
  type Route,
} from "../lib/route";
import {
  at,
  confirmed,
  hasRecovery,
  courseFor,
  elapsed,
  finishRun,
  freshEvidence,
  gapMs,
  coursePreview,
  pauseRun,
  recentPace,
  resumeRun,
  startRun,
  trackFix,
  type Course,
  type Goal,
  type Session,
  type RunBook,
} from "../lib/run";
const RunMap = dynamic(() => import("./map"), { ssr: false });
type Props = {
  saved: Route[];
  selected: string;
  select: (id: string) => void;
  saveCopy: (route: Route) => void;
  draw: () => void;
  home: () => void;
  unit: "km" | "mi";
  book: RunBook;
  update: (change: (book: RunBook) => RunBook) => boolean;
  issue: string;
};
function clock(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000)),
    h = Math.floor(sec / 3600);
  return (
    (h ? h + ":" : "") +
    (h
      ? String(Math.floor(sec / 60) % 60).padStart(2, "0")
      : String(Math.floor(sec / 60))) +
    ":" +
    String(sec % 60).padStart(2, "0")
  );
}
function pace(msPerMeter: number | null, unit: Props["unit"]) {
  return msPerMeter && msPerMeter > 0
    ? clock(msPerMeter * (unit === "km" ? 1000 : 1609.344)) + " / " + unit
    : "—";
}
function markers(c: Course, progress?: number) {
  const directionAt = Math.min(
    c.target / 2,
    Math.max(3, Math.min(40, c.target / 7)),
  );
  const p = at(c, directionAt),
    q = at(c, Math.min(c.target, directionAt + 1));
  return {
    start: at(c, 0),
    finish: at(c, c.target),
    direction: p,
    angle:
      (Math.atan2(
        (q[1] - p[1]) * Math.cos((p[0] * Math.PI) / 180),
        q[0] - p[0],
      ) *
        180) /
      Math.PI,
    confirmed: progress === undefined ? undefined : at(c, progress),
  };
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="run-metric">
      <small>{label}</small>
      <b>{value}</b>
    </div>
  );
}
function Result({
  s,
  unit,
  back,
}: {
  s: Session;
  unit: Props["unit"];
  back: () => void;
}) {
  const [sharing, setSharing] = useState(false);
  const stats = useMemo(
    () => [
      {
        label: hasRecovery(s) ? "Est. distance" : "Distance",
        value: display(confirmed(s), unit) + " " + unit,
      },
      {
        label:
          s.state === "finished" && s.checks.at(-1)?.recovered
            ? "Est. time"
            : "Time",
        value: clock(s.banked),
      },
      { label: "Pace", value: pace(s.averagePace, unit) },
      ...(s.lapMeters
        ? [{ label: "Laps", value: String(s.lapSplits.length) }]
        : []),
    ],
    [s, unit],
  );
  const splits = useMemo(
    () =>
      (s.lapSplits.length ? s.lapSplits : s.kmSplits)
        .slice(-4)
        .map((split) => ({
          label: (s.lapSplits.length ? "Lap " : "Km ") + split.number,
          value: clock(split.duration),
        })),
    [s],
  );
  return (
    <section className="run-panel result">
      <div className="eyebrow">
        <Flag size={15} />
        RUN RESULT
      </div>
      <h1>{s.state === "finished" ? "Target reached" : "Run ended"}</h1>
      <h2>{s.route.name}</h2>
      <p>{new Date(s.started).toLocaleString()}</p>
      <div className="stat-grid">
        <Metric
          label={hasRecovery(s) ? "Estimated distance" : "Confirmed distance"}
          value={display(confirmed(s), unit) + " " + unit}
        />
        <Metric
          label={
            s.checks.at(-1)?.recovered && s.state === "finished"
              ? "Estimated finish time"
              : "Elapsed"
          }
          value={clock(s.banked)}
        />
        <Metric label="Average pace" value={pace(s.averagePace, unit)} />
        <Metric label="Full laps" value={String(s.lapSplits.length)} />
      </div>
      {hasRecovery(s) && (
        <p>
          GPS gap filled from your position on the route. Recovered crossings
          and their times are estimates.
        </p>
      )}
      <button className="save-btn" onClick={() => setSharing(true)}>
        <Share2 /> Share run
      </button>
      {sharing && (
        <ShareRun
          run={s}
          stats={stats}
          splits={splits}
          close={() => setSharing(false)}
        />
      )}
      {(["lapSplits", "kmSplits"] as const).map((key) => (
        <section key={key}>
          <h3>{key === "lapSplits" ? "Lap splits" : "Kilometre splits"}</h3>
          {s[key].length ? (
            <ol className="split-list">
              {s[key].map((split) => (
                <li key={split.number}>
                  <span>
                    {key === "lapSplits" ? "Lap" : "Kilometre"} {split.number}
                  </span>
                  <span>
                    {clock(split.duration)}
                    {split.estimated ? " · est." : ""}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p>No complete {key === "lapSplits" ? "lap" : "kilometre"}.</p>
          )}
        </section>
      ))}
      <p>
        Map-traced distances are estimates. Split times between GPS fixes are
        interpolated.
      </p>
      <button className="minor-action w-full" onClick={back}>
        Back to run setup
      </button>
    </section>
  );
}
function LapSettings({
  route,
  save,
}: {
  route: Route;
  save: (r: Route) => void;
}) {
  const trimmed = useMemo(() => trimLapOvershoot(route), [route]);
  const [trim, setTrim] = useState(!!trimmed);
  const [value, setValue] = useState(route.measuredLapMeters?.toString() ?? "");
  const selected = trim && trimmed ? trimmed : route;
  const estimate = distances({ ...selected, measuredLapMeters: undefined }).lap;
  const measured = value ? Number(value) : undefined;
  const changed = selected !== route || measured !== route.measuredLapMeters;
  return (
    <details className="lap-settings">
      <summary>
        {trimmed ? "Lap doubles back · Review lap" : "Adjust lap length"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed) return;
          const suffix = " · " + Math.round(measured ?? estimate) + " m";
          save(
            measure({
              ...selected,
              id: uid(),
              name: route.name.slice(0, 80 - suffix.length) + suffix,
              edited: new Date().toISOString(),
              measuredLapMeters: measured,
            }),
          );
        }}
      >
        {trimmed && (
          <label className="lap-trim">
            <input
              type="checkbox"
              checked={trim}
              onChange={(e) => setTrim(e.target.checked)}
            />
            Remove the extra{" "}
            {Math.round((route.distance - trimmed.distance) / route.laps)} m
            past the start and back each lap
          </label>
        )}
        <label className="run-label">
          Measured lap length (m)
          <input
            type="number"
            min="1"
            max="1000000"
            step="0.001"
            inputMode="decimal"
            placeholder={"Map estimate · " + Math.round(estimate) + " m"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <small>
          Leave blank to use the map estimate. The exit stays unchanged.
        </small>
        <button
          type="submit"
          className="minor-action w-full"
          disabled={!changed}
        >
          Save corrected copy
        </button>
      </form>
    </details>
  );
}
const setupKey = "stadion.run-setup.v1";
type Setup = {
  routeId: string;
  kind: Goal["kind"];
  amount: string;
  reverse: boolean;
  unit: Props["unit"];
};

// The workspace is loaded before RunMode mounts. Keep local route IDs and
// goals out of shared links, and let different tabs plan independently.
function readSetup(): Setup | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(setupKey) ?? "null");
    if (
      typeof value?.routeId === "string" &&
      ["planned", "laps", "distance"].includes(value.kind) &&
      typeof value.amount === "string" &&
      typeof value.reverse === "boolean"
    )
      return value;
  } catch {
    // Private browsing may block storage.
  }
  return null;
}

export default function RunMode({
  saved,
  selected,
  select,
  saveCopy,
  draw,
  home,
  unit,
  book,
  update,
  issue,
}: Props) {
  const { announce, stop, controls } = useRunVoice();
  const active = book.active,
    [resultId, setResultId] = useState(""),
    result = book.history.find((s) => s.id === resultId);
  const available = useMemo(
    () =>
      saved.filter(
        (r) =>
          r.segments.length > 0 &&
          r.segments.every((s) => s.status === "ready") &&
          courseFor(r, { kind: "planned", value: 0, reverse: false }).target >
            0,
      ),
    [saved],
  );
  const [initial] = useState(readSetup);
  const route =
    available.find((r) => r.id === (selected || initial?.routeId)) ??
    available[0];
  const restored =
    initial &&
    initial.routeId === route?.id &&
    (initial.kind !== "laps" || route.closed) &&
    (initial.kind !== "distance" || initial.unit === unit)
      ? initial
      : null;
  const [kind, setKind] = useState<Goal["kind"]>(restored?.kind ?? "planned"),
    [amount, setAmount] = useState(restored?.amount ?? ""),
    [reverse, setReverse] = useState(restored?.reverse ?? false);
  useEffect(() => {
    if (!route) return;
    try {
      const setup: Setup = { routeId: route.id, kind, amount, reverse, unit };
      sessionStorage.setItem(setupKey, JSON.stringify(setup));
    } catch {
      // Keep the form usable without persistence.
    }
  }, [route, kind, amount, reverse, unit]);
  const [now, setNow] = useState(Date.now),
    [message, setMessage] = useState(""),
    [retry, setRetry] = useState(0),
    [endConfirm, setEndConfirm] = useState(false);
  const [position, setPosition] = useState<GeolocationPosition | null>(null);
  const audio = useRef<AudioContext | null>(null),
    lastSignal = useRef(0),
    live = useRef(active);
  live.current = active;
  const scale = unit === "km" ? 1000 : 1609.344;
  const goal = useMemo(
    () => ({
      kind,
      value: kind === "distance" ? Number(amount) * scale : Number(amount),
      reverse,
    }),
    [amount, kind, reverse, scale],
  );
  const setupCourse = useMemo(
    () => (route ? courseFor(route, goal) : null),
    [route, goal],
  );
  // Identity is stable between checkpoints even when another tab reloads the book.
  const runCourse = useMemo(
    () => (active ? courseFor(active.route, active.goal) : null),
    [active?.id],
  );
  const course = active ? runCourse : setupCourse;
  const valid =
    !!route &&
    !!setupCourse &&
    Number.isFinite(setupCourse.target) &&
    setupCourse.target > 0 &&
    (kind === "planned" ||
      (kind === "laps"
        ? route.closed &&
          Number.isInteger(goal.value) &&
          goal.value >= 1 &&
          goal.value <= 9999
        : goal.value > 0 &&
          (route.closed || goal.value <= setupCourse.tail.distance + 0.00051)));
  const routeShown = active?.route ?? route,
    progress = active ? confirmed(active) : undefined,
    recovered = !!active && hasRecovery(active);
  const preview = useMemo(
    () =>
      course && routeShown && (active || valid)
        ? coursePreview(routeShown, course)
        : null,
    [course, routeShown?.id, valid],
  );
  const pins = useMemo(
    () => (course && (active || valid) ? markers(course, progress) : undefined),
    [course, !!active, valid, progress],
  );
  function prepareAudio() {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    } catch {}
  }
  function cue() {
    try {
      if (navigator.vibrate?.([180, 80, 240])) return;
      const ctx = audio.current;
      if (!ctx || ctx.state !== "running") return;
      const tone = ctx.createOscillator(),
        gain = ctx.createGain();
      tone.frequency.value = 740;
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      tone.connect(gain);
      gain.connect(ctx.destination);
      tone.start();
      tone.stop(ctx.currentTime + 0.4);
    } catch {}
  }
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => {});
    },
    [],
  );
  useEffect(() => {
    if (!active) return;
    prepareAudio();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active?.id]);
  useEffect(() => {
    if (active?.state !== "running" || !runCourse) {
      setPosition(null);
      return;
    }
    const id = active.id;
    const evidence = freshEvidence();
    lastSignal.current = Date.now();
    setMessage("Waiting for GPS and forward movement");
    if (!navigator.geolocation) {
      setMessage("Location unavailable. Elapsed time continues.");
      return;
    }
    function reset() {
      evidence.samples = [];
      evidence.reconnect = undefined;
      evidence.interrupted = true;
      setMessage("Waiting for GPS. Keep moving forward on the route.");
    }
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        const s = live.current;
        if (!s || s.id !== id || s.state !== "running" || document.hidden)
          return;
        if (
          Date.now() - pos.timestamp > gapMs ||
          pos.timestamp > Date.now() + 1000
        )
          return;
        if (pos.timestamp <= evidence.lastTime) return;
        setPosition(pos);
        const res = trackFix(s, runCourse!, evidence, {
          p: [pos.coords.latitude, pos.coords.longitude],
          accuracy: pos.coords.accuracy,
          t: pos.timestamp,
        });
        if (res.message) {
          lastSignal.current = Date.now();
          setMessage(res.message);
        }
        if (res.session === s) return;
        const next = res.session;
        const stored = update((b) => {
          if (
            b.active?.id !== id ||
            b.active.state !== "running" ||
            b.active.since !== s.since ||
            confirmed(b.active) !== confirmed(s)
          )
            return b;
          return next.state === "finished"
            ? { active: null, history: [next, ...b.history] }
            : { ...b, active: next };
        });
        if (stored) {
          live.current = next;
          announce(s, next);
          if (next.state === "finished") {
            setResultId(id);
            cue();
          }
        }
      },
      (err) => {
        reset();
        if (err.code === 1) setPosition(null);
        setMessage(
          err.code === 1
            ? "Location permission denied. Enable location and retry."
            : "GPS unavailable. Elapsed time continues.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: gapMs },
    );
    document.addEventListener("visibilitychange", reset);
    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener("visibilitychange", reset);
      evidence.samples = [];
    };
  }, [
    active?.id,
    active?.state,
    active?.since,
    runCourse,
    retry,
    update,
    announce,
  ]);
  function changeKind(k: Goal["kind"]) {
    setKind(k);
    setAmount(
      k === "laps"
        ? String(route?.laps || 1)
        : route
          ? String(
              Math.floor(
                (courseFor(route, { kind: "planned", value: 0, reverse })
                  .target /
                  scale) *
                  1000,
              ) / 1000,
            )
          : "",
    );
  }
  function start() {
    if (!route || !valid) return;
    stop();
    prepareAudio();
    const s = startRun(route, goal, Date.now());
    setEndConfirm(false);
    setResultId("");
    update((b) => (b.active ? b : { ...b, active: s }));
  }
  function toggle() {
    if (!active) return;
    stop();
    prepareAudio();
    const t = Date.now();
    update((b) =>
      b.active?.id === active.id
        ? {
            ...b,
            active:
              b.active.state === "paused"
                ? resumeRun(b.active, t)
                : pauseRun(b.active, t),
          }
        : b,
    );
    setNow(t);
  }
  function end() {
    if (!active) return;
    stop();
    const id = active.id;
    update((b) =>
      b.active?.id === id
        ? {
            active: null,
            history: [finishRun(b.active, Date.now(), false), ...b.history],
          }
        : b,
    );
    setResultId(id);
    setEndConfirm(false);
  }
  const lap = course?.loop.distance ?? 0;
  const fullLaps =
    course && lap ? Math.floor((course.loopEnd + 0.0005) / lap) : 0;
  const remainder = course
    ? Math.max(0, Math.round(course.loopEnd - fullLaps * lap))
    : 0;
  const coveredLoop = active ? Math.min(progress ?? 0, course!.loopEnd) : 0,
    laps = lap ? Math.floor((coveredLoop + 0.0005) / lap) : 0;
  const stale = now - lastSignal.current > gapMs,
    duration = active ? elapsed(active, now) : 0;
  const gpsStatus =
    active?.state === "paused"
      ? "Manually paused"
      : message.includes("denied")
        ? message
        : stale
          ? "Progress unconfirmed · waiting for fresh GPS. Elapsed time continues."
          : message;
  return (
    <div className="run-shell">
      <header className="header">
        <span className="brand">Stadion</span>
        <span className="run-nav">
          <Footprints size={18} /> Run Mode
        </span>
        {!active && (
          <button className="new-btn" onClick={home}>
            <ArrowLeft /> Modes
          </button>
        )}
      </header>
      {issue && (
        <p role="alert" className="run-warning">
          {issue}
        </p>
      )}
      {result && !active ? (
        <Result s={result} unit={unit} back={() => setResultId("")} />
      ) : (
        <div className="run-layout">
          <section className="run-panel">
            {active ? (
              <>
                <div className="eyebrow">
                  <Timer size={14} />
                  {active.state === "paused" ? "PAUSED" : "ACTIVE RUN"}
                </div>
                <h1>{active.route.name}</h1>
                <div className="run-hero">
                  <small>
                    {recovered
                      ? "Estimated distance · GPS gap"
                      : "Confirmed distance"}
                  </small>
                  <strong>
                    {display(progress!, unit)} <em>{unit}</em>
                  </strong>
                </div>
                <div className="stat-grid">
                  <Metric label="Elapsed time" value={clock(duration)} />
                  <Metric
                    label="Remaining"
                    value={
                      display(Math.max(0, active.target - progress!), unit) +
                      " " +
                      unit
                    }
                  />
                  <Metric
                    label="Recent pace"
                    value={pace(
                      active.state === "running" &&
                        !stale &&
                        message === "Confirming checkpoints"
                        ? recentPace(active.checks)
                        : null,
                      unit,
                    )}
                  />
                  <Metric
                    label="Average pace"
                    value={pace(progress ? duration / progress : null, unit)}
                  />
                </div>
                {lap > 0 && (
                  <div className="lap-detail">
                    <b>
                      {laps} completed {laps === 1 ? "lap" : "laps"}
                    </b>
                    <span>
                      {Math.round(Math.max(0, coveredLoop - laps * lap))} /{" "}
                      {Math.round(lap)} m this lap
                    </span>
                    <progress
                      value={Math.max(0, coveredLoop - laps * lap)}
                      max={lap}
                    />
                  </div>
                )}
                <p role="status">{gpsStatus}</p>
                {active.state === "running" && !endConfirm && (
                  <PocketMode
                    recovered={recovered}
                    distance={display(progress!, unit) + " " + unit}
                    time={clock(duration)}
                    gps={gpsStatus}
                    issue={issue}
                  />
                )}
                {active.state === "running" &&
                  (stale || /unavailable|denied/.test(message)) && (
                    <button
                      className="minor-action"
                      onClick={() => setRetry((x) => x + 1)}
                    >
                      Retry location
                    </button>
                  )}
                <div className="run-buttons">
                  <button className="save-btn" onClick={toggle}>
                    {active.state === "paused" ? <Play /> : <Pause />}
                    {active.state === "paused" ? "Resume" : "Pause"}
                  </button>
                  <button
                    className="minor-action"
                    onClick={() => setEndConfirm(true)}
                  >
                    End run
                  </button>
                </div>
                {controls}
                {endConfirm && (
                  <div className="end-confirm">
                    <p>End this run and save progress?</p>
                    <button onClick={() => setEndConfirm(false)}>
                      Keep running
                    </button>
                    <button onClick={end}>End and save</button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="eyebrow">
                  <Flag size={14} /> RUN SETUP
                </div>
                <h1>Choose your route</h1>
                {available.length > 0 ? (
                  <>
                    <label className="run-label">
                      Saved route
                      <select
                        aria-label="Saved route"
                        value={route.id}
                        onChange={(e) => {
                          select(e.target.value);
                          setKind("planned");
                          setAmount("");
                          setReverse(false);
                        }}
                      >
                        {available.map((r) => (
                          <option value={r.id} key={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button className="minor-action" onClick={draw}>
                      <RouteIcon />
                      Draw a route
                    </button>
                  </>
                ) : (
                  <>
                    <p>Draw your first route to set a running goal.</p>
                    <button className="save-btn" onClick={draw}>
                      <RouteIcon />
                      Draw a route
                    </button>
                  </>
                )}
                {route && (
                  <>
                    <label className="run-label">
                      Goal
                      <select
                        aria-label="Goal"
                        value={kind}
                        onChange={(e) =>
                          changeKind(e.target.value as Goal["kind"])
                        }
                      >
                        <option value="planned">Full planned route</option>
                        <option value="distance">
                          Target distance{route.closed ? " on circuit" : ""}
                        </option>
                        {route.closed && (
                          <option value="laps">Number of laps</option>
                        )}
                      </select>
                    </label>
                    {kind !== "planned" && (
                      <label className="run-label">
                        {kind === "laps"
                          ? "Whole laps"
                          : "Target distance (" + unit + ")"}
                        <input
                          type="number"
                          step={kind === "laps" ? "1" : "any"}
                          min={kind === "laps" ? 1 : 0.001}
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                        />
                      </label>
                    )}
                    <label className="run-label">
                      Direction
                      <select
                        aria-label="Direction"
                        value={reverse ? "reverse" : "forward"}
                        onChange={(e) =>
                          setReverse(e.target.value === "reverse")
                        }
                      >
                        <option value="forward">As drawn</option>
                        <option value="reverse">
                          {route.closed ? "Reverse circuit" : "Reverse route"}
                        </option>
                      </select>
                    </label>
                    {valid && course ? (
                      <div className="run-hero">
                        <small>Target distance</small>
                        <strong>
                          {display(course.target, unit)} <em>{unit}</em>
                        </strong>
                        {lap > 0 && (
                          <span>
                            {fullLaps} full {fullLaps === 1 ? "lap" : "laps"}
                            {remainder > 0 ? " + " + remainder + " m" : ""}
                            {course.tail.distance > 0
                              ? " + " +
                                Math.round(course.tail.distance) +
                                " m exit"
                              : ""}{" "}
                            · {Math.round(lap)} m per lap (
                            {route.measuredLapMeters
                              ? "measured"
                              : "map estimate"}
                            )
                          </span>
                        )}
                      </div>
                    ) : (
                      <p role="alert">
                        Enter{" "}
                        {kind === "laps"
                          ? "a whole lap count from 1 to 9,999"
                          : "a positive distance within the route goal"}
                        .
                      </p>
                    )}
                    {route.closed && (
                      <LapSettings
                        key={route.id}
                        route={route}
                        save={(copy) => {
                          saveCopy(copy);
                          setKind("planned");
                          setAmount("");
                        }}
                      />
                    )}
                    {controls}
                    <button
                      className="save-btn"
                      disabled={!valid}
                      onClick={start}
                    >
                      <Play />
                      Start run
                    </button>
                  </>
                )}
              </>
            )}
            {(route || active) && (
              <p className="run-note">
                <MapPin size={14} /> Map-traced distances are estimates. A
                finish alert depends on GPS and may arrive late after a gap.
              </p>
            )}
            {!active && book.history.length > 0 && (
              <section className="run-history">
                <h2>Run history</h2>
                {book.history.map((s) => (
                  <button key={s.id} onClick={() => setResultId(s.id)}>
                    <span>
                      <b>{s.route.name}</b>
                      <small>
                        {new Date(s.started).toLocaleString()} ·{" "}
                        {display(confirmed(s), unit)} {unit} · {clock(s.banked)}
                      </small>
                    </span>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </section>
            )}
          </section>
          {preview && pins && (
            <RunMap
              key={active?.id ?? preview.id}
              route={preview}
              preview
              unit={unit}
              fit={1}
              runPins={pins}
              runLocation={
                active?.state === "paused"
                  ? undefined
                  : {
                      setup: !active,
                      position,
                      retry: () => setRetry((x) => x + 1),
                    }
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
