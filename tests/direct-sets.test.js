import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { directSetsByWeek, weekOf, shiftWeek } from "../engine/volume.js";

const index = indexCatalog(CURATED);
const set = (date, id, setIndex, side = "both", rir = 2) => ({ date, id, side, setIndex, load: 100, reps: 10, rir });

test("weeks run Monday to Sunday", () => {
  assert.equal(weekOf("2026-12-07"), "2026-12-07"); // Monday
  assert.equal(weekOf("2026-12-13"), "2026-12-07"); // Sunday
  assert.equal(weekOf("2026-12-14"), "2026-12-14");
  assert.equal(shiftWeek("2026-12-07", -1), "2026-11-30");
});

test("direct sets count prime movers only, one per set, every working set", () => {
  const contrib = index.byId.get("barbell-bench-press").contributions;
  const direct = Object.keys(contrib).filter((m) => contrib[m] >= 1);
  const indirect = Object.keys(contrib).filter((m) => contrib[m] < 1);
  const sets = [
    set("2026-12-07", "barbell-bench-press", 0),
    set("2026-12-07", "barbell-bench-press", 1),
    set("2026-12-09", "barbell-bench-press", 0, "both", 6), // easy set still counts
    set("2026-12-14", "barbell-bench-press", 0),
  ];
  const w = directSetsByWeek(sets, index);
  for (const m of direct) assert.equal(w.get("2026-12-07")[m].sets, 3);
  for (const m of indirect) assert.equal(w.get("2026-12-07")[m], undefined);
  assert.equal(w.get("2026-12-14")[direct[0]].sets, 1);
  assert.equal(w.get("2026-12-07")[direct[0]].byExercise["barbell-bench-press"], 3);
});

test("left and right of a unilateral set count once", () => {
  const sets = [
    set("2026-12-08", "dumbbell-lateral-raise", 0, "L"), set("2026-12-08", "dumbbell-lateral-raise", 0, "R"),
    set("2026-12-08", "dumbbell-lateral-raise", 1, "L"), set("2026-12-08", "dumbbell-lateral-raise", 1, "R"),
    set("2026-12-08", "dumbbell-lateral-raise", 2, "L"), // right side skipped
  ];
  assert.equal(directSetsByWeek(sets, index).get("2026-12-07")["side-delts"].sets, 3);
});

import { directSetsBetween, rollingWeeks, growthStatus } from "../engine/volume.js";

test("progress counts a rolling 7 days, not the calendar week", () => {
  // Thursday Dec 10: last Friday's and Sunday's sets still count.
  const sets = [
    set("2026-12-04", "barbell-bench-press", 0), set("2026-12-04", "barbell-bench-press", 1),
    set("2026-12-06", "barbell-bench-press", 0),
    set("2026-12-08", "barbell-bench-press", 0),
    set("2026-12-03", "barbell-bench-press", 0), // 8 days ago: previous window
  ];
  const [now, before] = rollingWeeks(sets, index, "2026-12-10", 2);
  assert.equal(now.from, "2026-12-04");
  assert.equal(now.perMuscle.chest.sets, 4);
  assert.equal(before.perMuscle.chest.sets, 1);
});

test("indirect work is kept apart from direct sets", () => {
  const sets = [set("2026-12-08", "barbell-bench-press", 0), set("2026-12-08", "barbell-bench-press", 1)];
  const w = directSetsBetween(sets, index, "2026-12-08", "2026-12-08");
  const contrib = index.byId.get("barbell-bench-press").contributions;
  const ind = Object.keys(contrib).find((m) => contrib[m] < 1);
  assert.equal(w[ind].sets, 0);
  assert.equal(w[ind].indirect, Math.round(2 * contrib[ind] * 10) / 10);
});

test("growth status against the landmarks", () => {
  assert.deepEqual(growthStatus("chest", 6), { state: "below", min: 8, max: 22, need: 2 });
  assert.equal(growthStatus("chest", 12).state, "growing");
  assert.equal(growthStatus("chest", 30).state, "over");
  assert.equal(growthStatus("adductors", 4).state, "none");
});
