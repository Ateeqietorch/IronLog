import { test } from "node:test";
import assert from "node:assert/strict";
import { linkDays, shareSets } from "../engine/tandem.js";
import { planDay } from "../engine/brain.js";
import { resolveDirectives } from "../engine/directives.js";
import { setTypeOf, readEffort } from "../engine/effort.js";
import { normalizeRows } from "../engine/replay.js";
import { rowToObject, objectToRow } from "../data/log.js";
import { logSet, toRows } from "../ui/session.js";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
const index = indexCatalog(CURATED), ex = (id) => index.byId.get(id);
const H = (date, ...x) => ({ date, sets: x.map(([load, reps, rir = null], setIndex) => ({ setIndex, load, reps, rir })) });
const D = (...x) => ({ lever: "add-reps", load: x[0][0], text: "", reason: {}, sets: x.map(([load, reps], index) => ({ index, load, reps, rir: 1 })) });
const strong = H("2026-12-18", [240, 11], [255, 8], [260, 8]);
const go = (o) => linkDays({ ex: ex("leg-extension"), type: "tempo-day", repRange: [8, 12], rir: 1, date: "2026-12-23", other: [strong], own: [], decision: D([205, 9], [205, 9], [205, 8]), ...o });

test("a tempo weight far under the strength day goes up, reps low in the range", () => {
  const d = go({});
  assert.equal(d.load, 225);
  assert.ok(d.sets.every((s) => s.load === 225 && s.reps >= 7 && s.reps <= 9));
  assert.match(d.text, /strength day \(260×8\)/);
});
test("no link when it fits, is old, or today is light on purpose", () => {
  const near = D([225, 9], [225, 8]);
  assert.equal(go({ decision: near }), near);
  for (const o of [{ date: "2027-01-20" }, { other: [] }, { type: "volume" }]) assert.equal(go(o).load, 205);
  for (const lever of ["deload", "calibrate", "back-off", "recalibrate"]) assert.equal(go({ decision: { ...D([205, 9]), lever } }).load, 205);
});
test("a weight you came up short on isn't offered again", () => {
  assert.ok(go({ own: [H("2026-12-20", [225, 5], [205, 9])] }).load < 225);
});
test("a strength day behind the tempo day goes up and keeps its reps", () => {
  const dec = D([160, 10], [180, 8], [200, 6], [150, 10]);
  const d = go({ type: "strength-day", decision: dec, repRange: [6, 10], other: [H("2026-12-20", [205, 12], [205, 12])] });
  assert.ok(d.load > 200 && d.load <= 210, String(d.load));
  assert.deepEqual(d.sets.map((s) => s.reps), [10, 8, 6, 10]);
  assert.ok(d.sets.every((s, i) => s.load >= dec.sets[i].load));
});
test("sets: a short day is partly made up, a long one eased", () => {
  assert.equal(shareSets(5, 0, 5), 1); assert.equal(shareSets(5, 7, 5), -1);
  assert.equal(shareSets(5, 5, 5), 0); assert.equal(shareSets(5, null, 5), 0);
});
test("whole plan: alternating weeks climb together without falling back", () => {
  const slot = (exerciseId, sets) => ({ name: exerciseId, exerciseId, sets, repRange: [8, 12], unilateral: false, programWeight: null });
  const mk = (key) => ({ key, label: key, exercises: [slot("leg-extension", 3), slot("standing-calf-raise", 3)] });
  const program = { days: [mk("Legs A — Strength"), mk("Legs B — Tempo")] };
  const sets = [];
  const log = (date, day, id, xs) => xs.forEach(([load, reps], i) => sets.push({ date, day, id, side: "both", setIndex: i, load, reps, rir: i === xs.length - 1 ? 0 : null }));
  const dates = (i) => new Date(Date.parse("2026-12-01T00:00:00Z") + i * 4 * 864e5).toISOString().slice(0, 10);
  log(dates(0), "Legs A — Strength", "leg-extension", [[240, 10], [255, 8], [260, 8]]); log(dates(0), "Legs A — Strength", "standing-calf-raise", [[280, 10], [290, 8], [300, 8]]);
  log(dates(1), "Legs B — Tempo", "leg-extension", [[200, 9], [200, 9], [200, 8]]); log(dates(1), "Legs B — Tempo", "standing-calf-raise", [[240, 10], [240, 10], [240, 9]]);
  const top = { "leg-extension": 0, "standing-calf-raise": 0 };
  for (let i = 2; i < 10; i++) {
    const day = program.days[i % 2];
    const p = planDay({ day, program, date: dates(i), sets, index, directives: resolveDirectives([{ id: "a", kind: "rep_range", at: "2026-11-25", range: [8, 12], scope: "isolation" }]) });
    if (p.block.deload) break;
    for (const it of p.exercises.filter((x) => x.ex.id in top)) {
      const s = it.decision.sets; assert.ok(s?.length, it.ex.id);
      if (i % 2) { const w = Math.max(...s.map((x) => x.load)); assert.ok(w >= top[it.ex.id], `${it.ex.id} ${dates(i)}`); top[it.ex.id] = w; }
      log(dates(i), day.key, it.ex.id, s.map((x) => [x.load, x.reps]));
    }
  }
  assert.ok(top["leg-extension"] >= 220);
});

test("RPE is never filled in for you", () => {
  assert.equal(setTypeOf({ load: 255, reps: 9, plannedLoad: 250, plannedReps: 10 }), "");
  assert.equal(setTypeOf({ load: 250, reps: 9, plannedLoad: 250, plannedReps: 10 }), "short");
  assert.equal(setTypeOf({ max: true, load: 250, reps: 12, plannedLoad: 250, plannedReps: 10 }), "max");
  assert.equal(readEffort("max", "isolation"), 0); assert.equal(readEffort("max", "lower-free"), 1); assert.equal(readEffort("", "isolation"), null);
  const e = { i: 0, name: "Leg Extension", ex: ex("leg-extension"), mode: "coached", sets: 1, logged: [], slot: { sets: 1, repRange: [8, 12] }, plan: { sets: [{ index: 0, load: 205, reps: 8, rir: 1 }], reason: {} } };
  const s = logSet({ date: "2026-12-23", dayKey: "Legs B — Tempo", sessionKey: "k", cur: 0, weekInfo: {}, exercises: [e] }, 0, { load: 205, reps: 10, rir: 0, unrated: true, setType: "max" });
  const row = toRows(s)[0];
  assert.equal(row[8], ""); assert.equal(row[20], "max");
  assert.deepEqual(objectToRow(rowToObject(row)), row);
  assert.equal(normalizeRows([rowToObject(row)], index).sets[0].rir, 0);
});
test("old rows: a heavier set for fewer reps isn't read as failure", () => {
  const r = (set, weight, reps, plannedLoad, plannedReps) => ({ date: "2026-12-23", exercise: "Standing Calf Raise", set, weight, reps, rpe: 10, plannedLoad, plannedReps, sessionKey: "k" });
  assert.deepEqual(normalizeRows([r(1, 255, 9, 250, 10), r(2, 255, 7, 255, 9), r(3, 255, 8, 255, 7)], index).sets.map((s) => s.rir), [null, 0, 0]);
});
