"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { runKey, type RunBook } from "./run";

const blank: RunBook = { active: null, history: [] };
function read(): RunBook {
  const raw = localStorage.getItem(runKey);
  if (!raw) return blank;
  const book = JSON.parse(raw);
  if (!book || !Array.isArray(book.history) || !("active" in book))
    throw Error("Unreadable run history");
  return book;
}
export function useRunBook() {
  const [book, setBook] = useState(blank),
    [issue, setIssue] = useState("");
  const memory = useRef(book),
    volatile = useRef(false);
  useEffect(() => {
    function load() {
      try {
        if (!volatile.current) {
          memory.current = read();
          setBook(memory.current);
        }
      } catch {
        setIssue("Run storage could not be read on this device.");
      }
    }
    load();
    function changed(e: StorageEvent) {
      if (e.key === runKey || e.key === null) load();
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const update = useCallback((change: (current: RunBook) => RunBook) => {
    let current = memory.current;
    if (!volatile.current) {
      try {
        current = read();
      } catch {
        setIssue("Run storage unavailable. Keep this page open.");
        volatile.current = true;
      }
    }
    const next = change(current);
    if (next === current) return false;
    try {
      localStorage.setItem(runKey, JSON.stringify(next));
      volatile.current = false;
      setIssue("");
    } catch {
      volatile.current = true;
      setIssue(
        "Device storage is full or unavailable. Keep this page open to retain this run.",
      );
    }
    memory.current = next;
    setBook(next);
    return true;
  }, []);
  return { book, issue, update };
}
