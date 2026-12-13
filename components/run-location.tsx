"use client";

import L from "leaflet";
import { LocateFixed, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { gapMs } from "../lib/run";

export type RunLocationProps = {
  setup: boolean;
  position: GeolocationPosition | null;
  retry: () => void;
};

export default function RunLocation({
  map,
  setup,
  position,
  retry,
}: RunLocationProps & { map: L.Map }) {
  const [requested, setRequested] = useState(0);
  const [preview, setPreview] = useState<GeolocationPosition | null>(null);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(false);
  const centerNext = useRef(false);
  const fix = setup ? preview : position;

  // Setup only requests permission on a tap. Active runs supply their own watch.
  useEffect(() => {
    if (!setup) return;
    let disposed = false;
    let watch: number | undefined;
    let latest = 0;
    function fail(message: string) {
      if (disposed) return;
      if (message === "Location denied") setPreview(null);
      setError(message);
      centerNext.current = false;
      setWaiting(false);
    }
    async function start() {
      if (!navigator.geolocation) return fail("Location unavailable");
      if (!requested) {
        try {
          const permission = await navigator.permissions.query({
            name: "geolocation",
          });
          if (permission.state === "denied") return fail("Location denied");
          if (permission.state !== "granted") return;
        } catch {
          return;
        }
      }
      if (disposed) return;
      setWaiting(true);
      watch = navigator.geolocation.watchPosition(
        (pos) => {
          if (
            disposed ||
            document.hidden ||
            pos.timestamp <= latest ||
            Date.now() - pos.timestamp > gapMs
          )
            return;
          latest = pos.timestamp;
          setPreview(pos);
          setWaiting(false);
          setError("");
        },
        (err) =>
          fail(
            err.code === 1
              ? "Location denied"
              : err.code === 3
                ? "Location timed out"
                : "Location unavailable",
          ),
        { enableHighAccuracy: true, maximumAge: 0, timeout: gapMs },
      );
    }
    void start();
    return () => {
      disposed = true;
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    };
  }, [setup, requested]);

  const [expired, setExpired] = useState<GeolocationPosition | null>(null);
  const stale =
    !!fix && (!!error || fix === expired || Date.now() - fix.timestamp > gapMs);
  useEffect(() => {
    if (!fix) return;
    const expire = () => setExpired(fix);
    const timer = setTimeout(
      expire,
      Math.max(0, fix.timestamp + gapMs - Date.now()),
    );
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [fix]);

  function center(pos: GeolocationPosition) {
    map.setView(
      [pos.coords.latitude, pos.coords.longitude],
      Math.max(16, map.getZoom()),
      { animate: false },
    );
  }

  useEffect(() => {
    if (!fix) return;
    const { latitude, longitude, accuracy } = fix.coords;
    const p: L.LatLngTuple = [latitude, longitude];
    const group = L.layerGroup().addTo(map);
    if (!stale && accuracy > 15)
      L.circle(p, {
        radius: accuracy,
        color: "#63afff",
        fillOpacity: 0.12,
        weight: 1,
        interactive: false,
      }).addTo(group);
    L.marker(p, {
      title: stale ? "Last known location" : "Your location",
      interactive: false,
      keyboard: false,
      zIndexOffset: 2000,
      icon: L.divIcon({
        className: stale ? "run-location-dot stale" : "run-location-dot",
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      }),
    }).addTo(group);
    if (!stale && centerNext.current) {
      centerNext.current = false;
      center(fix);
    }
    return () => {
      group.remove();
    };
  }, [fix, stale, map]);

  function locate() {
    if (fix) {
      center(fix);
      if (!stale) return;
    }
    centerNext.current = true;
    if (setup) {
      setError("");
      setRequested((x) => x + 1);
    } else retry();
  }

  return (
    <div className="map-top run-locate">
      <button
        className="location"
        aria-label="Use my location"
        title="Use my location"
        onClick={locate}
        disabled={waiting}
      >
        {waiting ? <LoaderCircle className="spin" /> : <LocateFixed />}
        <span>{waiting ? "Locating…" : "Use my location"}</span>
      </button>
      {(error || fix) && (
        <span role="status">
          {stale
            ? "Last known · Waiting for GPS"
            : error || "GPS ±" + Math.ceil(fix!.coords.accuracy) + " m"}
        </span>
      )}
    </div>
  );
}
