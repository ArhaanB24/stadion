import { confirmed, meters, reminders, type Session } from "./run";

function quantity(n: number, unit: string) {
  return n + " " + unit + (n === 1 ? "" : "s");
}

function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [
    hours && quantity(hours, "hour"),
    minutes && quantity(minutes, "minute"),
    (seconds % 60 || !seconds) && quantity(seconds % 60, "second"),
  ]
    .filter(Boolean)
    .join(" ");
}

function distance(meters: number) {
  const km = Math.floor(meters / 1000);
  const rest = Number((meters % 1000).toFixed(3));
  return [km && quantity(km, "kilometer"), rest && quantity(rest, "meter")]
    .filter(Boolean)
    .join(" ");
}

// Only newly committed crossings can speak, including after a session restore.
export function announcement(before: Session, after: Session) {
  const previous = confirmed(before);
  const current = confirmed(after);
  if (current <= previous || before.id !== after.id) return "";
  const finished = after.state === "finished";
  const phrases: string[] = [];
  if (after.checks.at(-1)?.recovered) {
    if (finished)
      return "Run complete. Estimated time " + duration(after.banked) + ".";
    return (
      "GPS reconnected. About " +
      distance(after.target - current) +
      " remaining."
    );
  }
  if (finished) {
    phrases.push(
      "Run complete. " +
        distance(current) +
        " in " +
        duration(after.banked) +
        ".",
    );
  }
  for (const check of after.checks.slice(before.checks.length)) {
    if (!check.km) continue;
    const km = Math.round(check.meters / 1000);
    const last = before.checks.find(
      (c) => c.km && c.meters === (km - 1) * 1000,
    );
    if (!finished) phrases.push(quantity(km, "kilometer") + " complete.");
    if (!finished || km > 1 || current !== check.meters)
      phrases.push(
        "Last kilometer in " +
          duration(check.elapsed - (last?.elapsed ?? 0)) +
          ".",
      );
  }
  if (!finished) {
    for (const remaining of reminders) {
      const threshold = meters(after.target - remaining);
      if (threshold >= 15 && previous < threshold && current >= threshold)
        phrases.push(remaining + " meters remaining.");
    }
  }
  return phrases.join(" ");
}
