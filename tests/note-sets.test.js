import { test } from "node:test";
import assert from "node:assert/strict";
import { parseNoteSets, noteSetsPending, logFromNote, isDone, toRows, setExerciseNote } from "../ui/session.js";

const flat = (t) => parseNoteSets(t).map((x) => `${x.load}x${x.reps}`);

test("today's RDL note", () => {
  assert.deepEqual(flat("Did like 3 sets of 110x8 at an eccentric tempo of 4. Then did 1 set of 110x10 at controlled but no conscious tempo. Then 1 set of 130x7"),
    ["110x8", "110x8", "110x8", "110x10", "130x7"]);
});

test("earlier note: stretches don't count, the working set does", () => {
  assert.deepEqual(flat("I did like 4 sets of mostly stretches but worked up to 60x10 for one set."), ["60x10"]);
});

test("other ways of writing it", () => {
  assert.deepEqual(flat("135x8 for 3 sets"), ["135x8", "135x8", "135x8"]);
  assert.deepEqual(flat("two sets of 50 x 12, then 60×10"), ["50x12", "50x12", "60x10"]);
  assert.deepEqual(flat("3x10 at 45"), ["45x10", "45x10", "45x10"]);
  assert.deepEqual(flat("8 reps at 100 then 100x6"), ["100x8", "100x6"]);
  assert.deepEqual(flat("22.5x12, 25lb x 10"), ["22.5x12", "25x10"]);
  assert.deepEqual(flat("knee felt off, tempo 3-1-1-0"), []);
});

const mk = (note) => ({
  date: "2026-12-04", dayKey: "legs", sessionKey: "k", cur: 0, weekInfo: {},
  exercises: [{ i: 0, name: "Romanian deadlift", ex: null, mode: "manual", sets: 4, logged: [], userNote: note, slot: { sets: 4, repRange: [10, 12] },
    plan: { sets: [0, 1, 2, 3].map((i) => ({ index: i, load: 110, reps: 12, rir: 2, last: i === 3 })) } },
  { i: 1, name: "Glute machine", ex: null, mode: "manual", sets: 3, logged: [], slot: { sets: 3, repRange: [10, 12] }, plan: null }],
});

test("logging from the note: exact sets, exercise done, rows saved with the note", () => {
  const s0 = mk("3 sets of 110x8, then 130x7");
  const sets = noteSetsPending(s0.exercises[0]);
  const s = logFromNote(s0, 0, sets);
  const e = s.exercises[0];
  assert.equal(e.sets, 4);
  assert.ok(isDone(e));
  assert.equal(s.cur, 1);
  assert.deepEqual(e.logged.map((l) => [l.load, l.reps, l.rir]), [[110, 8, 0], [110, 8, 0], [110, 8, 0], [130, 7, null]]);
  assert.equal(noteSetsPending(e), null);
  const rows = toRows(s);
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r[8] === ""), "nothing was rated, so no RPE");
  assert.match(String(rows[0][6]), /110x8/);
});

test("editing the note after logging offers the new sets", () => {
  let s = logFromNote(mk("110x8"), 0, [{ load: 110, reps: 8 }]);
  s = setExerciseNote(s, 0, "110x8, 110x9");
  assert.equal(noteSetsPending(s.exercises[0]).length, 2);
});

test("sets-for-reps wording, per side, and a swap to another exercise", async () => {
  const { parseNoteSwap } = await import("../ui/session.js");
  const note = "Instead of this did a seated decline press for four sets for 10 reps at 115 each side four times";
  const sets = parseNoteSets(note);
  assert.equal(sets.length, 4);
  assert.ok(sets.every((x) => x.load === 115 && x.reps === 10 && x.perSide));
  assert.equal(parseNoteSwap(note), "seated decline press");
  assert.deepEqual(flat("3 sets of 10 reps at 100"), ["100x10", "100x10", "100x10"]);
  assert.deepEqual(flat("10 reps at 50 per arm for 3 sets"), ["50x10", "50x10", "50x10"]);
  assert.deepEqual(flat("115x10 each side x4"), ["115x10", "115x10", "115x10", "115x10"]);
  assert.equal(parseNoteSwap("did leg press instead, 3x10 at 200"), "leg press");
  assert.equal(parseNoteSwap("3 sets of 110x8, then 130x7"), null);
});

test("one weight with a rep per set", () => {
  assert.deepEqual(flat("I did three sets 150x7 x6 x7 but didn't do the correct tempo"), ["150x7", "150x6", "150x7"]);
  assert.deepEqual(flat("150x7/6/7"), ["150x7", "150x6", "150x7"]);
  assert.deepEqual(flat("150x7, 6, 7"), ["150x7", "150x6", "150x7"]);
  assert.deepEqual(flat("two sets 150x7 x6"), ["150x7", "150x6"]);
  assert.deepEqual(flat("110x8 x3"), ["110x8", "110x8", "110x8"]);
  assert.deepEqual(flat("3 sets: 110x8 x3"), ["110x8", "110x8", "110x8"]);
  assert.deepEqual(flat("135x8, 3 sets"), ["135x8", "135x8", "135x8"]);
});
