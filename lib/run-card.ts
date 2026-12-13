import { at, confirmed, courseFor, coursePreview, type Session } from "./run";
import type { Point } from "./route";

export const formats = { Story: 1920, Feed: 1350, Square: 1080 };
export const templates = ["Photo", "Minimal", "Circuit", "Sticker"] as const;
export type Template = (typeof templates)[number];
export type Crop = { x: number; y: number; zoom: number };
export type Stat = { label: string; value: string };

export function confirmedTrace(run: Session) {
  const target = confirmed(run);
  if (!target) return null;
  const course = courseFor(run.route, run.goal);
  const lines = coursePreview(run.route, {
    ...course,
    target,
    loopEnd: Math.min(course.loopEnd, target),
  }).segments.map((s) => s.line);
  // The trace collapses repeats. The finish can be partway around a later lap.
  return { lines, finish: at(course, target) };
}

export function photoSize(
  photo: HTMLImageElement,
  height: number,
  zoom: number,
) {
  const scale =
    Math.max(1080 / photo.naturalWidth, height / photo.naturalHeight) * zoom;
  return {
    width: photo.naturalWidth * scale,
    height: photo.naturalHeight * scale,
  };
}

type Card = {
  template: Template;
  height: number;
  photo: HTMLImageElement | null;
  crop: Crop;
  ink: string;
  accent: string;
  trace: ReturnType<typeof confirmedTrace>;
  stats: Stat[];
  splits: Stat[];
  date: string;
};

function drawTrace(
  ctx: CanvasRenderingContext2D,
  { lines, finish }: NonNullable<Card["trace"]>,
  top: number,
  bottom: number,
  accent: string,
) {
  const [lat, lon] = lines[0][0];
  const cos = Math.cos((lat * Math.PI) / 180);
  let left = Infinity,
    right = -Infinity,
    low = Infinity,
    high = -Infinity;
  const projected = lines.map((line) =>
    line.map(([y, x]) => {
      const px = (x - lon) * cos;
      left = Math.min(left, px);
      right = Math.max(right, px);
      low = Math.min(low, y);
      high = Math.max(high, y);
      return [px, y];
    }),
  );
  const scale = Math.min(
    770 / Math.max(right - left, 1e-10),
    (bottom - top) / Math.max(high - low, 1e-10),
  );
  ctx.save();
  ctx.translate(540, (top + bottom) / 2);
  ctx.beginPath();

  for (const line of projected) {
    line.forEach(([x, y], i) => {
      const px = (x - (left + right) / 2) * scale;
      const py = ((high + low) / 2 - y) * scale;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
  }
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = accent === "#202022" ? "#fff7ed99" : "#16131380";
  ctx.lineWidth = 27;
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 18;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(
    ((finish[1] - lon) * cos - (left + right) / 2) * scale,
    ((high + low) / 2 - finish[0]) * scale,
    21,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = "#fff7ed";
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.restore();
}

export function renderCard(canvas: HTMLCanvasElement, options: Card) {
  const {
    template,
    height: h,
    photo,
    crop,
    ink,
    accent,
    trace,
    stats,
    splits,
    date,
  } = options;
  canvas.width = 1080;
  canvas.height = h;
  const context = canvas.getContext("2d");
  if (!context) throw Error("Canvas unavailable");
  const c = context;
  const dark = ink === "#202022";
  const minimal = template === "Minimal";
  const sticker = template === "Sticker";
  const circuit = template === "Circuit";
  const margin = h === 1920 ? 200 : 72;
  if (template === "Photo" && photo) {
    const size = photoSize(photo, h, crop.zoom);
    c.drawImage(
      photo,
      (1080 - size.width) * crop.x,
      (h - size.height) * crop.y,
      size.width,
      size.height,
    );
    const shade = c.createLinearGradient(0, 0, 0, h);
    const color = dark ? "#ffffff" : "#080506";
    shade.addColorStop(0, color + "a0");
    shade.addColorStop(0.38, color + "05");
    shade.addColorStop(1, color + "df");
    c.fillStyle = shade;
    c.fillRect(0, 0, 1080, h);
  } else if (!sticker) {
    c.fillStyle = dark ? "#f7f3ef" : "#1c1b1d";
    c.fillRect(0, 0, 1080, h);
    if (!minimal) {
      c.strokeStyle = accent + "30";
      c.lineWidth = 3;
      for (let i = 0; i < 30; i++) {
        c.beginPath();
        c.ellipse(
          1010,
          h * 0.38,
          260 + i * 28,
          380 + i * 28,
          0.5,
          0,
          Math.PI * 2,
        );
        c.stroke();
      }
    }
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    display = false,
    align: CanvasTextAlign = "left",
  ) {
    c.font = display
      ? "italic 800 " + size + 'px "Barlow Condensed", sans-serif'
      : "700 " + size + 'px "DM Sans", sans-serif';
    c.fillStyle = ink;
    c.textAlign = align;
    c.fillText(value, x, y, width);
  }
  c.fillStyle = accent;
  c.save();
  c.translate(0, margin - 10);
  c.fill(
    new Path2D("M72 64 L102 14 H121 L91 64 Z M102 74 L138 14 H157 L121 74 Z"),
    "nonzero",
  );
  c.restore();
  text("Stadion", 168, margin + 58, 82, 400, true);
  text(date, 1008, margin + 48, 34, 465, false, "right");
  const footer = h - margin;
  const row = stats.slice(1);
  const details = circuit ? splits : [];
  function columns(items: Stat[], y: number, size: number) {
    const w = 936 / items.length;
    items.forEach(({ label, value }, i) => {
      text(label.toUpperCase(), 72 + i * w, y, 29, w - 12);
      text(value, 72 + i * w, y + size + 7, size, w - 18, true);
    });
  }
  if (details.length) columns(details, footer - 60, 52);
  const base = footer - (details.length ? 138 : 0);
  if (row.length) columns(row, base - 84, 76);
  const heroBottom = base - (row.length ? 156 : 0);
  const heroSize = minimal || !trace ? 290 : 188;
  if (stats.length) {
    text(
      stats[0].label.toUpperCase(),
      72,
      heroBottom - heroSize * 0.79,
      34,
      900,
    );
    text(stats[0].value, 72, heroBottom, heroSize, 930, true);
  }
  if (trace) {
    const bottom = stats.length
      ? heroBottom - heroSize * 0.79 - 85
      : heroBottom - 30;
    const top = margin + 135;
    drawTrace(
      c,
      trace,
      minimal ? Math.max(top, bottom - 245) : top,
      bottom,
      accent,
    );
  }
}
