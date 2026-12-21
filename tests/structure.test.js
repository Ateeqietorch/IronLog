import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { allocateSets, dayGaps, ISO_MAX } from "../engine/volume.js";
import { planDay, BLOCK_TESTS_PER_SESSION } from "../engine/brain.js";
import { resolveDirectives } from "../engine/directives.js";

const index = indexCatalog(CURATED);
const ex = (id) => index.byId.get(id);
const slot = (id, sets, lo, hi) => ({ name: ex(id).name, exerciseId: id, sets, repRange: [lo, hi], unilateral: false, programWeight: null });

test("isolation tops out at 4 sets an exercise, however many sets the muscle wants", () => {
  const a = allocateSets([{ ex: ex("leg-extension"), sets: 2 }], { quads: 10 }, { min: 2, max: 5 });
  assert.equal(a.sets[0], ISO_MAX + 1); // the muscle's only exercise that day gets one more
  const two = allocateSets([{ ex: ex("seated-leg-curl"), sets: 2 }, { ex: ex("lying-leg-curl"), sets: 2 }], { hamstrings: 20 }, { min: 2, max: 5, patternCap: 20 });
  assert.deepEqual(two.sets, [ISO_MAX, ISO_MAX]);
});

test("extra quad sets don't all go to isolation: the squat keeps at least a third", () => {
  const slots = [{ ex: ex("hack-squat"), sets: 2 }, { ex: ex("leg-extension"), sets: 2 }, { ex: ex("sissy-squat") ?? ex("leg-extension"), sets: 2 }];
  const a = allocateSets(slots.filter((s) => s.ex), { quads: 9 }, { min: 2, max: 5 });
  const comp = a.sets[0];
  const total = a.sets.reduce((t, n) => t + n, 0);
  assert.ok(comp / total >= 1 / 3 - 1e-9, JSON.stringify(a));
});

test("a legs day left with only extensions and curls is flagged", () => {
  const day = { key: "Legs", exercises: [slot("leg-extension", 3, 10, 15), slot("seated-leg-curl", 3, 10, 15)] };
  const gaps = dayGaps(day, index);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].muscle, "quads");
  assert.deepEqual(dayGaps({ exercises: [slot("hack-squat", 3, 6, 10), slot("leg-extension", 3, 10, 15)] }, index), []);
});

test("first week of a block: at most two test sets a session, the rest test later", () => {
  const day = { key: "Push", label: "Push", exercises: [slot("barbell-bench-press", 3, 6, 10), slot("incline-dumbbell-press", 3, 8, 12), slot("cable-lateral-raise", 3, 12, 20), slot("overhead-cable-triceps-extension", 3, 10, 15), slot("pec-deck", 2, 12, 15)] };
  const program = { days: [day] };
  // Five weekly sessions, then a new block starts today (week 1).
  const sets = [];
  for (let w = 0; w < 5; w++) {
    const date = new Date(Date.parse("2026-08-03T00:00:00Z") + w * 7 * 864e5).toISOString().slice(0, 10);
    for (const s of day.exercises) for (let k = 0; k < s.sets; k++) sets.push({ date, id: s.exerciseId, side: "both", setIndex: k, load: 60, reps: s.repRange[0] + 1, rir: null });
  }
  const plan = planDay({ day, program, date: "2026-09-07", sets, index, directives: resolveDirectives([{ kind: "new_block", from: "2026-09-07", at: "2026-09-07" }]) });
  assert.equal(plan.block.week, 1);
  const tests = plan.exercises.filter((it) => it.decision?.reason?.test);
  assert.ok(tests.length <= BLOCK_TESTS_PER_SESSION, tests.map((t) => t.ex.id).join(","));
  assert.ok(tests.length >= 1);
});
