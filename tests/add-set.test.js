import { test } from "node:test";
import assert from "node:assert/strict";
import { addSet, removeSet, logSet, isDone, stopExercise, toRows } from "../ui/session.js";

const mkSession = () => ({
  date: "2026-12-04", dayKey: "legs", sessionKey: "2026-12-04_legs", cur: 0, weekInfo: {},
  exercises: [
    { i: 0, name: "Romanian deadlift", ex: null, mode: "manual", sets: 2, logged: [], slot: { sets: 2, repRange: [10, 12] },
      plan: { sets: [{ index: 0, load: 15, reps: 12, rir: 2, last: false }, { index: 1, load: 15, reps: 12, rir: 2, last: true }] } },
    { i: 1, name: "Glute machine", ex: null, mode: "manual", sets: 3, logged: [], slot: { sets: 3, repRange: [10, 12] }, plan: null },
  ],
});

test("add a set mid-exercise: one more planned set, copied from the last", () => {
  const s = addSet(mkSession(), 0);
  const e = s.exercises[0];
  assert.equal(e.sets, 3);
  assert.equal(e.plan.sets.length, 3);
  assert.deepEqual(e.plan.sets.map((x) => x.last), [false, false, true]);
  assert.equal(e.plan.sets[2].load, 15);
});

test("add a set after the exercise is done: reopens it, copies what you did", () => {
  let s = mkSession();
  s = logSet(s, 0, { load: 60, reps: 10, rir: 2 });
  s = logSet(s, 0, { load: 60, reps: 10, rir: 2 });
  assert.ok(isDone(s.exercises[0]));
  s = addSet(s, 0);
  assert.equal(s.cur, 0);
  assert.ok(!isDone(s.exercises[0]));
  assert.equal(s.exercises[0].plan.sets[2].load, 60);
  s = logSet(s, 0, { load: 60, reps: 9, rir: 1 });
  assert.equal(toRows(s).length, 3);
});

test("add a set to a skipped exercise un-skips it", () => {
  let s = stopExercise(mkSession(), 1, "short on time");
  assert.ok(isDone(s.exercises[1]));
  s = addSet(s, 1);
  assert.equal(s.exercises[1].sets, 1);
  assert.ok(!s.exercises[1].stopped);
});

test("delete a logged set: later sets move up, count drops", () => {
  let s = mkSession();
  s = addSet(s, 0);
  s = logSet(s, 0, { load: 15, reps: 12, rir: 2 });
  s = logSet(s, 0, { load: 40, reps: 10, rir: 2 });
  s = logSet(s, 0, { load: 60, reps: 10, rir: 2 });
  s = removeSet(s, 0, 0);
  const e = s.exercises[0];
  assert.equal(e.sets, 2);
  assert.deepEqual(e.logged.map((l) => [l.index, l.load]), [[0, 40], [1, 60]]);
  assert.ok(isDone(e));
});

test("remove an unlogged planned set, never below one or below what's logged", () => {
  let s = mkSession();
  s = removeSet(s, 0);
  assert.equal(s.exercises[0].sets, 1);
  s = removeSet(s, 0);
  assert.equal(s.exercises[0].sets, 1);
});
