const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
// Execute the same TypeScript engine used by the browser, without a bundled test runtime.
require.extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    file,
  );
const { empty, measure, makeSegment } = require("../lib/route.ts");
const {
  courseFor,
  startRun,
  trackFix,
  freshEvidence,
  at,
  confirmed,
  elapsed,
  pauseRun,
  resumeRun,
} = require("../lib/run.ts");
const origin = [19, 72],
  point = (x, y) => [
    19 + y / 111195,
    72 + x / (111195 * Math.cos((19 * Math.PI) / 180)),
  ];
function route(
  xy = [
    [0, 0],
    [105, 0],
    [105, 105],
    [0, 105],
  ],
  closed = true,
) {
  const points = xy.map(([x, y]) => point(x, y));
  return measure({
    ...empty(),
    closed,
    points,
    measuredLapMeters: closed ? 420 : undefined,
    segments: points
      .slice(0, closed ? points.length : -1)
      .map((p, i) => makeSegment(p, points[(i + 1) % points.length], "manual")),
  });
}
function sim(r = route(), target = 840, reverse = false) {
  const goal = { kind: "distance", value: target, reverse },
    c = courseFor(r, goal);
  let s = startRun(r, goal, 1000),
    memory = freshEvidence();
  return {
    c,
    get s() {
      return s;
    },
    set s(v) {
      s = v;
    },
    reset() {
      memory = freshEvidence();
    },
    fix(p, t, accuracy = 1) {
      const res = trackFix(s, c, memory, { p, t, accuracy });
      s = res.session;
      return res.message;
    },
    step(d, t) {
      return this.fix(at(c, d), t);
    },
  };
}
function runTo(end, speed, target = end) {
  const run = sim(route(), target);
  for (let d = 0; d < end; d += 3) run.step(d, 1000 + (1000 * d) / speed);
  run.step(end, 1000 + (1000 * end) / speed);
  return run;
}
test("two speeds confirm the same 840 m using the calibrated 420 m circuit", () => {
  for (const speed of [3, 6]) {
    const { s } = runTo(840, speed);
    assert.equal(s.state, "finished");
    assert.equal(confirmed(s), 840);
    assert(Math.abs(s.banked - 840000 / speed) < 10);
    assert(Math.abs(s.averagePace - 1000 / speed) < 0.02);
    assert.equal(s.lapSplits.length, 2);
  }
});
test("kilometre and partial-lap finish are ordered across repeated coordinates", () => {
  const run = runTo(5000, 4);
  assert.equal(run.s.state, "finished");
  assert.equal(run.s.kmSplits.length, 5);
  assert.equal(run.s.lapSplits.length, 11);
  const km = run.s.checks.find((c) => c.meters === 1000);
  assert(km.estimated);
  assert(Math.abs(km.elapsed - 250000) < 20);
  assert.deepEqual(at(run.c, 1000), at(run.c, 160));
  assert.deepEqual(at(run.c, 5000), at(run.c, 380));
  assert.equal(runTo(380, 4, 5000).s.state, "running");
});
test("reverse, stationary line jitter, inaccurate and old fixes earn no distance", () => {
  const r = sim();
  r.step(0, 1000);
  for (let i = 1; i <= 36; i++) r.step(420 - i, 1000 + i * 350);
  assert.equal(confirmed(r.s), 0);
  for (let i = 1; i < 40; i++)
    r.fix(point(i % 2 ? 1 : -1, 0), 20000 + i * 500, 4);
  r.step(75, 11000);
  r.step(100, 11000);
  r.fix(at(r.c, 150), 45000, 65);
  assert.equal(confirmed(r.s), 0);
});
test("nearby parallel lanes and a chord crossing an unmapped corner hold progress", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [100, 0],
        [100, 5],
        [0, 5],
      ],
      false,
    ),
    180,
  );
  for (let x = 0; x <= 60; x += 3) r.fix(point(x, 2), 1000 + x * 300, 5);
  assert.equal(confirmed(r.s), 0);
  const t = sim();
  t.step(0, 1000);
  t.step(104, 8000);
  assert.equal(confirmed(t.s), 0);
});
test("single fixes after a gap or restore never bridge missing distance, manual pause excludes time", () => {
  const r = runTo(60, 3, 840),
    last = confirmed(r.s);
  assert.equal(last, 50);
  r.step(120, 60000);
  assert.equal(confirmed(r.s), last);
  r.s = JSON.parse(JSON.stringify(r.s));
  r.reset();
  r.step(170, 70000);
  assert.equal(confirmed(r.s), last);
  assert.equal(elapsed(r.s, 70000), 69000);
  r.s = pauseRun(r.s, 71000);
  assert.equal(elapsed(r.s, 80000), 70000);
  r.s = resumeRun(r.s, 81000);
  r.reset();
  for (let d = 50; d <= 80; d += 3) r.step(d, 81000 + (d - 50) * 300);
  assert.equal(confirmed(r.s), 75);
  assert.equal(elapsed(r.s, 91000), 80000);
});
test("multiple gates on a verified straight and reverse course finish", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [110, 0],
      ],
      false,
    ),
    80,
    true,
  );
  r.step(0, 1000);
  r.step(55, 8000);
  assert.deepEqual(
    r.s.checks.map((c) => c.meters),
    [25, 50],
  );
  r.step(80, 12000);
  assert.equal(r.s.state, "finished");
});
test("snapshot is independent of saved geometry", () => {
  const original = route(),
    r = sim(original);
  original.points[0][0] = 0;
  original.measuredLapMeters = 999;
  assert.equal(r.s.route.points[0][0], origin[0]);
  assert.equal(r.s.lapMeters, 420);
});
test("crossing the same intersection holds ambiguous fixes and recovers in sequence", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [100, 0],
        [100, 60],
        [50, 60],
        [50, -60],
      ],
      false,
    ),
    90,
  );
  for (let d = 0; d <= 45; d += 5) r.step(d, 1000 + 200 * d);
  assert.match(r.step(50, 11000), /unconfirmed/);
  assert.equal(confirmed(r.s), 25);
  r.step(55, 12000);
  assert.equal(confirmed(r.s), 50);
  for (let d = 60; d <= 90; d += 5) r.step(d, 1000 + 200 * d);
  assert.equal(r.s.state, "finished");
});
test("a duplicate timestamp cannot cross a gate or add a lap", () => {
  const r = runTo(24, 3, 840);
  r.step(28, 9000);
  r.step(29, 8800);
  assert.equal(confirmed(r.s), 0);
  const near = runTo(402, 3, 840);
  near.reset();
  for (let i = 1; i <= 30; i++) near.fix(point(0, i % 2), 150000 + i * 400, 3);
  assert.equal(confirmed(near.s), 400);
});
test("a saved loop with an exit confirms the full circuit before its onward leg", () => {
  const r = route();
  const finish = point(-60, 0);
  r.loopSize = 4;
  r.points.push(finish);
  r.segments.push(makeSegment(r.points[0], finish, "manual"));
  const plan = { kind: "planned", value: 0, reverse: false };
  const c = courseFor(measure(r), plan);
  let s = startRun(r, plan, 1000);
  const evidence = freshEvidence();
  for (let d = 0; d < c.target; d += 2) {
    s = trackFix(s, c, evidence, {
      p: at(c, d),
      t: 1000 + d * 300,
      accuracy: 1,
    }).session;
  }
  s = trackFix(s, c, evidence, {
    p: finish,
    t: 1000 + c.target * 300,
    accuracy: 1,
  }).session;
  assert.equal(s.state, "finished");
  assert.equal(s.lapSplits.length, 1);
  assert.equal(confirmed(s), c.target);
});

const { confirmedTrace, photoSize } = require("../lib/run-card.ts");
test("run cards exclude unconfirmed legs and collapse repeated laps", () => {
  assert.equal(confirmedTrace(sim().s), null);
  const partial = runTo(53, 4, 840);
  assert.deepEqual(confirmedTrace(partial.s).lines, [
    [origin, at(partial.c, 50)],
  ]);
  const lastLap = runTo(5000, 4);
  assert.deepEqual(confirmedTrace(lastLap.s).finish, at(lastLap.c, 380));
  const full = runTo(840, 4);
  assert.equal(confirmedTrace(full.s).lines.flat().length, 5);
});
test("photo crops fill the whole export without distorting the photo", () => {
  const landscape = { naturalWidth: 2400, naturalHeight: 1200 };
  const portrait = { naturalWidth: 600, naturalHeight: 1200 };
  assert.deepEqual(photoSize(landscape, 1920, 1), {
    width: 3840,
    height: 1920,
  });
  assert.deepEqual(photoSize(portrait, 1080, 2), { width: 2160, height: 4320 });
});

const { announcement } = require("../lib/run-voice.ts");
function spokenRun(target) {
  const run = sim(route(), target);
  const spoken = [];
  for (let d = 0; d <= target; d += 2) {
    const before = run.s;
    run.step(d, 1000 + 250 * d);
    const text = announcement(before, run.s);
    if (text) spoken.push([confirmed(run.s), text]);
  }
  return spoken;
}
test("voice combines concurrent split and reminder and stays silent at laps", () => {
  assert.deepEqual(spokenRun(1500), [
    [
      1000,
      "1 kilometer complete. Last kilometer in 4 minutes 10 seconds. 500 meters remaining.",
    ],
    [1400, "100 meters remaining."],
    [1500, "Run complete. 1 kilometer 500 meters in 6 minutes 15 seconds."],
  ]);
});
test("finish includes the final split once, with no replay after restore", () => {
  const run = runTo(2000, 4);
  const before = {
    ...run.s,
    state: "running",
    checks: run.s.checks.slice(0, -1),
  };
  assert.equal(
    announcement(before, run.s),
    "Run complete. 2 kilometers in 8 minutes 20 seconds. Last kilometer in 4 minutes 10 seconds.",
  );
  assert.equal(announcement(run.s, structuredClone(run.s)), "");
  assert.equal(
    announcement(before, resumeRun(pauseRun(before, 10000), 15000)),
    "",
  );
});
test("non-round goals have exact remaining gates, short runs skip early reminders", () => {
  assert.deepEqual(
    spokenRun(840).map(([d]) => d),
    [340, 740, 840],
  );
  assert.deepEqual(spokenRun(102), [
    [102, "Run complete. 102 meters in 26 seconds."],
  ]);
});

test("lap correction preserves the exit and measured distance across sharing", async () => {
  const { trimLapOvershoot, distances } = require("../lib/route.ts");
  const { shareLink, readShare } = require("../lib/share.ts");
  const { playbackPath } = require("../lib/playback.ts");
  const original = route([
    [0, 0],
    [0, 60],
    [80, 60],
    [80, -60],
    [0, -60],
    [0, 60],
  ]);
  original.measuredLapMeters = undefined;
  original.loopSize = 6;
  original.laps = 4;
  original.points.push(point(0, 60));
  original.segments.push(makeSegment(origin, point(0, 60), "manual"));
  const trimmed = trimLapOvershoot(measure(original));
  assert.equal(trimmed.loopSize, 5);
  assert.equal(trimmed.segments.at(-1), original.segments.at(-1));
  assert.equal(Math.round(distances(trimmed).lap), 400);
  assert.equal(trimLapOvershoot(trimmed), null);
  const copy = measure({ ...trimmed, measuredLapMeters: 443 });
  global.location = { pathname: "/", origin: "http://localhost" };
  try {
    const shared = await readShare(new URL(await shareLink(copy)).hash);
    assert.equal(Math.round(shared.distance), 1832);
    assert.equal(playbackPath(shared).loop.distance, 443);
    assert.equal(
      courseFor(shared, { kind: "planned", reverse: false }).loopEnd,
      1772,
    );
  } finally {
    delete global.location;
  }
});
test("a corner before a gate and an exact return street allow ordered progress", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [23, 0],
        [23, 60],
        [83, 60],
        [83, 120],
        [23, 120],
        [23, 60],
        [23, 0],
        [23, -50],
      ],
      false,
    ),
    420,
  );
  for (let d = 0; d <= 420; d += 2) r.step(d, 1000 + d * 250);
  assert.equal(confirmed(r.s), 420);
});

test("short link uploads one route snapshot and reopening only reads it", async (t) => {
  const { createShortLink, readShare } = require("../lib/share.ts");
  const { POST, GET } = require("../app/api/shares/route.ts");
  const saved = route();
  const old = { ...process.env };
  const base = "http://localhost";
  const previous = global.location;
  const calls = [];
  let stored;
  t.after(() => {
    global.location = previous;
    for (const key of [
      "SUPABASE_KEY",
      "SUPABASE_URL",
      "NEXT_PUBLIC_SHARE_URL",
    ]) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  global.location = { origin: base };
  delete process.env.NEXT_PUBLIC_SHARE_URL;
  process.env.SUPABASE_KEY = "test-only";
  process.env.SUPABASE_URL = "https://project.example";
  t.mock.method(global, "fetch", async (url, options) => {
    if (String(url).startsWith("/api/")) {
      const req = new Request(new URL(url, base), options);
      return req.method === "POST" ? POST(req) : GET(req);
    }
    assert.equal(url.origin, process.env.SUPABASE_URL);
    assert.equal(options.headers.apikey, "test-only");
    assert.equal(url.pathname, "/rest/v1/shared_routes");
    const profile =
      options.method === "POST" ? "Content-Profile" : "Accept-Profile";
    assert.equal(options.headers[profile], "public");
    calls.push(options.method);
    if (options.method === "POST") {
      stored = JSON.parse(options.body);
      return Response.json({});
    }
    assert.equal(url.searchParams.get("id"), "eq." + stored.id);
    assert.equal(url.searchParams.get("select"), "payload");
    return Response.json([{ payload: stored.payload }]);
  });
  const link = new URL(await createShortLink(saved));
  assert.match(link.hash, /^#r=[\w-]{22}$/);
  assert.deepEqual(calls, ["POST"]);
  assert.equal(stored.id, link.hash.slice(3));
  assert.deepEqual(Object.keys(stored).sort(), ["id", "payload"]);
  assert.match(stored.payload, /^v1\.[\w-]+$/);
  const legacy = await readShare("#route=" + stored.payload);
  assert.deepEqual(legacy.points, saved.points);
  assert.equal(stored.edited, undefined);
  const copy = await readShare(link.hash);
  assert.deepEqual(copy.points, saved.points);
  assert.equal(copy.measuredLapMeters, 420);
  assert.notEqual(copy.id, saved.id);
  await assert.rejects(readShare("#r=bad"));
  assert.deepEqual(calls, ["POST", "GET"]);
});

test("invalid share payloads are rejected before storage", async () => {
  const { POST, GET } = require("../app/api/shares/route.ts");
  const endpoint = "https://example.org/api/shares";
  const post = (data) =>
    POST(
      new Request(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    );
  assert.equal((await post({ name: "Incomplete" })).status, 400);
  assert.equal((await post("x".repeat(2000001))).status, 413);
  assert.equal((await GET(new Request(endpoint + "?id=bad"))).status, 400);
});

test("forward recovery on lap three, including after a reload, fills ordered gates", () => {
  const r = runTo(840, 3, 2100);
  r.reset();
  r.step(981, 328000);
  assert.equal(confirmed(r.s), 840);
  r.step(987, 330000);
  assert.equal(confirmed(r.s), 987); // 2.35
  assert.equal(r.s.checks.filter((c) => c.lap).length, 2);
  assert(r.s.checks.at(-1).recovered);
  for (let d = 990; d <= 1029; d += 3) r.step(d, 1000 + (d * 1000) / 3);
  assert.equal(confirmed(r.s), 1025);
  assert.equal(r.s.checks.filter((c) => c.km).length, 1);
  r.step(1317, 440000);
  r.step(1323, 442000);
  assert.equal(confirmed(r.s), 1323); // 2.45 -> 3.15
  assert.equal(r.s.checks.filter((c) => c.lap).length, 3);
  const lap = r.s.checks.find((c) => c.meters === 1260);
  assert(lap.recovered && lap.estimated);
  assert(Math.abs(lap.elapsed - 420000) < 5);
  for (let i = 1; i < r.s.checks.length; i++) {
    assert(r.s.checks[i].time > r.s.checks[i - 1].time);
    assert(r.s.checks[i].meters > r.s.checks[i - 1].meters);
  }
});

test("even a very long interruption only wraps once and a single ping never suffices", () => {
  const r = runTo(1029, 3, 4200);
  r.step(1317, 3600000);
  r.step(1323, 3600000);
  r.step(1324, 3599999);
  assert.equal(confirmed(r.s), 1025);
  r.step(1323, 3602000);
  assert.equal(confirmed(r.s), 1323);
});

test("short outage, reverse movement and reconnect jitter cannot manufacture a lap", () => {
  const r = runTo(1029, 3, 2100);
  r.fix(at(r.c, 1050), 345000, 50);
  r.step(1317, 348000);
  r.step(1323, 350000);
  assert.equal(confirmed(r.s), 1025);
  r.step(1323, 445000);
  r.step(1317, 447000);
  r.step(1310, 449000);
  assert.equal(confirmed(r.s), 1025);
  for (let i = 0; i < 12; i++)
    r.fix(at(r.c, 1025 + (i % 2)), 550000 + i * 500, 4);
  assert.equal(confirmed(r.s), 1025);
});

test("missed finish on a loop is timed between reliable positions and flagged", () => {
  const r = runTo(690, 3, 840);
  r.step(870, 291000);
  assert.equal(r.s.state, "running");
  r.step(876, 293000);
  assert.equal(r.s.state, "finished");
  assert.equal(confirmed(r.s), 840);
  assert.equal(r.s.lapSplits.length, 2);
  assert(r.s.lapSplits[1].estimated);
  assert(Math.abs(r.s.banked - 280000) < 5);
});

test("open course recovery can interpolate a 100 m finish after a short aligned run-out", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [100, 0],
      ],
      false,
    ),
    100,
  );
  for (let d = 0; d <= 60; d += 3) r.step(d, 1000 + (d * 1000) / 3);
  r.fix(point(120, 0), 41000);
  r.fix(point(126, 0), 43000);
  assert.equal(r.s.state, "finished");
  assert(Math.abs(r.s.banked - 100000 / 3) < 5);
  assert(r.s.checks.at(-1).recovered);
});

test("an ambiguous reconnect holds until GPS resolves the forward branch", () => {
  const r = sim(
    route(
      [
        [0, 0],
        [100, 0],
        [100, 60],
        [50, 60],
        [50, -60],
      ],
      false,
    ),
    310,
  );
  for (let d = 0; d <= 30; d += 3) r.step(d, 1000 + (d * 1000) / 3);
  r.step(269, 91000);
  r.step(271, 92500);
  assert.equal(confirmed(r.s), 25);
  r.step(278, 94000);
  r.step(284, 96000);
  assert.equal(confirmed(r.s), 284);
});

test("recovery across the last lap includes the exit once and preserves the kilometre split", () => {
  const saved = route();
  saved.loopSize = 4;
  saved.laps = 2;
  saved.points.push(point(-220, 0));
  saved.segments.push(
    makeSegment(saved.points[0], saved.points.at(-1), "manual"),
  );
  const plan = measure(saved),
    goal = { kind: "planned", value: 0, reverse: false };
  const c = courseFor(plan, goal),
    memory = freshEvidence();
  let s = startRun(plan, goal, 1000);
  function step(d) {
    s = trackFix(s, c, memory, {
      p: at(c, d),
      t: 1000 + (d * 1000) / 3,
      accuracy: 1,
    }).session;
  }
  for (let d = 0; d <= 750; d += 3) step(d);
  const before = s;
  step(1010);
  step(1016);
  assert.equal(confirmed(s), 1016);
  assert.equal(s.checks.filter((check) => check.lap).length, 2);
  assert(s.checks.find((check) => check.km).recovered);
  assert.match(announcement(before, s), /GPS reconnected/);
  for (let d = 1019; d < c.target; d += 3) step(d);
  step(c.target);
  assert.equal(s.state, "finished");
  assert.equal(s.lapSplits.length, 2);
  assert.equal(s.kmSplits.length, 1);
  assert(s.kmSplits[0].estimated);
});

test("recovery on a reverse circuit holds for poor accuracy and never counts paused time", () => {
  const r = sim(route(), 1260, true);
  for (let d = 0; d <= 300; d += 3) r.step(d, 1000 + (d * 1000) / 3);
  r.s = pauseRun(r.s, 102000);
  r.s = resumeRun(r.s, 202000);
  r.reset();
  r.step(300, 202000);
  r.fix(at(r.c, 450), 252000, 40);
  r.step(456, 254000);
  assert.equal(confirmed(r.s), 300);
  r.step(462, 256000);
  assert.equal(confirmed(r.s), 462);
  const lap = r.s.checks.find((check) => check.lap);
  assert(lap.estimated);
  assert(Math.abs(lap.elapsed - 141000) < 10);
});
