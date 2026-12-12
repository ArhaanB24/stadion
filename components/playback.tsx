"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Pause, Play, RotateCcw } from "lucide-react";
import { playbackFrame, playbackPath } from "../lib/playback";
import { display, type Route } from "../lib/route";

export default function Playback({
  map,
  route,
  unit,
  fit,
}: {
  map: L.Map;
  route: Route;
  unit: "km" | "mi";
  fit: () => void;
}) {
  const path = useMemo(() => playbackPath(route), [route]);
  const [progress, setProgress] = useState(0),
    [playing, setPlaying] = useState(false),
    [started, setStarted] = useState(false);
  const elapsed = useRef(0),
    marker = useRef<L.Marker | null>(null);
  const frame = playbackFrame(path, progress);
  useEffect(() => {
    elapsed.current = 0;
    setProgress(0);
    setPlaying(false);
    setStarted(false);
  }, [path]);
  useEffect(() => {
    if (!playing || !path.total) return;
    const duration =
      path.loop.distance > 0 ? (3000 * path.total) / path.loop.distance : 4500;
    let previous = performance.now(),
      id = 0;
    function tick(now: number) {
      elapsed.current = Math.min(
        1,
        elapsed.current + Math.min(now - previous, 100) / duration,
      );
      previous = now;
      setProgress(elapsed.current);
      if (elapsed.current === 1) setPlaying(false);
      else id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, path]);
  useEffect(() => {
    if (!started) return;
    const first = playbackFrame(path, 0);
    if (!first) return;
    const pointer = L.marker(first.position, {
      interactive: false,
      keyboard: false,
      zIndexOffset: 1500,
      icon: L.divIcon({
        className: "runner-pointer",
        iconSize: [22, 24],
        iconAnchor: [11, 12],
        html: `<svg aria-hidden="true" width="22" height="24" viewBox="0 0 22 24">
          <path d="M11 2 20 21 11 17 2 21Z" fill="#fff5e9" stroke="#402b24" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M11 6 16.7 17.9 11 15.3Z" fill="#df896c"/>
        </svg>`,
      }),
    }).addTo(map);
    marker.current = pointer;
    return () => {
      pointer.remove();
      marker.current = null;
    };
  }, [started, path, map]);
  useEffect(() => {
    if (!frame || !marker.current) return;
    marker.current.setLatLng(frame.position);
    const arrow = marker.current.getElement()
      ?.firstElementChild as SVGSVGElement | null;
    if (arrow) arrow.style.transform = "rotate(" + frame.angle + "deg)";
  }, [frame, started]);
  if (!frame) return null;
  const label = playing
    ? "Pause"
    : progress === 1
      ? "Replay"
      : started
        ? "Resume"
        : "Play route";
  const phase =
    progress === 1
      ? "Finished"
      : frame.lap
        ? "Lap " + frame.lap + " of " + path.laps
        : path.loop.edges.length
          ? "Exit leg"
          : "Route";
  function toggle() {
    if (!started || progress === 1) {
      elapsed.current = 0;
      setProgress(0);
      setStarted(true);
      fit();
    }
    setPlaying(!playing);
  }
  return (
    <div className="playback" aria-label="Route playback">
      <div className="playback-row">
        <button type="button" onClick={toggle}>
          {playing ? <Pause /> : progress === 1 ? <RotateCcw /> : <Play />}
          {label}
        </button>
        <span aria-live="polite">
          {started
            ? phase
            : path.loop.edges.length
              ? path.laps +
                " " +
                (path.laps === 1 ? "lap" : "laps") +
                (path.onward.edges.length ? " + exit" : "")
              : "Route preview"}
        </span>
      </div>
      {started && (
        <div className="playback-progress">
          <input
            aria-label="Route playback progress"
            type="range"
            min="0"
            max="1000"
            value={Math.round(progress * 1000)}
            onChange={(e) => {
              elapsed.current = Number(e.target.value) / 1000;
              setProgress(elapsed.current);
              setPlaying(false);
            }}
          />
          <small>
            {display(frame.meters, unit)} / {display(path.total, unit)} {unit}
          </small>
        </div>
      )}
    </div>
  );
}
