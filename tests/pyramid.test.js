import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { planDay } from "../engine/brain.js";
import { resolveDirectives } from "../engine/directives.js";
import { pyramidReps } from "../engine/pyramid.js";
import { adjustPyramid } from "../ui/session.js";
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

test("isolation stays straight sets, and the Plan toggle turns pyramids off", () => {
  const sets = history(["2026-11-27"]);
  const p = planDay({ day: day(PUSH), program, date: "2026-12-04", sets, index, directives: resolveDirectives([]) });
  for (const it of p.exercises.filter((x) => x.ex.kClass === "isolation")) assert.notEqual(it.decision.lever, "pyramid", it.ex.name);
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
