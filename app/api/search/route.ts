import { provider } from "../../../lib/provider";
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams,
    q = p.get("q")?.trim();
  if (!q || q.length > 160) return Response.json({ results: [] });
  const url = new URL(
    process.env.PLACE_SEARCH_URL || "https://photon.komoot.io/api/",
  );
  url.searchParams.set("q", q);
  url.searchParams.set("limit", "5");
  for (const k of ["lat", "lon"])
    if (p.has(k) && Number.isFinite(Number(p.get(k))))
      url.searchParams.set(k, p.get(k)!);
  try {
    const data = await provider(url, "places");
    return Response.json({
      results: data.features.map(
        (f: {
          properties: Record<string, string>;
          geometry: { coordinates: number[] };
        }) => ({
          name: [
            f.properties.name || f.properties.street,
            f.properties.city,
            f.properties.country,
          ]
            .filter(Boolean)
            .join(", "),
          point: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
        }),
      ),
    });
  } catch {
    return Response.json(
      { error: "Place search is unavailable. Try again." },
      { status: 503 },
    );
  }
}
