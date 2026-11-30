import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { planDay, contextHistory, sessionSummaries } from "../engine/brain.js";
import { exerciseHistory } from "../engine/progress.js";
import { resolveDirectives, cleanDirective, describeDirective } from "../engine/directives.js";
import { rirSchedule, typeOn, suggestNextType, typeTechnique, TYPE_IDS, PROGRAM_TYPES } from "../engine/programs.js";
import { rirFor } from "../engine/block.js";

const index = indexCatalog(CURATED);
const slot = (id, sets, lo, hi) => ({ name: index.byId.get(id).name, exerciseId: id, sets, repRange: [lo, hi], unilateral: false, programWeight: null });
const program = { days: [
  { key: "Push", label: "Push", exercises: [slot("barbell-bench-press", 3, 6, 10), slot("incline-dumbbell-press", 3, 8, 12), slot("cable-lateral-raise", 3, 12, 20), slot("overhead-cable-triceps-extension", 3, 10, 15)] },
  { key: "Pull", label: "Pull", exercises: [slot("lat-pulldown", 3, 8, 12), slot("chest-supported-t-bar-row", 3, 8, 12), slot("incline-dumbbell-curl", 3, 10, 15)] },
  { key: "Legs", label: "Legs", exercises: [slot("hack-squat", 3, 6, 10), slot("romanian-deadlift", 3, 6, 10), slot("seated-leg-curl", 3, 10, 15), slot("standing-calf-raise", 3, 10, 15)] },
] };
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
function history(start, sessions, loadFn = () => 100) {
  const out = [];
  for (let i = 0; i < sessions; i++) {
    const day = program.days[i % 3];
    const date = addDays(start, i * 2);
    for (const s of day.exercises) for (let k = 0; k < s.sets; k++) out.push({ date, id: s.exerciseId, side: "both", setIndex: k, load: loadFn(date, s.exerciseId), reps: Math.max(1, s.repRange[0] + 1 - k), rir: 2 });
  }
  return out;
}
const dirs = (type, at = "2026-10-20") => resolveDirectives([
  { id: "a1", kind: "program_type", type, at },
  { id: "a2", kind: "new_block", from: at, at },
]);
const totalSets = (plan) => plan.exercises.reduce((n, it) => n + it.sets, 0);

test("program_type directive: valid types only, described by name, and a dated timeline", () => {
  assert.equal(cleanDirective({ kind: "program_type", type: "tempo" }).type, "tempo");
  assert.equal(cleanDirective({ kind: "program_type", type: "yolo" }), null);
  assert.equal(describeDirective({ kind: "program_type", type: "metabolic" }), "Metabolic / Density block");
  const r = resolveDirectives([
    { id: "a", kind: "program_type", type: "tempo", at: "2026-09-01" },
    { id: "b", kind: "program_type", type: "volume", at: "2026-10-15" },
  ]);
  assert.equal(r.programType, "volume");
  assert.equal(typeOn(r.programTimeline, "2026-08-30"), "volume");
  assert.equal(typeOn(r.programTimeline, "2026-09-10"), "tempo");
  assert.equal(typeOn(r.programTimeline, "2026-10-16"), "volume");
});

test("effort schedules per type", () => {
  const base = [3, 2, 2, 1, 1];
  assert.deepEqual(rirSchedule("volume", 5, base), base);
  assert.deepEqual(rirSchedule("tempo", 5, base), [2, 2, 2, 1, 1]);
  assert.deepEqual(rirSchedule("metabolic", 5, base), [2, 2, 1, 1, 0]);
  assert.deepEqual(rirSchedule("strength", 5, base), [3, 3, 3, 2, 2]);
  // Compounds never closer than 1, even in a Metabolic final week.
  const block = { week: 5, of: 5, deload: false, type: "metabolic" };
  assert.equal(rirFor(block, { kClass: "upper-compound" }), 1);
  assert.equal(rirFor(block, { kClass: "isolation" }), 0);
});

test("Tempo block: fewer sets, tempo ranges, a tempo on every exercise", () => {
  const sets = history("2026-09-20", 12);
  const vol = planDay({ day: program.days[0], program, date: "2026-10-20", sets, index, directives: dirs("volume") });
  const tem = planDay({ day: program.days[0], program, date: "2026-10-20", sets, index, directives: dirs("tempo") });
  assert.equal(tem.block.type, "tempo");
  assert.ok(totalSets(tem) < totalSets(vol), `${totalSets(tem)} vs ${totalSets(vol)}`);
  const bench = tem.exercises.find((it) => it.ex.id === "barbell-bench-press");
  assert.deepEqual(bench.repRange, [6, 12]);
  assert.equal(bench.tempo.code, "3-1-1-0");
  const lat = tem.exercises.find((it) => it.ex.id === "cable-lateral-raise");
  assert.deepEqual(lat.repRange, [8, 15]);
  for (const it of tem.exercises) assert.ok(it.tempo.total <= 8);
  // Volume keeps the program's own ranges and a standard tempo.
  assert.deepEqual(vol.exercises.find((it) => it.ex.id === "barbell-bench-press").repRange, [6, 10]);
  assert.equal(vol.exercises.find((it) => it.ex.id === "barbell-bench-press").tempo.code, "2-0-1-0");
});

test("a tempo block never anchors to normal-tempo history: converted lighter, set 1 is a test", () => {
  const sets = history("2026-09-20", 12, () => 200);
  const plan = planDay({ day: program.days[0], program, date: "2026-10-20", sets, index, directives: dirs("tempo") });
  const bench = plan.exercises.find((it) => it.ex.id === "barbell-bench-press");
  assert.ok(bench.decision.reason.converted, bench.decision.text);
  assert.ok(bench.decision.sets[0].test, JSON.stringify(bench.decision.sets[0]));
  assert.ok(bench.decision.sets[0].load < 200, `load ${bench.decision.sets[0].load}`);
});

test("history in the same context is used directly once it exists", () => {
  const timeline = [{ from: "2026-10-01", type: "tempo" }];
  const sets = [
    ...[0, 1, 2].map((k) => ({ date: "2026-09-25", id: "barbell-bench-press", setIndex: k, load: 200, reps: 8, rir: 2 })),
    ...[0, 1, 2].map((k) => ({ date: "2026-10-05", id: "barbell-bench-press", setIndex: k, load: 175, reps: 8, rir: 2 })),
  ];
  const all = exerciseHistory(sets, "barbell-bench-press");
  const r = contextHistory(all, timeline, "tempo");
  assert.equal(r.converted, false);
  assert.deepEqual(r.history.map((h) => h.date), ["2026-10-05"]);
  // Back to Volume: the tempo session isn't compared with standard sets.
  const timeline2 = [...timeline, { from: "2026-10-10", type: "volume" }];
  const back = contextHistory(all, timeline2, "volume");
  assert.deepEqual(back.history.map((h) => h.date), ["2026-09-25"]);
});

test("switching to a tempo block doesn't read as a performance drop", () => {
  const sets = history("2026-09-20", 12, (date) => (date >= "2026-10-05" ? 170 : 200));
  const timeline = [{ from: "2026-10-05", type: "tempo" }];
  const without = sessionSummaries(sets, index);
  const withCtx = sessionSummaries(sets, index, timeline);
  const dropsOn = (sums) => sums.filter((s) => Object.values(s.perf).some((p) => p === -1)).length;
  assert.ok(dropsOn(withCtx) < dropsOn(without));
});

test("Metabolic: 15–30 isolation, myo-reps on cable isolation, shorter rest", () => {
  const sets = history("2026-09-20", 12);
  // Week 2 of the block so it's past the calibration week.
  const plan = planDay({ day: program.days[0], program, date: "2026-10-28", sets, index, directives: dirs("metabolic", "2026-10-20") });
  const lat = plan.exercises.find((it) => it.ex.id === "cable-lateral-raise");
  assert.deepEqual(lat.repRange, [15, 30]);
  assert.equal(lat.restSec, 75);
  assert.equal(typeTechnique("metabolic", index.byId.get("cable-lateral-raise")), "myo-reps");
  assert.equal(typeTechnique("metabolic", index.byId.get("barbell-bench-press")), null);
});

test("Strength base: compounds 5–8 with long rest", () => {
  const sets = history("2026-09-20", 12);
  const plan = planDay({ day: program.days[0], program, date: "2026-10-20", sets, index, directives: dirs("strength") });
  const bench = plan.exercises.find((it) => it.ex.id === "barbell-bench-press");
  assert.deepEqual(bench.repRange, [5, 8]);
  assert.equal(bench.restSec, 210);
});

test("your own rep range still beats the program type's", () => {
  const sets = history("2026-09-20", 12);
  const d = resolveDirectives([
    { id: "a1", kind: "program_type", type: "strength", at: "2026-10-20" },
    { id: "a3", kind: "rep_floor", minReps: 8, scope: "all", at: "2026-10-20" },
  ]);
  const plan = planDay({ day: program.days[0], program, date: "2026-10-20", sets, index, directives: d });
  assert.ok(plan.exercises.every((it) => it.repRange[0] >= 8));
});

test("next-block suggestions", () => {
  assert.equal(suggestNextType({ jointFlag: true }).type, "tempo");
  assert.equal(suggestNextType({ stalled: ["chest", "quads"] }).type, "metabolic");
  assert.equal(suggestNextType({ current: "metabolic", stalled: ["chest", "quads"] }).type, "stretch");
  assert.equal(suggestNextType({ current: "volume", history: ["volume"] }).type, "strength");
  assert.equal(suggestNextType({ current: "volume", history: [] }).type, "volume");
  for (const id of TYPE_IDS) assert.ok(PROGRAM_TYPES[id].about && PROGRAM_TYPES[id].progress);
});
