import { test } from "node:test";
import assert from "node:assert/strict";
import { logSet, logTechnique, techniquePending, toRows } from "../ui/session.js";

const ex = { id: "cable-lateral-raise", name: "Cable lateral raise", kClass: "isolation", loadType: "stack" };
const sess = () => ({
  date: "2026-11-30", dayKey: "Push", sessionKey: "2026-11-30_Push", cur: 0, bodyweight: 180,
  exercises: [
    { i: 0, name: ex.name, ex, mode: "coached", sets: 2, logged: [], slot: { repRange: [12, 20], sets: 2 },
      plan: { technique: "myo-reps", load: 20, sets: [{ index: 0, load: 20, reps: 15, rir: 1 }, { index: 1, load: 20, reps: 14, rir: 1, last: true }], reason: { rir: 1 }, text: "" } },
    { i: 1, name: "Rope pushdown", ex: { id: "rope-pushdown", name: "Rope pushdown" }, mode: "manual", sets: 2, logged: [], slot: { repRange: [10, 15], sets: 2 }, plan: null },
  ],
});

test("after the last set, myo-reps can be logged before moving on, and land in the notes", () => {
  let s = sess();
  s = logSet(s, 0, { load: 20, reps: 15, rir: 1 });
  assert.equal(techniquePending(s.exercises[0]), false);
  s = logSet(s, 0, { load: 20, reps: 14, rir: 1 });
  assert.equal(techniquePending(s.exercises[0]), true);
  assert.equal(s.cur, 0, "stays on the exercise until the myo-reps are logged");
  s = logTechnique(s, 0, { reps: [5, 4, 3] });
  assert.equal(techniquePending(s.exercises[0]), false);
  assert.equal(s.cur, 1);
  const rows = toRows(s);
  assert.equal(rows.length, 2, "mini-sets aren't saved as sets");
  assert.match(rows[0][6], /Myo-reps after the last set at 20: 5\+4\+3/);
});

test("skipping is logged too, and moves on", () => {
  let s = sess();
  s = logSet(s, 0, { load: 20, reps: 15, rir: 1 });
  s = logSet(s, 0, { load: 20, reps: 14, rir: 1 });
  s = logTechnique(s, 0, { skipped: true });
  assert.equal(s.cur, 1);
  assert.match(toRows(s)[0][6], /Myo-reps skipped/);
});
