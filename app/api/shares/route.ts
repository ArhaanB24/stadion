import { randomBytes } from "node:crypto";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import {
  maxJsonBytes,
  decodePayload,
  parseSnapshot,
  snapshot,
  validId,
} from "../../../lib/share";

const headers = { "Cache-Control": "private, no-store" };
function failure(status: number) {
  return Response.json(
    { error: "Route sharing unavailable" },
    { status, headers },
  );
}

// Bound anonymous requests per process. Use a distributed limit at the edge for production.
let resetAt = 0,
  writes = 0,
  reads = 0;
function limited(write: boolean) {
  if (Date.now() >= resetAt) {
    resetAt = Date.now() + 60000;
    writes = reads = 0;
  }
  return write ? ++writes > 30 : ++reads > 240;
}

const compress = promisify(gzip);

async function table(id: string, payload?: string) {
  const { SUPABASE_URL, SUPABASE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_KEY)
    throw Error("Missing sharing configuration");
  const url = new URL("/rest/v1/shared_routes", SUPABASE_URL);
  if (url.protocol !== "https:") throw Error("Invalid database URL");
  if (!payload) {
    url.searchParams.set("select", "payload");
    url.searchParams.set("id", "eq." + id);
    url.searchParams.set("limit", "1");
  }
  return fetch(url, {
    method: payload ? "POST" : "GET",
    headers: {
      apikey: SUPABASE_KEY,
      "Content-Type": "application/json",
      [payload ? "Content-Profile" : "Accept-Profile"]: "public",
      Prefer: "return=minimal",
    },
    body: payload ? JSON.stringify({ id, payload }) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (
    origin &&
    origin !== new URL(req.url).origin &&
    req.headers.get("sec-fetch-site") !== "same-origin"
  )
    return failure(403);
  if (
    req.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    !req.body
  )
    return failure(415);
  if (limited(true)) return failure(429);
  let body: string;
  try {
    const reader = req.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxJsonBytes) {
        await reader.cancel();
        return failure(413);
      }
      chunks.push(value);
    }
    // Validate untrusted geometry and discard all extra fields, including client IDs.
    body = JSON.stringify(
      snapshot(parseSnapshot(JSON.parse(await new Blob(chunks).text()))),
    );
    if (Buffer.byteLength(body) > maxJsonBytes) return failure(413);
  } catch {
    return failure(400);
  }
  const id = randomBytes(16).toString("base64url");
  try {
    const payload = "v1." + (await compress(body)).toString("base64url");
    const response = await table(id, payload);
    if (!response.ok) return failure(503);
    return Response.json({ id }, { status: 201, headers });
  } catch {
    return failure(503);
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id || !validId.test(id)) return failure(400);
  if (limited(false)) return failure(429);
  try {
    const response = await table(id);
    if (!response.ok) return failure(503);
    const rows = await response.json();
    if (!Array.isArray(rows)) return failure(503);
    if (!rows.length) return failure(404);
    const route = await decodePayload(rows[0].payload);
    return Response.json(snapshot(route), { headers });
  } catch {
    return failure(503);
  }
}
