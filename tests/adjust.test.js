// Dec 21 2026 review: later sets are judged against today's plan only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustStraight, planFromTest, adjustPyramidSets } from "../engine/adjust.js";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
const ex = (id) => indexCatalog(CURATED).byId.get(id);
const P = (...x) => ({ text: "", sets: x.map(([load, reps, rir, o], index) => ({ index, load, reps, rir, ...o })) });
const run = (plan, id, load, reps, range = [8, 12], rir = null, f = adjustStraight) => (f === adjustPyramidSets
  ? f(plan, { index: 0, load, reps, rir }, plan.sets[0], ex(id), { bodyweight: 150 })
  : f(plan, { index: 0, load, reps, rir }, plan.sets[0], range, ex(id), { bodyweight: 150 })).sets.slice(1).map((s) => [s.load, s.reps]);

test("rope pushdown 42.5×8 against 40×8 never jumps to another station's weight", () => {
  for (const [w, r] of run(P([40, 8, 1], [40, 8, 1], [37.5, 9, 0]), "triceps-rope-pushdown", 42.5, 8)) { assert.ok(w >= 37.5 && w <= 42.5); assert.ok(r <= 10); }
});
test("beating the plan with more weight never makes a later set lighter than planned", () => {
  const plan = P([45, 10, 1], [45, 9, 1], [45, 9, 1]);
  for (const [w, r] of run(plan, "dumbbell-shoulder-press", 50, 10)) { assert.ok(w >= 45); assert.ok(r >= 8, `${w}×${r}`); }
});
test("Dec 16 incline press: 120×14 against 100×13 doesn't drop to 105×10", () => {
  for (const [w] of run(P([100, 13, 1], [100, 12, 1], [100, 11, 1]), "machine-incline-press", 120, 14)) assert.ok(w >= 120);
});
test("a later set never asks for more reps at the same weight", () => {
  const out = run(P([200, 10, 1], [205, 8, 1], [205, 7, 1]), "leg-extension", 205, 10);
  assert.ok(out[0][1] <= 10 && out[1][1] <= out[0][1]);
});
test("a test set drives the rest of the day from what it showed", () => {
  const out = run(P([100, 12, 1, { test: true }], [100, 9, 2], [100, 8, 2]), "machine-incline-press", 100, 18, [8, 12], 1, planFromTest);
  assert.ok(out.every(([w, r]) => w > 100 && r >= 8 && r <= 12));
});
const bench = () => P([180, 8, 2], [185, 6, 2], [200, 4, 1], [170, 8, 2, { backoff: true }]);
test("bench a rep short: one step down, not three", () => {
  assert.deepEqual(run(bench(), "barbell-bench-press", 180, 7, null, 0, adjustPyramidSets).map((x) => x[0]), [180, 195, 165]);
});
test("a rep short on dumbbells holds when the next pair down is a big jump", () => {
  const p = P([65, 8, 2], [65, 6, 2], [70, 4, 1]);
  assert.deepEqual(run(p, "incline-dumbbell-press", 65, 7, null, 0, adjustPyramidSets).map((x) => x[0]), [65, 70]);
});
test("a lighter set with the reps to match keeps the pyramid", () => {
  assert.deepEqual(run(bench(), "barbell-bench-press", 175, 9, null, null, adjustPyramidSets).map((x) => x[0]), [185, 200, 170]);
});
test("a big miss still brings the pyramid down", () => {
  assert.ok(run(bench(), "barbell-bench-press", 180, 4, null, 0, adjustPyramidSets)[1][0] <= 185);
});
import { assessSession } from "../engine/assess.js";
test("end-of-workout check compares tempo work with tempo work", () => {
  const index = indexCatalog(CURATED);
  const r = (date, day, w, reps) => ({ date, day, exercise: "Leg Extension", set: 1, weight: w, reps, rpe: "10", notes: "", sessionKey: date + day });
  const rows = [r("2026-12-15", "Legs B — Tempo", 200, 10), r("2026-12-18", "Legs A — Strength", 260, 8), r("2026-12-22", "Legs B — Tempo", 205, 10)];
  const session = { dayKey: "Legs B — Tempo", exercises: [{ ex: ex("leg-extension"), logged: [{ load: 205, reps: 10, rir: 0 }] }] };
  assert.equal(assessSession({ session, rows, index, date: "2026-12-22" }).strength[0].status, "up");
});
