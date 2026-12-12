import { provider } from "../../../lib/provider";
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const values = ["a", "b"].map((k) => p.get(k)?.split(",").map(Number));
  if (
    values.some(
      (v) =>
        !v ||
        v.length !== 2 ||
        !v.every(Number.isFinite) ||
        Math.abs(v[0]) > 90 ||
        Math.abs(v[1]) > 180,
    )
  )
    return Response.json({ error: "Invalid coordinates" }, { status: 400 });
  const coords = values.map((v) => [v![1], v![0]].join(",")).join(";");
  const url = new URL(
    (
      process.env.WALKING_ROUTE_URL ||
      "https://routing.openstreetmap.de/routed-foot/route/v1/driving"
    ).replace(/\/$/, "") +
      "/" +
      coords,
  );
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");
  try {
    const data = await provider(url, "walking");
    const line = data.routes?.[0]?.geometry?.coordinates;
    if (!line?.length) throw Error();
    return Response.json({
      line: line.map(([lng, lat]: number[]) => [lat, lng]),
    });
  } catch {
    return Response.json({ error: "No walking path found" }, { status: 503 });
  }
}
