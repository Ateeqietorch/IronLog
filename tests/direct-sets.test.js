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
