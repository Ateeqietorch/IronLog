import { test } from "node:test";
import assert from "node:assert/strict";
import { adjustFromPlan, planGap } from "../ui/session.js";
const EX = { id: "x", kClass: "isolation", loadType: "stack", equipment: "cable" };

const plan = { text: "", sets: [0, 1, 2].map((i) => ({ index: i, load: 100, reps: 10, rir: 2 })) };
const P = plan.sets[0];

test("within a rep of the plan: nothing changes", () => {
  assert.equal(adjustFromPlan(plan, { index: 0, load: 100, reps: 11, rir: null }, P, [8, 12], EX), plan);
  assert.equal(adjustFromPlan(plan, { index: 0, load: 100, reps: 9, rir: null }, P, [8, 12], EX), plan);
});

test("two over: one more rep on the rest, judged against today's plan", () => {
  const p = adjustFromPlan(plan, { index: 0, load: 100, reps: 12, rir: null }, P, [8, 12], EX);
  assert.deepEqual(p.sets.map((s) => s.reps), [10, 11, 11]);
  assert.match(p.text, /beat today's plan/);
});

test("a rating counts: same reps with 2 more left than planned is +2", () => {
  assert.equal(planGap({ reps: 10, rir: 4 }, P), 2);
  assert.equal(planGap({ reps: 10, rir: null }, P), 0);
});

test("two under: later sets match what you just got; under the range picks a lighter weight that fits it", () => {
  // Range 11–15: one fewer (9) would sit under it, so the weight has to change.
  const p1 = adjustFromPlan(plan, { index: 0, load: 100, reps: 8, rir: null }, P, [11, 15], EX);
  assert.ok(p1.sets.slice(1).every((s) => s.load < 100 && s.reps >= 11));
  const p2 = adjustFromPlan(plan, { index: 0, load: 100, reps: 8, rir: null }, P, [8, 12], EX);
  assert.deepEqual(p2.sets.map((s) => s.reps), [10, 8, 8]);
});
