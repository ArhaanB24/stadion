"use client";

import { LockKeyhole, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function useScreenLock() {
  const [status, setStatus] = useState("Requesting screen wake lock…");
  useEffect(() => {
    let generation = 0;
    let lock: WakeLockSentinel | undefined;

    function release() {
      generation++;
      const previous = lock;
      lock = undefined;
      void previous?.release().catch(() => {});
    }

    async function refresh() {
      release();
      if (document.hidden) return;
      const request = generation;
      setStatus("Requesting screen wake lock…");
      try {
        const next = await navigator.wakeLock.request("screen");
        if (request !== generation) {
          await next.release();
          return;
        }
        lock = next;
        function updateStatus() {
          if (lock === next)
            setStatus(
              next.released
                ? "Wake lock lost · Screen may sleep"
                : "Screen awake",
            );
        }
        next.addEventListener("release", updateStatus, { once: true });
        updateStatus();
      } catch {
        if (request === generation)
          setStatus("Wake lock unavailable · Screen may sleep");
      }
    }

    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      release();
    };
  }, []);
  return status;
}

type Stats = {
  recovered: boolean;
  distance: string;
  time: string;
  gps: string;
  issue: string;
};

function PocketScreen({
  recovered,
  distance,
  time,
  gps,
  issue,
  exit,
}: Stats & { exit: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const wake = useScreenLock();
  const hold = useRef<{ input: number | string; start: number } | null>(null);
  const [holding, setHolding] = useState(false);

  function cancel() {
    hold.current = null;
    setHolding(false);
  }

  useEffect(() => {
    const screen = dialog.current!;
    screen.showModal();
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      document.removeEventListener("visibilitychange", cancel);
      window.removeEventListener("blur", cancel);
      screen.close();
    };
  }, []);

  function begin(input: number | string) {
    if (hold.current) return;
    hold.current = { input, start: performance.now() };
    setHolding(true);
  }

  function end(input: number | string) {
    if (hold.current?.input !== input) return;
    if (performance.now() - hold.current.start >= 1500) exit();
    else cancel();
  }

  return (
    <dialog
      ref={dialog}
      className="pocket"
      aria-label="Pocket Mode"
      onCancel={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div>
        <h2>
          <LockKeyhole size={18} /> Pocket Mode
        </h2>
        <strong>{time}</strong>
        <span>
          {distance} {recovered ? "estimated" : "confirmed"}
        </span>
        <p role="status">{gps}</p>
        {issue && <p role="alert">{issue}</p>}
        <p aria-live="polite">
          <b>{wake}</b>
        </p>
        <p>Keep Stadion visible and your phone unlocked for GPS.</p>
        <button
          className={holding ? "holding" : ""}
          onPointerDown={(e) => {
            if (e.isPrimary && e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId);
              begin(e.pointerId);
            }
          }}
          onPointerUp={(e) => end(e.pointerId)}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
          onBlur={cancel}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) begin(e.key);
            }
          }}
          onKeyUp={(e) => end(e.key)}
        >
          Hold 1.5s to unlock
        </button>
      </div>
    </dialog>
  );
}

export default function PocketMode(props: Stats) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="minor-action pocket-trigger"
        onClick={() => setOpen(true)}
      >
        <Smartphone size={18} /> Pocket Mode
      </button>
      {open && <PocketScreen {...props} exit={() => setOpen(false)} />}
    </>
  );
}
