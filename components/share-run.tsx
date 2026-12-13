"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, ImagePlus, Share2, X } from "lucide-react";
import {
  confirmedTrace,
  formats,
  templates,
  photoSize,
  renderCard,
  type Stat,
  type Template,
  type Crop,
} from "../lib/run-card";
import type { Session } from "../lib/run";
import styles from "./share-run.module.css";

const centered = { x: 0.5, y: 0.5, zoom: 1 };
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const colors = {
  Cream: "#f7f3ef",
  Charcoal: "#202022",
  Terra: "#de8062",
  Gold: "#ffca66",
};
type Props = { run: Session; stats: Stat[]; splits: Stat[]; close: () => void };

function Palette({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (color: string) => void;
}) {
  return (
    <div className={styles.palette}>
      {label}
      {Object.entries(colors).map(([name, color]) => (
        <button
          key={name}
          aria-label={label + " " + name}
          aria-pressed={value === color}
          onClick={() => change(color)}
        >
          <span
            style={{
              backgroundColor: color,
              color: color === colors.Charcoal ? "white" : "#222",
            }}
          >
            {value === color && <Check />}
          </span>
        </button>
      ))}
    </div>
  );
}

export default function ShareRun({ run, stats, splits, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; crop: Crop } | null>(
    null,
  );
  const [template, setTemplate] = useState<Template>("Circuit");
  const [format, setFormat] = useState<keyof typeof formats>("Story");
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [crop, setCrop] = useState(centered);
  const [ink, setInk] = useState(colors.Cream);
  const [accent, setAccent] = useState(colors.Terra);
  const [hidden, setHidden] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const trace = useMemo(() => confirmedTrace(run), [run]);
  const height = formats[format];
  const hasPhoto = template === "Photo" && !!photo;
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  useEffect(() => {
    const preview = canvas.current!;
    let active = true;
    setFile(null);
    const options = {
      template,
      height,
      photo,
      crop,
      ink,
      accent,
      stats: stats.filter((stat) => !hidden.includes(stat.label)),
      trace: hidden.includes("Route") ? null : trace,
      splits: hidden.includes("Splits") ? [] : splits,
      date: new Date(run.started).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    };
    const paint = () => renderCard(preview, options);
    try {
      paint();
    } catch {
      setError("Could not draw the preview. Try a different photo.");
      return;
    }
    // Prepare before the tap so the native share sheet opens in the user gesture.
    const timer = setTimeout(async () => {
      try {
        await document.fonts.ready;
        if (!active) return;
        paint();
        preview.toBlob((blob) => {
          if (!active) return;
          if (!blob) {
            setError("Could not create the image. Try a smaller photo.");
            return;
          }
          const png = new File(
            [blob],
            "stadion-" + template.toLowerCase() + ".png",
            { type: "image/png" },
          );
          setFile(png);
          setCanShare(
            !!navigator.share && !!navigator.canShare?.({ files: [png] }),
          );
        }, "image/png");
      } catch {
        if (active)
          setError("Could not export this image. Try a different photo.");
      }
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    template,
    height,
    photo,
    crop,
    ink,
    accent,
    hidden,
    trace,
    stats,
    splits,
    run.started,
  ]);

  async function choosePhoto(source: File) {
    setLoading(true);
    setError("");
    const url = URL.createObjectURL(source);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!img.naturalWidth) throw Error();
      setPhoto(img);
      setCrop(centered);
      setTemplate("Photo");
    } catch {
      setError("This photo couldn’t be opened. Try a JPEG, PNG or WebP.");
    } finally {
      URL.revokeObjectURL(url);
      setLoading(false);
    }
  }
  function download() {
    if (!file) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function share() {
    if (!file) return;
    setSharing(true);
    setError("");
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError"))
        setError(
          "Sharing failed. Download the PNG to share it from your device.",
        );
    } finally {
      setSharing(false);
    }
  }
  const fields = [
    ...(trace ? ["Route"] : []),
    ...stats.map((s) => s.label),
    ...(template === "Circuit" && splits.length ? ["Splits"] : []),
  ];
  const busy = loading || sharing || !file;

  return (
    <dialog
      className={styles.editor}
      ref={dialog}
      aria-labelledby="share-title"
      onCancel={close}
    >
      <header>
        <h2 id="share-title">Share run</h2>
        <button aria-label="Close share editor" onClick={close}>
          <X />
        </button>
      </header>
      <div className={styles.body}>
        <div
          className={styles.stage}
          data-light={template === "Sticker" && ink === colors.Charcoal}
        >
          <canvas
            ref={canvas}
            className={hasPhoto ? styles.movable : undefined}
            aria-label="Run image preview"
            role="img"
            onPointerDown={(e) => {
              if (!hasPhoto || !e.isPrimary) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                crop,
              };
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || d.id !== e.pointerId || !photo || !hasPhoto) return;
              const size = photoSize(photo, height, d.crop.zoom);
              const ratio =
                1080 / e.currentTarget.getBoundingClientRect().width;
              setCrop({
                ...d.crop,
                x: clamp(
                  d.crop.x -
                    ((e.clientX - d.x) * ratio) /
                      Math.max(1, size.width - 1080),
                ),
                y: clamp(
                  d.crop.y -
                    ((e.clientY - d.y) * ratio) /
                      Math.max(1, size.height - height),
                ),
              });
            }}
            tabIndex={hasPhoto ? 0 : undefined}
            onKeyDown={(e) => {
              if (!hasPhoto || !e.key.startsWith("Arrow")) return;
              e.preventDefault();
              setCrop({
                ...crop,
                x: clamp(
                  crop.x +
                    (e.key === "ArrowRight"
                      ? -0.05
                      : e.key === "ArrowLeft"
                        ? 0.05
                        : 0),
                ),
                y: clamp(
                  crop.y +
                    (e.key === "ArrowDown"
                      ? -0.05
                      : e.key === "ArrowUp"
                        ? 0.05
                        : 0),
                ),
              });
            }}
          />
        </div>
        <div className={styles.options}>
          <div className={styles.choices} role="group" aria-label="Template">
            {templates.map((t) => (
              <button
                key={t}
                aria-pressed={template === t}
                onClick={() => {
                  setTemplate(t);
                  if (t === "Sticker") setFormat("Square");
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {template === "Photo" && (
            <>
              <input
                hidden
                ref={input}
                type="file"
                accept="image/*"
                aria-label="Choose photo"
                onChange={(e) => {
                  const source = e.target.files?.[0];
                  e.target.value = "";
                  if (source) void choosePhoto(source);
                }}
              />
              <button
                className={styles.upload}
                disabled={loading}
                onClick={() => input.current?.click()}
              >
                <ImagePlus />
                {loading ? "Opening…" : photo ? "Change photo" : "Add photo"}
              </button>
              {photo && (
                <>
                  <label className={styles.zoom}>
                    Zoom
                    <input
                      type="range"
                      min="1"
                      max="4"
                      step=".01"
                      value={crop.zoom}
                      onChange={(e) =>
                        setCrop({ ...crop, zoom: +e.target.value })
                      }
                    />
                    <button onClick={() => setCrop(centered)}>Reset</button>
                  </label>
                  <p>Drag the photo to reposition it.</p>
                </>
              )}
              <p>Photos stay on this device.</p>
            </>
          )}
          {template === "Sticker" && (
            <p>Transparent PNG for layering over a photo or story.</p>
          )}
          <label className={styles.format}>
            Format
            <select
              value={format}
              onChange={(e) =>
                setFormat(e.target.value as keyof typeof formats)
              }
            >
              {Object.entries(formats).map(([name, h]) => (
                <option key={name} value={name}>
                  {name} · 1080 × {h}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Show on image</legend>
            <div className={styles.fields}>
              {fields.map((label) => (
                <label key={label}>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(label)}
                    onChange={(e) =>
                      setHidden(
                        e.target.checked
                          ? hidden.filter((x) => x !== label)
                          : [...hidden, label],
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {template === "Circuit" &&
            splits.length > 0 &&
            !hidden.includes("Splits") && (
              <p>
                Showing the latest {splits.length}{" "}
                {splits.length === 1 ? "split" : "splits"}.
              </p>
            )}
          <Palette label="Text" value={ink} change={setInk} />
          <Palette label="Route & logo" value={accent} change={setAccent} />
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={download}>
          <Download /> Download PNG
        </button>
        {canShare && (
          <button disabled={busy} onClick={share}>
            <Share2 /> Share
          </button>
        )}
      </footer>
    </dialog>
  );
}
