import { test } from "node:test";
import assert from "node:assert/strict";
import { rebuildSession, parseSide, sideText, restStats, goalProgress } from "../engine/history.js";
import { objectToRow, rowToObject } from "../data/log.js";
const row = (exercise, set, weight, reps, o = {}) => ({ date: "2026-12-19", day: "Push A — Strength", exercise, set, weight, reps, notes: "", sessionKey: "2026-12-19_Push A — Strength", rpe: "9", completed: "1", exerciseId: "x", sessionNote: "note", ...o });
const X = (r) => ({ from: r, weight: sideText(r.weight), reps: sideText(r.reps) });

test("forgotten exercise added to a saved workout; the rest is untouched", () => {
  const rows = [row("Bench", 1, 175, 8), row("Bench", 2, 185, 6)];
  const r = rebuildSession(rows, [{ name: "Bench", sided: false, sets: rows.map(X) }, { name: "Leg extension", id: "leg-extension", sided: false, sets: [{ from: null, weight: "250", reps: "7" }, { from: null, weight: "260", reps: "7" }] }]);
  assert.deepEqual(r.rows.slice(0, 2), rows);
  assert.deepEqual(r.rows.slice(2).map((x) => [x.exercise, x.exerciseId, x.set, x.weight, x.reps, x.sessionKey, x.sessionNote]), [["Leg extension", "leg-extension", 1, 250, 7, rows[0].sessionKey, "note"], ["Leg extension", "leg-extension", 2, 260, 7, rows[0].sessionKey, "note"]]);
});
test("one-sided sets keep both sides; a changed set loses its old rating", () => {
  const rows = [row("Raise", 1, "L:10/R:10", "L:8/R:7"), row("Raise", 2, "L:10/R:10", "L:8/R:8")];
  assert.equal(sideText(rows[0].reps), "8/7");
  const r = rebuildSession(rows, [{ name: "Raise", sided: true, sets: [X(rows[0]), { ...X(rows[1]), reps: "9" }] }]);
  assert.equal(r.rows[0].reps, "L:8/R:7"); assert.equal(r.rows[0].rpe, "9");
  assert.equal(r.rows[1].reps, "L:9/R:9"); assert.equal(r.rows[1].rpe, "");
});
test("bad numbers and empty workouts are refused", () => {
  assert.equal(parseSide("8/7", false), null); assert.equal(parseSide("7.5", false, { whole: true }), null);
  assert.ok(rebuildSession([row("B", 1, 1, 1)], [{ name: "B", sets: [{ from: null, weight: "100", reps: "" }] }]).error);
  assert.ok(rebuildSession([row("B", 1, 1, 1)], []).error);
});
test("rest times survive a round trip to the sheet; long breaks don't count", () => {
  const o = rowToObject(objectToRow(row("B", 1, 100, 8, { loggedAt: 1797890000, restSec: 150, restPlanned: 180 })));
  assert.equal(o.restSec, 150); assert.equal(o.restPlanned, 180); assert.equal(o.loggedAt, 1797890000);
  assert.deepEqual(restStats([{ restSec: 100, restPlanned: 90 }, { restSec: 200, restPlanned: 90 }, { restSec: 2000 }, { restSec: "" }]), { n: 2, avg: 150, planned: 90 });
  assert.equal(restStats([{ restSec: 100 }]), null);
});
test("goal progress runs from the start to the goal, and only a real set finishes it", () => {
  const S = (date, load, reps) => ({ id: "b", date, load, reps });
  const g = { exerciseId: "b", load: 225, reps: 5, at: "2026-12-01", start: 200 * (1 + 5 / 30) };
  assert.equal(goalProgress(g, [S("2026-12-19", 200, 5)]).pct, 0);
  const mid = goalProgress(g, [S("2026-12-19", 212.5, 5)]); assert.equal(mid.pct, 50); assert.equal(mid.done, false);
  assert.equal(goalProgress(g, [S("2026-12-19", 200, 15)]).done, false);
  assert.equal(goalProgress(g, [S("2026-12-19", 225, 5)]).pct, 100);
});
