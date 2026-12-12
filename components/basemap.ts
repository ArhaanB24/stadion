import L from "leaflet";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

const cache = new Map<string, Promise<VectorTile>>();
let remote: Promise<string> | undefined;
async function load(z: number, x: number, y: number) {
  const local = z === 14 && x >= 8182 && x <= 8186 && y >= 5446 && y <= 5450;
  if (!local && !remote)
    remote = fetch(
      process.env.NEXT_PUBLIC_MAP_TILEJSON ||
        "https://tiles.openfreemap.org/planet",
    )
      .then((r) => r.json())
      .then((data) => String(data.tiles[0]))
      .catch((e) => {
        remote = undefined;
        throw e;
      });
  const template = local ? "/maps/{z}/{x}/{y}.pbf" : await remote!;
  const res = await fetch(
    template
      .replace("{z}", String(z))
      .replace("{x}", String(x))
      .replace("{y}", String(y)),
  );
  if (!res.ok) throw Error("Map tile unavailable");
  return new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())));
}
export class StreetMap extends L.GridLayer {
  createTile(c: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement("canvas"),
      dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = 256 * dpr;
    const z = Math.min(c.z, 14),
      factor = 2 ** (c.z - z),
      x = Math.floor(c.x / factor),
      y = Math.floor(c.y / factor),
      key = [z, x, y].join("/");
    if (!cache.has(key)) {
      if (cache.size > 80) cache.delete(cache.keys().next().value!);
      cache.set(
        key,
        load(z, x, y).catch((e) => {
          cache.delete(key);
          throw e;
        }),
      );
    }
    cache
      .get(key)!
      .then((tile) => {
        const g = canvas.getContext("2d")!;
        g.scale(dpr, dpr);
        g.fillStyle = "#292b2a";
        g.fillRect(0, 0, 256, 256);
        const offsetX = (c.x % factor) * 256,
          offsetY = (c.y % factor) * 256,
          labels: {
            name: string;
            x: number;
            y: number;
            angle: number;
            level: number;
          }[] = [];
        for (const layer of [
          "landuse",
          "park",
          "landcover",
          "water",
          "building",
          "waterway",
          "transportation",
          "transportation_name",
          "place",
        ]) {
          const l = tile.layers[layer];
          if (!l) continue;
          for (let i = 0; i < l.length; i++) {
            const f = l.feature(i),
              props = f.properties,
              k = String(props.class),
              scale = (256 * factor) / f.extent;
            const road = layer === "transportation",
              path = k === "path" || k === "track";
            if (
              layer === "transportation_name" &&
              !["primary", "secondary", "trunk", "tertiary"].includes(k) &&
              c.z < 17
            )
              continue;
            if (
              layer === "place" &&
              !["city", "town", "suburb", "quarter", "village"].includes(k)
            )
              continue;
            if (layer === "place" && k === "city" && c.z > 12) continue;
            const [minX, minY, maxX, maxY] = f.bbox();
            if (
              maxX * scale < offsetX - 5 ||
              maxY * scale < offsetY - 5 ||
              minX * scale > offsetX + 261 ||
              minY * scale > offsetY + 261
            )
              continue;
            const lines = f.loadGeometry();
            if (layer === "place" || layer === "transportation_name") {
              const line = lines[0];
              if (!line?.length || !props.name) continue;
              const j = Math.floor(line.length / 2),
                p = line[j],
                q = line[Math.max(0, j - 1)];
              let a = Math.atan2(p.y - q.y, p.x - q.x);
              if (a > Math.PI / 2) a -= Math.PI;
              if (a < -Math.PI / 2) a += Math.PI;
              labels.push({
                name: String(props.name),
                x: p.x * scale - offsetX,
                y: p.y * scale - offsetY,
                angle: a,
                level: layer === "place" ? 1 : 0,
              });
              continue;
            }
            if (road && ["transit", "rail", "ferry"].includes(k)) continue;
            let fill = "",
              stroke = "",
              width = 1;
            if (layer === "landuse")
              fill = [
                "park",
                "grass",
                "pitch",
                "cemetery",
                "playground",
              ].includes(k)
                ? "#354238"
                : "#303130";
            if (layer === "park") fill = "#344238";
            if (layer === "landcover")
              fill =
                k === "wood"
                  ? "#3c4b3d"
                  : k === "grass"
                    ? "#39463b"
                    : k === "sand"
                      ? "#4c493c"
                      : "#394137";
            if (layer === "water") fill = "#2b4550";
            if (layer === "building") {
              fill = "#343635";
              stroke = "#3c3d3b";
              width = 0.5;
            }
            if (layer === "waterway") {
              stroke = "#345564";
              width = 1.4;
            }
            if (road) {
              stroke = path
                ? "#63705e"
                : k === "service"
                  ? "#484a46"
                  : ["primary", "secondary", "trunk", "motorway"].includes(k)
                    ? "#66645b"
                    : "#51524f";
              width =
                (path
                  ? 1.05
                  : k === "service"
                    ? 1.7
                    : ["primary", "secondary", "trunk", "motorway"].includes(k)
                      ? 4.5
                      : 2.7) * Math.min(2, Math.max(0.8, factor / 2));
              if (f.type === 3) {
                fill = stroke;
                stroke = "";
              }
            }
            g.beginPath();
            for (const line of lines) {
              line.forEach((p, j) => {
                const px = p.x * scale - offsetX,
                  py = p.y * scale - offsetY;
                if (j === 0) g.moveTo(px, py);
                else g.lineTo(px, py);
              });
              if (f.type === 3) g.closePath();
            }
            if (fill) {
              g.fillStyle = fill;
              g.fill("evenodd");
              if (layer === "landcover" && k === "wood" && c.z >= 14) {
                g.save();
                g.clip("evenodd");
                g.fillStyle = "#485746";
                for (let row = 0; row < 32; row++)
                  for (let col = 0; col < 32; col++) {
                    const seed = (row * 47 + col * 73) % 19;
                    g.fillRect(
                      col * 8 + (seed % 5),
                      row * 8 + (seed % 4),
                      2,
                      1.5,
                    );
                  }
                g.restore();
              }
            }
            if (stroke) {
              g.strokeStyle = stroke;
              g.lineWidth = width;
              g.lineCap = "round";
              g.lineJoin = "round";
              g.stroke();
            }
          }
        }
        const used: { x: number; y: number }[] = [];
        for (const l of labels.sort((a, b) => b.level - a.level)) {
          if (
            l.x < 16 ||
            l.x > 240 ||
            l.y < 10 ||
            l.y > 246 ||
            used.some(
              (p) => Math.abs(p.x - l.x) < 78 && Math.abs(p.y - l.y) < 36,
            )
          )
            continue;
          if (
            l.level &&
            c.z >= 14 &&
            x >= 8182 &&
            x <= 8186 &&
            y >= 5446 &&
            y <= 5450
          )
            continue;
          g.save();
          g.translate(l.x, l.y);
          g.rotate(l.angle);
          g.font = l.level ? "600 12px Arial" : "10px Arial";
          g.textAlign = "center";
          g.lineWidth = 3;
          g.strokeStyle = "#30322f";
          g.strokeText(l.name, 0, 0);
          g.fillStyle = l.level ? "#b9bab2" : "#a2a39a";
          g.fillText(l.name, 0, 0);
          g.restore();
          used.push(l);
        }
        done(undefined, canvas);
      })
      .catch(() => done(new Error("Map tiles unavailable"), canvas));
    return canvas;
  }
}
