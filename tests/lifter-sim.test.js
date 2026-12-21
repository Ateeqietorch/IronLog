// Regression: a simulated lifter follows the plans for 18 weeks (three
// blocks with deloads) in rep-target mode. The plans must never ask for
// more than the lifter can really do at the planned effort (allowing one rep
// of slack), must not jump the weight two sessions running, and must still
// progress the weight over time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { simulateLifter, describe } from "./helpers/lifter-sim.js";

const index = indexCatalog(CURATED);
const CASES = [
  // id, true 1RM, weekly gain, lifter's real reps-per-% (null = engine default)
  ["barbell-bench-press", 225, 0.005, null],
  ["incline-dumbbell-press", 160, 0.005, null],
  ["hack-squat", 400, 0.006, 28],
  ["romanian-deadlift", 300, 0.006, 40],
  ["leg-extension", 200, 0.008, null],
  ["cable-lateral-raise", 60, 0.004, null],
  ["lat-pulldown", 220, 0.005, 30],
];

for (const [id, start, gainPerWeek, trueK] of CASES) {
  test(`simulated lifter on ${id}: no overshoot, no back-to-back jumps, still progresses`, () => {
    const ex = index.byId.get(id);
    assert.ok(ex, id);
    const weeks = simulateLifter({ ex, start, gainPerWeek, trueK });
    const log = describe(weeks);
    for (const w of weeks) {
      w.plan.forEach((s, i) => {
        // Reps left the lifter really had vs. what the plan said to leave.
        // Test sets are taken to about 1 left on purpose.
        const want = s.test ? Math.min(1, s.rir) : s.rir;
        assert.ok(w.realLeft[i] >= want - 1, `week ${w.week} set ${i + 1}: planned ${s.reps} at ${s.rir} left, really ${w.realLeft[i]} left\n${log}`);
        assert.ok(w.realLeft[i] >= 0, `week ${w.week} set ${i + 1} asks for reps past failure\n${log}`);
      });
    }
    for (let i = 1; i < weeks.length; i++) {
      assert.ok(!(weeks[i].lever === "add-load" && weeks[i - 1].lever === "add-load"), `weight jumped in weeks ${weeks[i - 1].week} and ${weeks[i].week}\n${log}`);
    }
    // Deload weeks are lighter on purpose, so compare the build weeks.
    const build = weeks.filter((w) => !w.deload);
    const first = build[0].plan[0].load, lastLoad = build[build.length - 1].plan[0].load;
    assert.ok(lastLoad > first, `no weight progress in 18 weeks (${first} → ${lastLoad})\n${log}`);
  });
}
