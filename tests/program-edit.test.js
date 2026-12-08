import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { loadProgram, editProgram } from "../data/program.js";

const index = indexCatalog(CURATED);
const program = loadProgram(index, { exercises: null, dayLabels: {} }); // template
const ex = (id) => index.byId.get(id);
const dayOf = (storage, key) => loadProgram(index, storage).days.find((d) => d.key === key);

test("edits any day, not just today's: replace, add, remove, move, sets, reps", () => {
  const r = editProgram(program, null, [
    { action: "replace", day: "Legs", exercise: "Leg extension", toExercise: ex("sissy-squat") ?? ex("leg-press") },
    { action: "add", day: "legs", toExercise: ex("leg-press"), position: 0, sets: 3 },
    { action: "remove", day: "Pull", exercise: "hammer-curl" },
    { action: "move", day: "Push", exercise: "Pec deck", position: 0 },
    { action: "set_sets", day: "Upper", exercise: 0, sets: 4 },
    { action: "set_rep_range", day: "Lower", exercise: "hip-thrust", repRange: [10, 15] },
  ], index);
  assert.deepEqual(r.problems, []);
  assert.equal(r.applied.length, 6);
  const legs = dayOf(r.storage, "Legs");
  assert.equal(legs.exercises[0].exerciseId, "leg-press");
  assert.ok(!legs.exercises.some((e) => e.exerciseId === "leg-extension"));
  assert.ok(!dayOf(r.storage, "Pull").exercises.some((e) => e.exerciseId === "hammer-curl"));
  assert.equal(dayOf(r.storage, "Push").exercises[0].exerciseId, "pec-deck");
  assert.equal(dayOf(r.storage, "Upper").exercises[0].sets, 4);
  assert.deepEqual(dayOf(r.storage, "Lower").exercises.find((e) => e.exerciseId === "hip-thrust").repRange, [10, 15]);
});

test("a bad edit is reported and skipped; the good ones still apply", () => {
  const r = editProgram(program, null, [
    { action: "remove", day: "Arms", exercise: "curl" },
    { action: "remove", day: "Legs", exercise: "Zercher squat" },
    { action: "set_sets", day: "Legs", exercise: "hack squat", sets: 4 },
  ], index);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0], /No day "Arms"/);
  assert.equal(dayOf(r.storage, "Legs").exercises[0].sets, 4);
});
