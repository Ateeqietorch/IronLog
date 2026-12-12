import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { planDay } from "../engine/brain.js";
import { resolveDirectives } from "../engine/directives.js";
import { pyramidReps } from "../engine/pyramid.js";
import { adjustPyramid } from "../ui/session.js";
import { ladderFor as ladderOf } from "../engine/prescribe.js";
import { loadProgram } from "../data/program.js";
import { PROGRAM_SEED } from "../data/seed-program.js";

const index = indexCatalog(CURATED);
const program = loadProgram(index, { exercises: PROGRAM_SEED.exercises, dayLabels: PROGRAM_SEED.dayLabels });
const day = (k) => program.days.find((d) => d.key === k);
const PUSH = "Push A — Strength";

// One strength-day pyramid a week on every exercise of the day.
function history(dates, sets = [[135, 8], [155, 6], [175, 4], [145, 8]]) {
  const out = [];
  for (const date of dates) for (const s of day(PUSH).exercises) sets.forEach(([load, reps], k) => out.push({ date, id: s.exerciseId, side: "both", setIndex: k, load, reps, rir: null, day: PUSH }));
  return out;
}
const bench = (plan) => plan.exercises.find((it) => it.ex.id === "barbell-bench-press");
const loads = (it) => it.decision.sets.map((x) => x.load);
const reps = (it) => it.decision.sets.map((x) => x.reps);

test("strength-day compounds pyramid by default: reps drop as the weight climbs, then a back-off", () => {
  const sets = history(["2026-11-20", "2026-11-27"]);
  const p = planDay({ day: day(PUSH), program, date: "2026-12-04", sets, index, directives: resolveDirectives([]) });
  const b = bench(p);
  assert.equal(b.decision.lever, "pyramid");
  assert.deepEqual(reps(b), pyramidReps(b.decision.sets.length));
  const l = loads(b);
  const top = reps(b).indexOf(Math.min(...reps(b)));
  for (let i = 1; i <= top; i++) assert.ok(l[i] >= l[i - 1], `weight climbs: ${l}`);
  if (l.length > top + 1) assert.ok(l[top + 1] < l[top], `back-off is lighter: ${l}`);
  assert.equal(b.decision.sets[top].rir, 1);
});

test("hitting the pyramid moves the weights up; missing it brings them down", () => {
  const dir = resolveDirectives([]);
  const hit = bench(planDay({ day: day(PUSH), program, date: "2026-12-04", sets: history(["2026-11-27"]), index, directives: dir }));
  const missed = bench(planDay({ day: day(PUSH), program, date: "2026-12-04", sets: history(["2026-11-27"], [[135, 6], [155, 4], [175, 2], [145, 6]]), index, directives: dir }));
  const top = (it) => Math.max(...loads(it));
  assert.ok(top(hit) >= 175, `after a full pyramid the top set holds or goes up (${top(hit)})`);
  assert.ok(top(missed) < 175, `after missing, the top set comes down (${top(missed)})`);
});

test("isolation pyramids too (10, 8, 6, back-off 10), and the Plan toggle turns pyramids off", () => {
  const sets = history(["2026-11-27"]);
  const p = planDay({ day: day(PUSH), program, date: "2026-12-04", sets, index, directives: resolveDirectives([]) });
  for (const it of p.exercises.filter((x) => x.ex.kClass === "isolation" && x.decision.sets?.length)) {
    assert.equal(it.decision.lever, "pyramid", it.ex.name);
    assert.deepEqual(reps(it), pyramidReps(it.decision.sets.length, it.ex));
  }
  const off = planDay({ day: day(PUSH), program, date: "2026-12-04", sets, index, directives: resolveDirectives([{ id: "d1", kind: "technique", block: ["pyramid"], at: "2026-12-01" }]) });
  assert.notEqual(bench(off).decision.lever, "pyramid");
});

test("tempo days don't pyramid", () => {
  const t = planDay({ day: day("Push B — Tempo"), program, date: "2026-12-04", sets: history(["2026-11-27"]), index, directives: resolveDirectives([]) });
  for (const it of t.exercises) assert.notEqual(it.decision.lever, "pyramid");
});

test("during the workout a missed set lowers the rest of the pyramid but keeps its reps", () => {
  const ex = index.byId.get("barbell-bench-press");
  const plan = { reason: { pyramid: true }, sets: [{ index: 0, load: 135, reps: 8, rir: 2 }, { index: 1, load: 155, reps: 6, rir: 2 }, { index: 2, load: 175, reps: 4, rir: 1 }, { index: 3, load: 145, reps: 8, rir: 2 }] };
  const down = adjustPyramid(plan, { index: 1, load: 155, reps: 3 }, plan.sets[1], ex);
  assert.ok(down.sets[2].load < 175 && down.sets[3].load < 145);
  assert.deepEqual(down.sets.map((s) => s.reps), [8, 6, 4, 8]);
  const same = adjustPyramid(plan, { index: 1, load: 155, reps: 7 }, plan.sets[1], ex);
  assert.equal(same, plan, "within a rep: nothing changes");
});

test("set 1 is never planned under the rep range: a lighter weight that fits instead", async () => {
  const { decide, exerciseHistory } = await import("../engine/progress.js");
  const ex = index.byId.get("lying-leg-curl");
  const rows = [[110, 8, 0], [110, 8, 0], [110, 8, 0], [110, 10, 2], [130, 7, 2]].map(([load, reps, rir], k) => ({ date: "2026-12-04", id: ex.id, side: "both", setIndex: k, load, reps, rir }));
  const d = decide({ ex, history: exerciseHistory(rows, ex.id), repRange: [8, 12], rir: 2, sets: 4, date: "2026-12-11" });
  assert.ok(d.sets[0].reps >= 7, `set 1 fits the range: ${d.sets.map((x) => `${x.load}x${x.reps}`)}`);
});

test("a session noted as tempo / eccentric is tempo context, not read as normal sets", async () => {
  const { normalizeRows } = await import("../engine/replay.js");
  const { sets } = normalizeRows([
    { date: "2026-12-04", day: "Legs B", exercise: "Lying leg curl", set: 1, weight: 110, reps: 8, notes: "Did 3 sets at an eccentric tempo of 4" },
    { date: "2026-12-04", day: "Legs B", exercise: "Lying leg curl", set: 2, weight: 110, reps: 8 },
    { date: "2026-11-25", day: "Legs", exercise: "Lying leg curl", set: 1, weight: 110, reps: 11 },
  ], index);
  assert.ok(sets.filter((s) => s.date === "2026-12-04").every((s) => s.tempo));
  assert.ok(!sets.find((s) => s.date === "2026-11-25").tempo);
});

// Standing checks on every strength day, from history logged before the
// strength/tempo split (higher reps, no labels): compounds pyramid, every
// other set sits inside the strength range, and nothing plans set 1 under it.
test("every strength day: every loadable lift pyramids; anything else stays inside the strength range", () => {
  const sets = [];
  for (const d of program.days) for (const s of d.exercises) for (const date of ["2026-11-13", "2026-11-20", "2026-11-27"]) {
    [[100, 12], [100, 11], [100, 10]].forEach(([load, reps], k) => sets.push({ date, id: s.exerciseId, side: "both", setIndex: k, load, reps, rir: null, day: "Day" }));
  }
  for (const d of program.days.filter((x) => /Strength/.test(x.key))) {
    const p = planDay({ day: d, program, date: "2026-12-04", sets, index, directives: resolveDirectives([]) });
    for (const it of p.exercises) {
      const xs = it.decision.sets ?? [];
      if (!xs.length) continue;
      if (["plates", "stack", "dumbbell-pair", "dumbbell-single"].includes(it.ex.loadType)) { assert.equal(it.decision.lever, "pyramid", `${d.key} / ${it.ex.name}`); const l = xs.map((x) => x.load), r = xs.map((x) => x.reps), t = r.indexOf(Math.min(...r)); for (let i = 1; i <= t; i++) assert.ok(l[i] >= l[i - 1]); continue; }
      const [lo, hi] = it.repRange;
      for (const x of xs) assert.ok(x.reps >= lo - 1 && x.reps <= hi, `${d.key} / ${it.ex.name}: ${x.load}x${x.reps} outside ${lo}-${hi}`);
      assert.ok(xs[0].reps <= Math.round(lo + (hi - lo) / 3) + 1, `${d.key} / ${it.ex.name}: strength day should go heavier, got ${xs.map((x) => `${x.load}x${x.reps}`)}`);
    }
  }
});

test("leg extension: pin stack to 250, then the dial adds 5 or 10; never planned above 260", () => {
  const ex = index.byId.get("leg-extension");
  const lad = ladderOf(ex);
  assert.equal(Math.max(...lad), 260);
  assert.ok(lad.includes(250) && lad.includes(255) && !lad.includes(265));
  const sets = [[250, 12], [250, 11]].map(([load, r], k) => ({ date: "2026-12-04", id: ex.id, side: "both", setIndex: k, load, reps: r, rir: null, day: "Legs" }));
  const it = planDay({ day: day("Legs A — Strength"), program, date: "2026-12-11", sets, index, directives: resolveDirectives([]) }).exercises.find((e) => e.ex.id === ex.id);
  assert.ok(it.decision.sets.every((x) => x.load <= 260));
});

test("new leg days: legs top sets stop at 2 left; the adductor stays light rehab (12-20, no pyramid) even with a general isolation range", async () => {
  const { PROGRAM_PATCHES } = await import("../data/seed-program.js");
  const prog = loadProgram(index, { exercises: { ...PROGRAM_SEED.exercises, ...PROGRAM_PATCHES[0].days }, dayLabels: PROGRAM_SEED.dayLabels });
  const legs = prog.days.find((d) => d.key === "Legs A — Strength");
  for (const e of legs.exercises) assert.ok(e.exerciseId, `${e.name} is in the catalog`);
  const sets = [];
  for (const e of legs.exercises) [[100, 12], [100, 11], [100, 10]].forEach(([load, r], k) => sets.push({ date: "2026-12-11", id: e.exerciseId, side: "both", setIndex: k, load, reps: r, rir: null, day: "Legs A — Strength" }));
  const dir = resolveDirectives([{ id: "a", kind: "rep_range", range: [8, 12], scope: "isolation", at: "2026-11-25" }]);
  const p = planDay({ day: legs, program: prog, date: "2026-12-19", sets, index, directives: dir });
  const add = p.exercises.find((it) => it.ex.pattern === "hip-adduction");
  assert.deepEqual(add.repRange, [12, 20]);
  assert.notEqual(add.decision.lever, "pyramid");
  const curl = p.exercises.find((it) => it.ex.id === "lying-leg-curl");
  assert.equal(curl.decision.lever, "pyramid");
  assert.ok(curl.decision.sets.every((x) => x.rir >= 2), "no leg set planned closer than 2 left");
});
