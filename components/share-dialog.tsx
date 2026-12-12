"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { shareLink } from "../lib/share";
import { display, type Route } from "../lib/route";

export function ShareDialog({
  route,
  unit,
  close,
}: {
  route: Route;
  unit: "km" | "mi";
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    field = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(""),
    [message, setMessage] = useState(""),
    [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    dialog.current?.showModal();
    shareLink(route)
      .then((link) => {
        if (active) setUrl(link);
      })
      .catch((e) => {
        if (active)
          setMessage(
            e instanceof Error ? e.message : "Could not create a share link.",
          );
      });
    return () => {
      active = false;
    };
  }, [route]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setMessage("Link copied.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage("Copy the selected link to share it.");
    }
  }
  async function send() {
    try {
      await navigator.share({ title: route.name, url });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setMessage("Use Copy link to share this route.");
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="share-title" onCancel={close}>
      <div className="modal-icon">
        <Share2 />
      </div>
      <h2 id="share-title">Share route</h2>
      <p>
        {route.name} · {display(route.distance, unit)} {unit}
      </p>
      <label>
        Route link
        <input
          ref={field}
          readOnly
          value={url}
          placeholder={message ? "" : "Preparing link…"}
          onFocus={(e) => e.target.select()}
        />
      </label>
      {url && (
        <p>
          {["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)
            ? "This link opens on this computer. Use a public deployment to share across devices."
            : "Anyone with this link can open and save a copy."}
        </p>
      )}
      <p role="status">{message}</p>
      <div className="dialog-actions">
        <button onClick={close}>Close</button>
        {typeof navigator.share === "function" && (
          <button disabled={!url} onClick={send}>
            Share…
          </button>
        )}
        <button className="primary" disabled={!url} onClick={copy}>
          <Copy />
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </dialog>
  );
}
