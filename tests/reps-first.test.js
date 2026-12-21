import { test } from "node:test";
import assert from "node:assert/strict";
import { repsFirstSets } from "../engine/reps.js";
import { pyramidSets } from "../engine/pyramid.js";
import { dayGaps } from "../engine/volume.js";
import { planDay } from "../engine/brain.js";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
const index = indexCatalog(CURATED), ex = (id) => index.byId.get(id);
const H = (date, ...x) => ({ date, sets: x.map(([load, reps, rir = null], setIndex) => ({ setIndex, load, reps, rir })) });
const total = (s) => s.reduce((a, x) => a + x.reps, 0);
const go = (id, history, o = {}) => repsFirstSets({ ex: ex(id), history, repRange: [8, 12], nSets: history.at(-1).sets.length, rir: 1, date: "2026-12-22", ...o });

test("tempo day: more total reps than last time at the same weight", () => {
  const h = [H("2026-12-15", [150, 10], [150, 9], [150, 10], [150, 9, 0])];
  const d = go("seated-leg-curl", h);
  assert.equal(d.lever, "add-reps");
  assert.ok(d.sets.every((s) => s.load === 150));
  assert.ok(total(d.sets) > total(h[0].sets));
});
test("tempo day: hitting the plan exactly for weeks reaches the next weight", () => {
  let h = [H("2026-09-01", [100, 9], [100, 8], [100, 8, 0])], d = null, t = Date.parse("2026-09-01T00:00:00Z"), up = false;
  for (let i = 0; i < 16 && !up; i++) {
    t += 7 * 864e5; const date = new Date(t).toISOString().slice(0, 10);
    d = go("seated-leg-curl", h, { date }); up = d.lever === "add-load";
    if (!up) assert.ok(total(d.sets) > total(h.at(-1).sets), `${date} ${d.text}`);
    h.push(H(date, ...d.sets.map((s, j) => [s.load, s.reps, j === d.sets.length - 1 ? 0 : null])));
  }
  assert.ok(up); assert.ok(d.sets[0].load > 100);
});
test("ramped sets settle on one weight without leaving the range", () => {
  const d = go("machine-incline-press", [H("2026-12-16", [100, 14], [120, 14], [135, 10], [150, 6, 0])]);
  assert.ok(d.sets[0].load >= 130 && d.sets[0].load <= 145 && d.sets[0].reps <= 12);
});
test("back-off sets stay back-off sets", () => {
  const d = go("seated-cable-row", [H("2026-12-08", [130, 11], [130, 9], [130, 7], [115, 9], [115, 7, 1])]);
  assert.deepEqual(d.sets.map((s) => s.load), [130, 130, 130, 115, 115]);
});
test("a maxed-out stack climbs in reps: 260×8, then ×9, then ×10", () => {
  let h = [H("2026-12-04", [240, 11], [255, 8], [260, 8])];
  for (const [date, want] of [["2026-12-11", 9], ["2026-12-18", 10]]) {
    const p = pyramidSets({ ex: ex("leg-extension"), history: h, nSets: 3, date });
    assert.equal(p.sets[2].load, 260); assert.equal(p.sets[2].reps, want); assert.ok(p.sets[1].load < 260);
    h = [H(date, ...p.sets.map((s) => [s.load, s.reps]))];
  }
});
test("the all-out back-off set counts: well past target moves the pyramid more", () => {
  const top = (r) => pyramidSets({ ex: ex("barbell-bench-press"), history: [H("2026-12-19", [175, 8], [185, 6], [195, 4], [170, r, 1])], date: "2026-12-26" }).sets[2].load;
  assert.ok(top(12) >= top(8)); assert.ok(top(5) <= 195);
});
test("a flagged adductor explains the missing leg press instead of asking for it", () => {
  const day = { exercises: [{ exerciseId: "leg-extension" }] };
  const g = dayGaps(day, index, [{ type: "joint_flag", target: "left groin adductor" }]);
  assert.equal(g[0].protected, true); assert.doesNotMatch(g[0].text, /squat|leg press/);
  assert.match(dayGaps(day, index)[0].text, /^Today is missing a squat/);
});
test("weekly targets never exceed what the program can hold", () => {
  const slot = (id) => ({ name: ex(id).name, exerciseId: id, sets: 3, repRange: [8, 12] });
  const day = { key: "Legs", label: "Legs", exercises: [slot("leg-extension"), slot("lying-leg-curl")] };
  const sets = ["2026-12-01", "2026-12-04", "2026-12-08", "2026-12-11"].flatMap((date) => Array.from({ length: 8 }, (_, i) => ({ date, id: "leg-extension", side: "both", setIndex: i, load: 200, reps: 10, rir: 1 })));
  const p = planDay({ day, program: { days: [day] }, date: "2026-12-15", sets, index, directives: { techniques: {} } });
  assert.ok(p.muscles.quads.perSession <= 5); assert.ok(p.exercises.find((e) => e.ex.id === "leg-extension").sets <= 5);
});
