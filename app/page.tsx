"use client";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  Route as RouteIcon,
  LibraryBig,
  Plus,
  Footprints,
  Waypoints,
  Undo2,
  Trash2,
  Repeat2,
  Bookmark,
  Share2,
  HardDrive,
  Pencil,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ArrowUpRight,
  Maximize,
  X,
  Copy,
  Minus,
  GitCommitHorizontal,
  FolderOpen,
  LoaderCircle,
} from "lucide-react";
import type { Route, Point, Mode } from "../lib/route";
import {
  empty,
  uid,
  display,
  reshape,
  endpoints,
  exitToFinish,
  distances,
  loopSize,
  unrepeat,
  measure,
  makeSegment,
} from "../lib/route";
import RunMode from "../components/run-mode";
import { useRunBook } from "../lib/run-store";
import { ShareDialog } from "../components/share-dialog";
import { createShortLink, readShare } from "../lib/share";
const MapView = dynamic(() => import("../components/map"), {
  ssr: false,
  loading: () => <div className="map-wrap loading">Loading map…</div>,
});
const storageKey = "strideplot.workspace.v1";
type Modal = {
  type: "save" | "rename" | "delete" | "discard" | "clear" | "receive";
  route?: Route;
  action?: () => void;
};
function RouteThumb({ r }: { r: Route }) {
  const geometry = r.segments.flatMap((s) => s.line);
  const stride = Math.max(1, Math.ceil(geometry.length / 256));
  const pts = geometry.filter(
    (_, index) => index % stride === 0 || index === geometry.length - 1,
  );
  const xs = pts.map(
      (p) => p[1] * Math.cos(((pts[0]?.[0] || 0) * Math.PI) / 180),
    ),
    ys = pts.map((p) => -p[0]);
  const left = Math.min(...xs),
    top = Math.min(...ys),
    w = Math.max(...xs) - left,
    h = Math.max(...ys) - top,
    scale = 28 / Math.max(w, h, 0.00001);
  return (
    <svg className="route-thumb" viewBox="0 0 48 44" aria-hidden="true">
      <path d="m0 12 48 9M0 24l48 9M8 0 0 44M25 0 13 44M46 0 32 44" />
      <polyline
        points={pts
          .map((_, i) =>
            [
              (xs[i] - left) * scale + 24 - (w * scale) / 2,
              (ys[i] - top) * scale + 22 - (h * scale) / 2,
            ].join(","),
          )
          .join(" ")}
      />
    </svg>
  );
}
function Contours() {
  return (
    <svg
      className="contours"
      viewBox="0 0 190 160"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {Array.from({ length: 19 }, (_, i) => {
        const points = Array.from({ length: 121 }, (_, j) => {
          const angle = (j * Math.PI) / 60,
            radius =
              (9 + i * 5.7) *
              (1 +
                0.13 * Math.sin(angle * 3 + 0.7) +
                0.085 * Math.cos(angle * 5 - 0.5));
          return [
            153 + Math.cos(angle) * radius,
            90 + Math.sin(angle) * radius * 1.27,
          ].join(",");
        }).join(" ");
        return <polygon key={i} points={points} />;
      })}
    </svg>
  );
}
// Keep the workspace mounted across mode changes so draft edits and undo survive.
function navigate(path: string) {
  if (location.pathname !== path) window.history.pushState(null, "", path);
}

export default function Page() {
  const [r, setRoute] = useState<Route | null>(null),
    [saved, setSaved] = useState<Route[]>([]),
    [dirty, setDirty] = useState(false),
    [unit, setUnit] = useState<"km" | "mi">("km"),
    [history, setHistory] = useState<Route[]>([]),
    [fit, setFit] = useState(0),
    [expanded, setExpanded] = useState(false),
    [modal, setModal] = useState<Modal | null>(null),
    [sharing, setSharing] = useState<{
      route: Route;
      link: Promise<string>;
    } | null>(null),
    [name, setName] = useState(""),
    [toast, setToast] = useState(""),
    [persistError, setPersistError] = useState(false);
  const pathname = usePathname();
  const library = pathname.endsWith("/saved");
  const screen =
    pathname === "/"
      ? "launch"
      : pathname === "/run"
        ? "run"
        : pathname.startsWith("/run/draw")
          ? "draw"
          : "plan";
  function setLibrary(show: boolean) {
    if (show !== library) {
      const base = screen === "draw" ? "/run/draw" : "/plan";
      navigate(show ? base + "/saved" : base);
    }
  }
  const [runRoute, setRunRoute] = useState("");
  const { book, update, issue } = useRunBook();
  const dialog = useRef<HTMLDialogElement>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    latest = useRef(r);
  latest.current = r;
  function share(route: Route) {
    // Initiate the upload only in the user's click handler, never on a render.
    const link = createShortLink(route);
    // The dialog might close before it mounts or before the request completes.
    void link.catch(() => {});
    setSharing({ route, link });
  }
  function notice(s: string) {
    clearTimeout(timer.current);
    setToast(s);
    timer.current = setTimeout(() => setToast(""), 6500);
  }
  useEffect(() => {
    try {
      const data = localStorage.getItem(storageKey);
      if (data) {
        const d = JSON.parse(data);
        if (
          !Array.isArray(d.draft?.points) ||
          !Array.isArray(d.saved) ||
          !Array.isArray(d.draft.segments)
        )
          throw Error();
        setRoute(d.draft);
        setSaved(d.saved);
        setDirty(!!d.dirty);
        setUnit(d.unit === "mi" ? "mi" : "km");
        return;
      }
    } catch {
      notice("Stored workspace could not be loaded.");
    }
    setRoute(empty());
  }, []);
  useEffect(() => {
    if (!r) return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ draft: r, saved, dirty, unit }),
      );
      setPersistError(false);
    } catch {
      setPersistError(true);
    }
  }, [r, saved, dirty, unit]);
  useEffect(() => {
    if (modal && !dialog.current?.open) dialog.current?.showModal();
    if (!modal && dialog.current?.open) dialog.current.close();
  }, [modal]);
  useEffect(() => {
    let generation = 0;
    async function receive() {
      const version = ++generation;
      const short = location.hash.startsWith("#r=");
      if (!short && !location.hash.startsWith("#route=")) return;
      if (short) notice("Loading shared route…");
      try {
        const route = await readShare(location.hash);
        if (version === generation) {
          if (short) setToast("");
          window.history.replaceState(null, "", "/plan" + location.hash);
          setSharing(null);
          setModal({ type: "receive", route });
        }
      } catch (error) {
        if (version === generation)
          notice(
            short && error instanceof Error
              ? error.message
              : "This shared route could not be opened. Check that the whole link was copied.",
          );
      }
    }
    receive();
    window.addEventListener("hashchange", receive);
    return () => {
      generation++;
      window.removeEventListener("hashchange", receive);
    };
  }, []);
  function dismiss() {
    if (modal?.type === "receive")
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search,
      );
    setModal(null);
  }
  const pending = r?.segments.find((s) => s.status === "pending")?.key;
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    const current = latest.current!;
    const index = current.segments.findIndex((s) => s.key === pending);
    const [from, to] = endpoints(current, index);
    const a = current.points[from],
      b = current.points[to];
    (async () => {
      try {
        const res = await fetch(
          "/api/route-path?" +
            new URLSearchParams({ a: a.join(","), b: b.join(",") }),
          { signal: controller.signal },
        );
        if (!res.ok) throw Error();
        const { line } = await res.json();
        setRoute(
          (old) =>
            old &&
            measure({
              ...old,
              segments: old.segments.map((s) =>
                s.key === pending ? { ...s, status: "ready", line } : s,
              ),
            }),
        );
      } catch {
        if (!controller.signal.aborted)
          setRoute(
            (old) =>
              old &&
              measure({
                ...old,
                segments: old.segments.map((s) =>
                  s.key === pending ? { ...s, status: "failed" } : s,
                ),
              }),
          );
      }
    })();
    return () => controller.abort();
  }, [pending]);
  function edit(next: Route) {
    if (!r) return;
    setHistory((h) => [...h.slice(-39), r]);
    setDirty(true);
    if (
      r.measuredLapMeters &&
      (loopSize(r) !== loopSize(next) ||
        r.segments
          .slice(0, loopSize(r))
          .some((segment, i) => segment !== next.segments[i]))
    ) {
      next = { ...next, measuredLapMeters: undefined };
      notice("Loop changed. Using the map estimate for lap length.");
    }
    setRoute(measure(next));
  }
  function ask(m: Modal) {
    setName(m.route?.name ?? r?.name ?? "");
    setModal(m);
  }
  function guarded(action: () => void) {
    if (dirty) ask({ type: "discard", action });
    else action();
  }
  function open(route: Route) {
    setRoute(route);
    setHistory([]);
    setDirty(false);
    setLibrary(false);
    setExpanded(false);
    setFit((f) => f + 1);
  }
  function fresh() {
    guarded(() => open(empty()));
  }
  function reopen(route: Route) {
    guarded(() => open(route));
  }
  function add(p: Point) {
    if (!r) return;
    const end =
      r.closed && loopSize(r) === r.points.length
        ? r.points[0]
        : r.points.at(-1);
    if (end && end[0] === p[0] && end[1] === p[1]) {
      notice("Your route already ends here. Choose the next waypoint.");
      return;
    }
    edit(reshape(r, [...r.points, [...p]]));
  }
  function move(i: number, p: Point) {
    if (!r) return;
    const points = r.points.map((old, j) => (j === i ? p : old));
    const segments = r.segments.map((s, j) => {
      const [a, b] = endpoints(r, j);
      return a === i || b === i ? makeSegment(points[a], points[b], s.mode) : s;
    });
    edit({ ...r, points, segments });
  }
  function undo() {
    if (!history.length) return;
    setRoute(history[history.length - 1]);
    setHistory(history.slice(0, -1));
    setDirty(true);
  }
  function save() {
    if (r && r.points.length >= 2) ask({ type: "save", route: r });
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!modal || !r) return;
    if (modal.type === "receive" && modal.route) {
      open(modal.route);
      setDirty(true);
      dismiss();
      notice("Shared route opened. Save it to keep a copy.");
      return;
    }
    if (modal.type === "save" || modal.type === "rename") {
      if (!name.trim()) return;
      const target = modal.route ?? r,
        next = {
          ...target,
          name: name.trim(),
          edited: new Date().toISOString(),
        };
      if (modal.type === "save") {
        setSaved((s) => [next, ...s.filter((v) => v.id !== next.id)]);
        setRoute(next);
        setDirty(false);
        if (screen === "draw") {
          setRunRoute(next.id);
          navigate("/run");
        } else notice("Route saved on this device.");
      } else if (modal.route) {
        setSaved((s) => s.map((v) => (v.id === next.id ? next : v)));
        if (next.id === r.id) setRoute({ ...r, name: next.name });
      } else edit({ ...r, name: next.name });
    } else if (modal.type === "delete") {
      setSaved((s) => s.filter((v) => v.id !== modal.route?.id));
      if (r.id === modal.route?.id) {
        setRoute({ ...r, id: uid() });
        setDirty(true);
      }
      notice("Saved route deleted.");
    } else if (modal.type === "clear") {
      edit({ ...empty(), id: r.id, name: r.name, mode: r.mode });
      notice("Route cleared. Undo to restore it.");
    } else modal.action?.();
    setModal(null);
  }
  const menu = (route: Route) => (
    <div className="library-actions">
      <button
        title="Share route"
        aria-label={"Share " + route.name}
        onClick={() => share(route)}
      >
        <Share2 />
      </button>
      <button
        title="Rename route"
        aria-label={"Rename " + route.name}
        onClick={() => ask({ type: "rename", route })}
      >
        <Pencil />
      </button>
      <button
        title="Duplicate route"
        aria-label={"Duplicate " + route.name}
        onClick={() => {
          setSaved((s) => [
            {
              ...route,
              id: uid(),
              name: route.name + " copy",
              edited: new Date().toISOString(),
            },
            ...s,
          ]);
          notice("Route duplicated.");
        }}
      >
        <Copy />
      </button>
      <button
        title="Delete route"
        aria-label={"Delete " + route.name}
        onClick={() => ask({ type: "delete", route })}
      >
        <Trash2 />
      </button>
    </div>
  );
  const failed = r?.segments.filter((s) => s.status === "failed") ?? [];
  const onward = !!r && r.closed && loopSize(r) < r.points.length;
  const breakdown = r && r.closed ? distances(r) : null;
  const canSave = !!r && r.points.length >= 2 && !pending && !failed.length;
  return (
    <main className="flex min-h-dvh flex-col">
      {screen === "launch" ? (
        <section className="mode-launch">
          <div className="launch-content">
            <div className="launch-brand">
              <svg viewBox="0 0 44 33" aria-hidden="true">
                <path d="M1 26 16 3h7L8 26zm13 4L29 7h7L21 30zm13 0 11-17h6L33 30z" />
              </svg>
              <h1>Stadion</h1>
            </div>
            <p>Know how far before you start.</p>
            <div className="launch-options">
              <button onClick={() => navigate("/plan")}>
                <RouteIcon />
                <strong>Plan Mode</strong>
                <span>Draw and save a route.</span>
                <ChevronRight />
              </button>
              <button onClick={() => navigate("/run")}>
                <Footprints />
                <strong>Run Mode</strong>
                <span>
                  {book.active
                    ? "Resume run"
                    : "Choose a route and start a run."}
                </span>
                <ChevronRight />
              </button>
            </div>
          </div>
        </section>
      ) : screen === "run" && !r ? (
        <p role="status">Loading run…</p>
      ) : screen === "run" ? (
        <RunMode
          saved={saved}
          selected={runRoute}
          select={setRunRoute}
          saveCopy={(copy) => {
            setSaved((routes) => [copy, ...routes]);
            setRunRoute(copy.id);
            notice("Corrected copy saved and selected.");
          }}
          draw={() =>
            guarded(() => {
              open(empty());
              navigate("/run/draw");
            })
          }
          home={() => navigate("/")}
          unit={unit}
          book={book}
          update={update}
          issue={issue}
        />
      ) : (
        <>
          <header className="header">
            <a
              className="brand"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
              aria-label="Stadion mode selection"
            >
              <svg viewBox="0 0 44 33" aria-hidden="true">
                <path d="M1 26 16 3h7L8 26zm13 4L29 7h7L21 30zm13 0 11-17h6L33 30z" />
              </svg>
              <span className="brand-copy">
                Stadion
                <em>Know how far before you start.</em>
              </span>
            </a>
            <nav>
              <button
                className={!library ? "active" : ""}
                onClick={() => setLibrary(false)}
              >
                <RouteIcon />
                Planner
              </button>
              <button
                className={library ? "active" : ""}
                onClick={() => setLibrary(true)}
              >
                <LibraryBig />
                Saved routes
              </button>
            </nav>
            <button
              className="mode-back"
              onClick={() => navigate(screen === "draw" ? "/run" : "/")}
            >
              {screen === "draw" ? "Run setup" : "Modes"}
            </button>
            <button className="new-btn" onClick={fresh}>
              <Plus />
              New route
            </button>
          </header>
          {r && (
            <div
              className={
                "workspace " +
                (expanded ? "expanded " : "") +
                (library ? "in-library" : "")
              }
            >
              <aside className="sidebar">
                <button
                  className="sheet-grip"
                  aria-label={
                    expanded ? "Collapse controls" : "Expand controls"
                  }
                  onClick={() => setExpanded(!expanded)}
                >
                  <i />
                </button>
                <div className="side-inner">
                  <div className="route-head">
                    <div className="eyebrow">
                      <span className="live-dot" />
                      CURRENT ROUTE
                      <button
                        className="share-current"
                        aria-label="Share current route"
                        disabled={!canSave}
                        onClick={() => share(r)}
                      >
                        <Share2 />
                        Share
                      </button>
                    </div>
                    <div className="route-name">
                      <h1>{r.name}</h1>
                      <button
                        className="bare"
                        aria-label="Rename current route"
                        onClick={() => ask({ type: "rename" })}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className="mobile-expand"
                        onClick={() => setExpanded(!expanded)}
                        aria-label="Toggle route controls"
                      >
                        {expanded ? <ChevronDown /> : <ChevronUp />}
                      </button>
                    </div>
                  </div>
                  <div className="distance-card">
                    <Contours />
                    <div className="metric-head">
                      <span className="eyebrow">ESTIMATED DISTANCE</span>
                      <div className="unit-toggle">
                        {(["km", "mi"] as const).map((u) => (
                          <button
                            key={u}
                            aria-pressed={unit === u}
                            className={unit === u ? "chosen" : ""}
                            onClick={() => setUnit(u)}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="distance">
                      <strong>{display(r.distance, unit)}</strong>
                      <span>{unit}</span>
                    </div>
                    <div className="metrics-meta">
                      <span>
                        <Waypoints />
                        {r.points.length} waypoints
                      </span>
                      <i />
                      <span>
                        <RouteIcon />
                        {onward
                          ? "Loop + onward"
                          : r.closed
                            ? "Closed loop"
                            : "Open route"}
                      </span>
                    </div>
                  </div>
                  <div className="mobile-actions">
                    <button onClick={() => setExpanded(!expanded)}>
                      <Waypoints />
                      {failed.length
                        ? "Review segment"
                        : pending
                          ? "Finding path…"
                          : "Controls"}
                    </button>
                    <button disabled={!canSave} onClick={save}>
                      <Bookmark />
                      {screen === "draw" ? "Save for run" : "Save route"}
                    </button>
                  </div>
                  <div className="details">
                    <section className="mode-section">
                      <h2>Drawing mode</h2>
                      <div className="mode-switch">
                        {(["paths", "manual"] as Mode[]).map((mode) => (
                          <button
                            aria-pressed={r.mode === mode}
                            className={r.mode === mode ? "selected" : ""}
                            key={mode}
                            onClick={() => {
                              if (r.mode !== mode) edit({ ...r, mode });
                            }}
                          >
                            {mode === "paths" ? (
                              <Footprints />
                            ) : (
                              <GitCommitHorizontal />
                            )}
                            {mode === "paths" ? "Follow paths" : "Manual"}
                          </button>
                        ))}
                      </div>
                      <p>
                        {r.mode === "paths"
                          ? "Snap waypoints to walkable paths."
                          : "Connect waypoints with straight lines."}
                      </p>
                    </section>
                    <section className="tools-section">
                      <h2>Route tools</h2>
                      <div className="tools-row">
                        <button onClick={undo} disabled={!history.length}>
                          <Undo2 />
                          Undo
                        </button>
                        <button
                          onClick={() => setFit((f) => f + 1)}
                          disabled={!r.points.length}
                        >
                          <Maximize />
                          Fit route
                        </button>
                        <button
                          disabled={!r.points.length}
                          onClick={() => ask({ type: "clear" })}
                        >
                          <Trash2 />
                          Clear
                        </button>
                      </div>
                      <button
                        className="loop-btn"
                        disabled={r.points.length < 3}
                        onClick={() =>
                          edit(
                            r.closed ? unrepeat(r) : reshape(r, r.points, true),
                          )
                        }
                      >
                        <Repeat2 />
                        {onward
                          ? "Remove lap repeat"
                          : r.closed
                            ? "Open loop"
                            : "Close loop"}
                        <ChevronRight className="end-icon" />
                      </button>
                      {r.closed && (
                        <div className="laps">
                          <div>
                            <b>Laps</b>
                            <small>
                              {display(breakdown!.lap, unit)} {unit} per lap
                              {onward && (
                                <>
                                  <br />+ {display(breakdown!.onward, unit)}{" "}
                                  {unit} after laps
                                </>
                              )}
                            </small>
                          </div>
                          <button
                            aria-label="Fewer laps"
                            disabled={r.laps <= 1}
                            onClick={() => edit({ ...r, laps: r.laps - 1 })}
                          >
                            <Minus />
                          </button>
                          <input
                            aria-label="Lap count"
                            type="number"
                            min="1"
                            max="9999"
                            value={r.laps}
                            onChange={(e) => {
                              const n = Number(e.target.value);
                              if (Number.isInteger(n) && n >= 1 && n <= 9999)
                                edit({ ...r, laps: n });
                            }}
                          />
                          <button
                            aria-label="More laps"
                            disabled={r.laps >= 9999}
                            onClick={() => edit({ ...r, laps: r.laps + 1 })}
                          >
                            <Plus />
                          </button>
                        </div>
                      )}
                    </section>
                    {pending && (
                      <div className="routing-state">
                        <LoaderCircle className="spin" />
                        Finding walking path…
                      </div>
                    )}
                    {failed.map((s) => {
                      const i = r.segments.indexOf(s);
                      return (
                        <div key={s.key} className="routing-state error">
                          <span>
                            Segment {i + 1} unavailable · excluded from distance
                          </span>
                          <button
                            onClick={() =>
                              edit({
                                ...r,
                                segments: r.segments.map((t) =>
                                  t === s
                                    ? { ...s, key: uid(), status: "pending" }
                                    : t,
                                ),
                              })
                            }
                          >
                            Retry
                          </button>
                          <button
                            onClick={() =>
                              edit({
                                ...r,
                                segments: r.segments.map((t) =>
                                  t === s
                                    ? makeSegment(
                                        r.points[endpoints(r, i)[0]],
                                        r.points[endpoints(r, i)[1]],
                                        "manual",
                                      )
                                    : t,
                                ),
                              })
                            }
                          >
                            Use manual
                          </button>
                        </div>
                      );
                    })}
                    <button
                      className="save-btn"
                      disabled={!canSave}
                      onClick={save}
                    >
                      <Bookmark />
                      {screen === "draw" ? "Save for run" : "Save route"}
                    </button>
                    <section className="saved-section">
                      <div className="saved-heading">
                        <h2>Saved routes</h2>
                        <button
                          aria-label="Open saved routes"
                          className="bare"
                          onClick={() => setLibrary(true)}
                        >
                          <ArrowUpRight size={17} />
                        </button>
                      </div>
                      {saved.length ? (
                        saved.slice(0, 3).map((v) => (
                          <button
                            className="saved-row"
                            key={v.id}
                            onClick={() => reopen(v)}
                          >
                            <RouteThumb r={v} />
                            <span>
                              <b>{v.name}</b>
                              <small>
                                {display(v.distance, unit)} {unit}
                                {v.closed
                                  ? " · " +
                                    v.laps +
                                    " lap" +
                                    (v.laps === 1 ? "" : "s")
                                  : ""}{" "}
                                ·{" "}
                                {new Date(v.edited).toLocaleDateString(
                                  undefined,
                                  {
                                    month: "short",
                                    day: "numeric",
                                  },
                                )}
                              </small>
                            </span>
                            <ChevronRight />
                          </button>
                        ))
                      ) : (
                        <p>Your saved routes will appear here.</p>
                      )}
                    </section>
                  </div>
                </div>
                <div className="device">
                  <HardDrive />
                  Saved on this device
                </div>
              </aside>
              <MapView
                unit={unit}
                route={r}
                fit={fit}
                onAdd={add}
                canUndo={history.length > 0}
                onUndo={undo}
                onMove={move}
                onExit={(i) => {
                  edit(exitToFinish(r, i));
                  notice("Finish leg updated through the selected exit.");
                }}
                onRemove={(i) =>
                  edit(
                    reshape(
                      r,
                      r.points.filter((_, j) => j !== i),
                    ),
                  )
                }
                notice={notice}
              />
              {library && (
                <section className="library">
                  <div className="library-head">
                    <div>
                      <div className="eyebrow">
                        <HardDrive size={14} /> ON THIS DEVICE
                      </div>
                      <h1>Saved routes</h1>
                    </div>
                    <button
                      className="icon-btn"
                      onClick={() => setLibrary(false)}
                      aria-label="Close saved routes"
                    >
                      <X />
                    </button>
                  </div>
                  {saved.length ? (
                    saved.map((v) => (
                      <div className="library-row" key={v.id}>
                        <button className="saved-row" onClick={() => reopen(v)}>
                          <RouteThumb r={v} />
                          <span>
                            <b>{v.name}</b>
                            <small>
                              {display(v.distance, unit)} {unit}
                              {v.closed ? " · " + v.laps + " laps" : ""} ·{" "}
                              {new Date(v.edited).toLocaleDateString()}
                            </small>
                          </span>
                        </button>
                        {menu(v)}
                      </div>
                    ))
                  ) : (
                    <div className="lib-empty">
                      <FolderOpen />
                      <h2>No saved routes yet</h2>
                      <button onClick={() => setLibrary(false)}>
                        Back to planner
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </>
      )}
      {(toast || persistError) && (
        <div className="toast" role="status">
          <span>
            {persistError
              ? "Device storage is unavailable. Changes cannot be saved."
              : toast}
          </span>
          <button aria-label="Dismiss message" onClick={() => setToast("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {sharing && (
        <ShareDialog
          route={sharing.route}
          link={sharing.link}
          unit={unit}
          close={() => setSharing(null)}
        />
      )}
      <dialog
        className={modal?.type === "receive" ? "shared-preview" : undefined}
        aria-labelledby="route-dialog-heading"
        ref={dialog}
        onCancel={dismiss}
      >
        {modal?.type === "receive" && modal.route ? (
          <>
            <header className="shared-heading">
              <div>
                <span className="eyebrow">SHARED ROUTE</span>
                <h2 id="route-dialog-heading">{modal.route.name}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close preview"
                onClick={dismiss}
              >
                <X />
              </button>
            </header>
            <div className="shared-summary">
              <b>
                {display(modal.route.distance, unit)} {unit}
              </b>
              {modal.route.closed && (
                <span>
                  <Repeat2 size={15} />
                  {modal.route.laps} ×{" "}
                  {display(distances(modal.route).lap, unit)} {unit}
                </span>
              )}
              {modal.route.closed &&
                loopSize(modal.route) < modal.route.points.length && (
                  <span className="exit-key">
                    Exit · {display(distances(modal.route).onward, unit)} {unit}
                  </span>
                )}
            </div>
            <MapView route={modal.route} preview fit={1} unit={unit} />
            <form onSubmit={submit}>
              <div className="dialog-actions">
                {dirty && (
                  <small>Opening a copy replaces your unsaved draft.</small>
                )}
                <button type="button" onClick={dismiss}>
                  Cancel
                </button>
                <button className="primary">
                  {dirty ? "Replace draft" : "Open route"}
                </button>
              </div>
            </form>
          </>
        ) : (
          modal &&
          modal.type !== "receive" && (
            <form onSubmit={submit}>
              <div className="modal-icon">
                {modal.type === "save" ? (
                  <Bookmark />
                ) : modal.type === "rename" ? (
                  <Pencil />
                ) : (
                  <RouteIcon />
                )}
              </div>
              <h2 id="route-dialog-heading">
                {
                  {
                    save: "Save route",
                    rename: "Rename route",
                    delete: "Delete route?",
                    discard: "Discard unsaved edits?",
                    clear: "Clear this route?",
                  }[modal.type]
                }
              </h2>
              {modal.type === "save" || modal.type === "rename" ? (
                <label>
                  Route name
                  <input
                    autoFocus
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              ) : (
                <p>
                  {modal.type === "discard"
                    ? "Your current draft has edits. Continue to discard them."
                    : modal.type === "clear"
                      ? "Remove all waypoints from this draft."
                      : `Remove “${modal.route?.name}” from this device?`}
                </p>
              )}
              <div className="dialog-actions">
                <button type="button" onClick={dismiss}>
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={
                    (modal.type === "rename" || modal.type === "save") &&
                    !name.trim()
                  }
                >
                  {
                    {
                      save: "Save route",
                      rename: "Rename",
                      discard: "Discard edits",
                      clear: "Clear route",
                      delete: "Delete route",
                    }[modal.type]
                  }
                </button>
              </div>
            </form>
          )
        )}
      </dialog>
    </main>
  );
}
