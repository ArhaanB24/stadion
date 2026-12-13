"use client";
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import {
  Search,
  LocateFixed,
  Undo2,
  Plus,
  Minus,
  Maximize,
  Navigation2,
  MousePointer2,
  Hand,
  Pencil,
  LoaderCircle,
  X,
  MapPin,
} from "lucide-react";
import RunLocation, { type RunLocationProps } from "./run-location";
import Playback from "./playback";
import { StreetMap } from "./basemap";
import type { Point, Route } from "../lib/route";
import "leaflet/dist/leaflet.css";

import { loopSize } from "../lib/route";
type Props = {
  route: Route;
  fit: number;
  preview?: boolean;
  runLocation?: RunLocationProps;
  runPins?: {
    start: Point;
    finish: Point;
    direction: Point;
    angle: number;
    confirmed?: Point;
  };
  unit: "km" | "mi";
  onAdd?: (p: Point) => void;
  onMove?: (i: number, p: Point) => void;
  onUndo?: () => void;
  canUndo?: boolean;
  onExit?: (i: number) => void;
  onRemove?: (i: number) => void;
  notice?: (s: string) => void;
};
type Result = { name: string; point: Point };
const landmarks: [Point, string, string][] = [
  [[51.5087, -0.166], "Hyde Park", "park"],
  [[51.5052, -0.1641], "The Serpentine", "water"],
  [[51.5073, -0.1827], "Kensington Gardens", "park"],
  [[51.51265, -0.1767], "BAYSWATER", "district"],
  [[51.5098, -0.1482], "MAYFAIR", "district"],
  [[51.5002, -0.1615], "KNIGHTSBRIDGE", "district"],
  [[51.5126, -0.1612], "CUMBERLAND GATE", "minor"],
  [[51.5041, -0.1542], "Rose Garden", "minor"],
  [[51.5093, -0.1728], "The Magazine", "minor"],
  [[51.504, -0.1755], "Diana Memorial", "minor"],
];
export default function RouteMap(props: Props) {
  const host = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    latest = useRef(props),
    location = useRef<L.LayerGroup | null>(null),
    tiles = useRef<StreetMap | null>(null);
  latest.current = props;
  const [ready, setReady] = useState(false),
    [pan, setPan] = useState(false),
    panRef = useRef(false),
    [geo, setGeo] = useState(false),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<Result[] | null>(null),
    [searching, setSearching] = useState(false),
    [searchErr, setSearchErr] = useState(""),
    [tileError, setTileError] = useState(false);
  const searchId = useRef(0);
  function fit() {
    const m = map.current;
    if (!m) return;
    const pts = latest.current.route.points.concat(
      latest.current.route.segments.flatMap((s) => s.line),
    );
    if (pts.length > 1) {
      const size = m.getSize();
      m.fitBounds(L.latLngBounds(pts), {
        animate: false,
        paddingTopLeft: [
          Math.min(110, size.x * 0.14),
          Math.min(110, size.y * 0.2),
        ],
        paddingBottomRight: [
          Math.min(110, size.x * 0.14),
          Math.min(100, size.y * 0.2),
        ],
        maxZoom: props.preview ? 20 : 18,
      });
    } else if (pts[0]) m.setView(pts[0], 16, { animate: false });
  }
  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.05,
      zoomDelta: 1,
      minZoom: 2,
      maxZoom: 20,
      doubleClickZoom: false,
    }).setView([51.507, -0.165], 15);
    map.current = m;
    fit();
    const t = new StreetMap({ keepBuffer: 1, updateWhenIdle: true }).addTo(m);
    tiles.current = t;
    t.on("tileerror", () => setTileError(true));
    L.control
      .scale({ position: "bottomleft", imperial: false, maxWidth: 90 })
      .addTo(m);
    const labels = L.layerGroup().addTo(m);
    function label() {
      labels.clearLayers();
      if (m.getZoom() < 13 || m.getZoom() > 17.5) return;
      for (const [p, name, cls] of landmarks) {
        if (cls === "minor" && m.getZoom() < 15.4) continue;
        L.marker(p, {
          interactive: false,
          keyboard: false,
          zIndexOffset: -1000,
          icon: L.divIcon({
            className: "place-anchor",
            iconSize: [0, 0],
            html: '<span class="map-place ' + cls + '">' + name + "</span>",
          }),
        }).addTo(labels);
      }
    }
    label();
    m.on("zoomend", label);
    m.on("click", (e: L.LeafletMouseEvent) => {
      if (!latest.current.preview && !panRef.current)
        latest.current.onAdd?.([e.latlng.lat, e.latlng.lng]);
    });
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(host.current);
    setReady(true);
    return () => {
      observer.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    if (ready && props.fit) fit();
  }, [props.fit, ready, props.runPins ? props.route.segments : null]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const group = L.layerGroup().addTo(m),
      r = props.route;
    // Put all outlines under the strokes. Translucent terracotta over a
    // light base deepens wherever two paths retrace the same stretch.
    const lines = r.segments.map((s) => s.line);
    if (lines.length) {
      L.polyline(lines, {
        color: "#412921",
        weight: 8,
        interactive: false,
      }).addTo(group);
      L.polyline(lines, {
        color: "#ffd8bb",
        weight: 5,
        interactive: false,
      }).addTo(group);
    }
    for (const [index, s] of r.segments.entries()) {
      const circuit = index < loopSize(r);
      const pending = s.status !== "ready";
      const exit = props.preview && r.closed && !circuit;
      L.polyline(s.line, {
        color: pending ? "#684331" : exit ? "#457783" : "#923726",
        opacity: pending ? 1 : exit ? 0.92 : circuit ? 0.79 : 0.49,
        weight: 5,
        interactive: false,
        dashArray: pending ? "5 8" : exit ? "8 4" : undefined,
      }).addTo(group);
    }
    const hasOnward = r.closed && loopSize(r) < r.points.length;
    if (!props.runPins)
      r.points.forEach((p, i) => {
        const isStart = i === 0,
          isEnd = i === r.points.length - 1 && (!r.closed || hasOnward);
        const tag = isStart
          ? hasOnward
            ? "Start / loop exit"
            : r.closed
              ? "Start / finish"
              : "Start"
          : isEnd
            ? "Finish"
            : "";
        const marker = L.marker(p, {
          draggable: !props.preview,
          interactive: !props.preview,
          keyboard: !props.preview,
          title: "Waypoint " + (i + 1) + (tag ? " · " + tag : ""),
          alt: "Waypoint " + (i + 1),
          autoPan: true,
          zIndexOffset: tag ? 600 : 200,
          icon: L.divIcon({
            className: "waypoint " + (tag ? "endpoint" : ""),
            iconSize: [24, 24],
            iconAnchor: [12, 12],
            html:
              "<i></i>" +
              (tag
                ? '<span class="' +
                  (isStart ? "start" : "finish") +
                  '">' +
                  tag +
                  "</span>"
                : ""),
          }),
        }).addTo(group);
        if (props.preview) return;
        marker.on("dragend", () => {
          const v = marker.getLatLng();
          latest.current.onMove?.(i, [v.lat, v.lng]);
        });
        const box = document.createElement("div");
        box.className = "point-popup";
        const label = document.createElement("strong");
        label.textContent = "Waypoint " + (i + 1);
        const btn = document.createElement("button");
        btn.textContent = "Remove point";
        btn.onclick = () => latest.current.onRemove?.(i);
        const revisit = document.createElement("button");
        revisit.textContent = "Visit again";
        revisit.onclick = () => {
          marker.closePopup();
          latest.current.onAdd?.(p);
        };
        box.append(label);
        const finish = r.points[r.points.length - 1];
        if (
          (!r.closed || hasOnward) &&
          i < r.points.length - 1 &&
          (p[0] !== finish[0] || p[1] !== finish[1])
        ) {
          const exit = document.createElement("button");
          exit.textContent = "Exit here to finish";
          exit.className = "exit-finish";
          exit.onclick = () => {
            marker.closePopup();
            latest.current.onExit?.(i);
          };
          const description = document.createElement("small");
          description.textContent =
            "Draw the final approach through this point with straight lines.";
          box.append(exit, description);
        }
        box.append(revisit, btn);
        marker.bindPopup(box);
      });
    return () => {
      group.remove();
    };
  }, [props.route.points, props.route.segments, props.route.closed, ready]);
  useEffect(() => {
    if (!ready || !map.current || !props.runPins) return;
    const pins = props.runPins,
      group = L.layerGroup().addTo(map.current);
    const same =
      Math.abs(pins.start[0] - pins.finish[0]) +
        Math.abs(pins.start[1] - pins.finish[1]) <
      1e-7;
    const pin = (p: Point, label: string, content: string, order: number) =>
      L.marker(p, {
        interactive: false,
        keyboard: false,
        title: label,
        alt: label,
        zIndexOffset: order,
        icon: L.divIcon({
          className: "run-map-pin",
          iconSize: [20, 20],
          iconAnchor: [10, 10],
          html: content,
        }),
      }).addTo(group);
    if (!same) pin(pins.start, "Start", "<i></i><b>Start</b>", 500);
    pin(
      pins.finish,
      "Target finish",
      "<i></i><b>" + (same ? "Start / finish" : "Finish") + "</b>",
      600,
    );
    pin(
      pins.direction,
      "Running direction",
      '<span style="transform: rotate(' + pins.angle + 'deg)">↑</span>',
      700,
    );
    if (pins.confirmed)
      pin(
        pins.confirmed,
        "Last confirmed point",
        '<i class="confirmed-dot"></i>',
        800,
      );
    return () => {
      group.remove();
    };
  }, [props.runPins, ready]);
  function locate() {
    if (!navigator.geolocation) {
      props.notice?.(
        "Location unavailable. Search for a place or pan the map.",
      );
      return;
    }
    setGeo(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeo(false);
        const m = map.current;
        if (!m) return;
        const p: Point = [pos.coords.latitude, pos.coords.longitude];
        location.current?.remove();
        const group = L.layerGroup().addTo(m);
        location.current = group;
        if (pos.coords.accuracy > 20)
          L.circle(p, {
            radius: pos.coords.accuracy,
            color: "#88b6d5",
            fillOpacity: 0.12,
            weight: 1,
          }).addTo(group);
        L.circleMarker(p, {
          radius: 7,
          color: "#fff",
          weight: 3,
          fillColor: "#5285a7",
          fillOpacity: 1,
        }).addTo(group);
        m.setView(p, 16);
        props.notice?.("Map centered on your location.");
      },
      (e) => {
        setGeo(false);
        props.notice?.(
          e.code === 1
            ? "Location access denied. Search or pan to plan your route."
            : e.code === 3
              ? "Location timed out. Search or pan to plan your route."
              : "Location unavailable. Search or pan to plan your route.",
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }
  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const id = ++searchId.current;
    setSearching(true);
    setSearchErr("");
    setResults(null);
    try {
      const c = map.current!.getCenter();
      const res = await fetch(
        "/api/search?" +
          new URLSearchParams({
            q: query,
            lat: String(c.lat),
            lon: String(c.lng),
          }),
      );
      if (!res.ok) throw Error();
      const data = await res.json();
      if (id === searchId.current) setResults(data.results);
    } catch {
      if (id === searchId.current)
        setSearchErr("Search unavailable. Try again.");
    } finally {
      if (id === searchId.current) setSearching(false);
    }
  }
  function togglePan() {
    panRef.current = !panRef.current;
    setPan(panRef.current);
  }
  return (
    <section
      className={"map-wrap " + (pan ? "pan" : "")}
      aria-label="Interactive route map"
    >
      <div ref={host} className="map-canvas" />
      {ready && map.current && props.runLocation && (
        <RunLocation map={map.current} {...props.runLocation} />
      )}
      {!props.preview && (
        <div className="map-top">
          <div className="search-wrap">
            <form onSubmit={search} className="search-form">
              <button aria-label="Search places">
                {searching ? <LoaderCircle className="spin" /> : <Search />}
              </button>
              <input
                aria-label="Search places or addresses"
                placeholder="Search places or addresses"
                value={query}
                maxLength={160}
                onChange={(e) => {
                  searchId.current++;
                  setQuery(e.target.value);
                  setResults(null);
                  setSearching(false);
                  setSearchErr("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setResults(null);
                    setSearchErr("");
                  }
                }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    searchId.current++;
                    setQuery("");
                    setResults(null);
                    setSearching(false);
                    setSearchErr("");
                  }}
                >
                  <X />
                </button>
              )}
            </form>
            {(results || searchErr) && (
              <div className="search-results">
                {searchErr ||
                  (!results?.length
                    ? "No places found."
                    : results.map((r, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            map.current?.setView(r.point, 16);
                            setQuery(r.name);
                            setResults(null);
                          }}
                        >
                          <MapPin size={15} />
                          {r.name}
                        </button>
                      )))}
              </div>
            )}
          </div>
          <div className="map-edit-actions">
            <button
              className="location"
              onClick={locate}
              disabled={geo}
              aria-label="Use my location"
            >
              {geo ? <LoaderCircle className="spin" /> : <LocateFixed />}
              <span>{geo ? "Locating…" : "Use my location"}</span>
            </button>
            <button
              className="map-undo"
              aria-label="Undo last edit"
              disabled={!props.canUndo}
              onClick={props.onUndo}
            >
              <Undo2 />
              Undo
            </button>
          </div>
        </div>
      )}
      <div className="map-bottom">
        {!props.runPins &&
        ready &&
        map.current &&
        props.route.distance > 0 &&
        props.route.segments.every((s) => s.status === "ready") ? (
          <Playback
            map={map.current}
            route={props.route}
            unit={props.unit}
            fit={fit}
          />
        ) : (
          !props.preview && (
            <div className="map-hint">
              <MousePointer2 size={15} />
              <span>
                {pan
                  ? "Pan mode · Drag to explore"
                  : props.route.closed
                    ? "Tap to continue after your laps"
                    : props.route.points.length === 0
                      ? "Tap the map to place your start"
                      : "Tap the map to add a waypoint"}
              </span>
            </div>
          )
        )}
        <div className="map-controls">
          <div className="north">
            <b>N</b>
            <Navigation2 size={20} fill="currentColor" />
          </div>
          <div className="control-stack">
            <button
              title="Zoom in"
              aria-label="Zoom in"
              onClick={() => map.current?.zoomIn()}
            >
              <Plus />
            </button>
            <button
              title="Zoom out"
              aria-label="Zoom out"
              onClick={() => map.current?.zoomOut()}
            >
              <Minus />
            </button>
          </div>
          <button aria-label="Fit route on map" title="Fit route" onClick={fit}>
            <Maximize />
          </button>
          {!props.preview && (
            <button
              aria-label={pan ? "Switch to drawing" : "Switch to pan mode"}
              aria-pressed={pan}
              title={pan ? "Switch to drawing" : "Pan without adding points"}
              onClick={togglePan}
            >
              {pan ? <Pencil /> : <Hand />}
            </button>
          )}
        </div>
      </div>
      {tileError && (
        <button
          className="tile-error"
          onClick={() => {
            setTileError(false);
            tiles.current?.redraw();
          }}
        >
          Map tiles unavailable · Retry
        </button>
      )}
      <div className="credit">
        <a href="https://openfreemap.org/">OpenFreeMap</a> ·{" "}
        <a href="https://openmaptiles.org/">OpenMapTiles</a> ·{" "}
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> ·{" "}
        <a href="https://www.openstreetmap.org/fixthemap">Fix map</a>
      </div>
    </section>
  );
}
