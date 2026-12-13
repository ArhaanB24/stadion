"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { announcement } from "../lib/run-voice";
import type { Session } from "../lib/run";

const preference = "stadion.voice.v1";

export function useRunVoice() {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [failed, setFailed] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const muted = useRef(true);
  const speaker = useRef<SpeechSynthesisVoice | undefined>(undefined);
  const [hasTessa, setHasTessa] = useState(false);

  const stop = useCallback(() => {
    if (!current.current) return;
    current.current = null;
    window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    setSupported(true);
    let on = true;
    try {
      on = localStorage.getItem(preference) !== "off";
    } catch {}
    setEnabled(on);
    muted.current = !on;
    const synth = window.speechSynthesis;
    function loadVoices() {
      speaker.current = synth
        .getVoices()
        .find(
          (v) =>
            /^Tessa(?:\s*\(.*\))?$/i.test(v.name.trim()) &&
            /^en([-_]|$)/i.test(v.lang),
        );
      setHasTessa(!!speaker.current);
      if (!speaker.current) stop();
    }
    synth.addEventListener("voiceschanged", loadVoices);
    loadVoices();
    return () => {
      synth.removeEventListener("voiceschanged", loadVoices);
      stop();
    };
  }, [stop]);

  const speak = useCallback(
    (text: string) => {
      if (muted.current || !text || !speaker.current) return;
      try {
        stop();
        const voice = new SpeechSynthesisUtterance(text);
        voice.voice = speaker.current;
        voice.lang = speaker.current.lang;
        current.current = voice;
        voice.onend = () => {
          if (current.current === voice) current.current = null;
        };
        voice.onerror = () => {
          if (current.current !== voice) return;
          current.current = null;
          setFailed(true);
        };
        setFailed(false);
        window.speechSynthesis.speak(voice);
      } catch {
        current.current = null;
        setFailed(true);
      }
    },
    [stop],
  );

  const announce = useCallback(
    (before: Session, after: Session) => {
      if (!muted.current) speak(announcement(before, after));
    },
    [speak],
  );

  function change(on: boolean) {
    muted.current = !on;
    setEnabled(on);
    setFailed(false);
    if (!on) stop();
    try {
      localStorage.setItem(preference, on ? "on" : "off");
    } catch {}
  }

  const controls = (
    <div className="run-voice">
      <div>
        <label>
          <input
            type="checkbox"
            checked={supported && enabled}
            disabled={!supported}
            onChange={(e) => change(e.target.checked)}
          />
          Voice announcements
        </label>
        {supported && enabled && (
          <button
            className="minor-action"
            onClick={() => speak("500 meters remaining.")}
            disabled={!hasTessa}
            aria-label="Test voice"
          >
            <Volume2 /> Test
          </button>
        )}
      </div>
      {!supported ? (
        <small>Voice is unavailable in this browser.</small>
      ) : enabled && !hasTessa ? (
        <small>
          Tessa is unavailable on this device. Voice announcements are silent.
        </small>
      ) : (
        enabled && (
          <small>Every kilometre, 500 m and 100 m to go, and the finish.</small>
        )
      )}
      {failed && (
        <p role="status">
          Couldn’t play the announcement. Check your audio and test again.
        </p>
      )}
    </div>
  );
  return { announce, stop, controls };
}
