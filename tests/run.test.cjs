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
test("gap and restore never bridge missing distance, manual pause excludes time", () => {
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
