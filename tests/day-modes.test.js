import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog, resolveExercise } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { planDay, dayContexts, contextHistory } from "../engine/brain.js";
import { exerciseHistory } from "../engine/progress.js";
import { resolveDirectives } from "../engine/directives.js";
import { dayModeOf, typeOf, TYPE_IDS } from "../engine/programs.js";
import { blockLine } from "../engine/block.js";
import { normalizeRows } from "../engine/replay.js";
import { loadProgram } from "../data/program.js";
import { PROGRAM_SEED } from "../data/seed-program.js";

const index = indexCatalog(CURATED);
const program = loadProgram(index, { exercises: PROGRAM_SEED.exercises, dayLabels: PROGRAM_SEED.dayLabels });
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const day = (k) => program.days.find((d) => d.key === k);

// Six weeks of the old PPL (no modes), heavier sets on the same exercises.
function oldHistory(start, weeks) {
  const out = [];
  const days = [day("Push A — Strength"), day("Pull A — Strength"), day("Legs A — Strength"), day("Push B — Tempo"), day("Pull B — Tempo"), day("Legs B — Tempo")];
  for (let w = 0; w < weeks; w++) days.forEach((d, i) => {
    const date = addDays(start, w * 7 + i);
    for (const s of d.exercises) for (let k = 0; k < 3; k++) out.push({ date, id: s.exerciseId, side: "both", setIndex: k, load: 100 + w * 5, reps: 9 - k, rir: 2, day: `Day ${i + 1}` });
  });
  return out;
}

test("day names set the mode; block types are unchanged", () => {
  assert.equal(dayModeOf("Push A — Strength"), "strength-day");
  assert.equal(dayModeOf("Legs B — Tempo"), "tempo-day");
  assert.equal(dayModeOf("Heavy legs"), "strength-day");
  assert.equal(dayModeOf("Day 1 — Push"), null);
  assert.equal(dayModeOf("Contemporary"), null);
  assert.ok(!TYPE_IDS.includes("tempo-day"), "day modes aren't offered as block types");
  assert.equal(typeOf("tempo-day").context, "tempo");
});

test("seed program: every exercise is in the catalog, three strength days then three tempo days", () => {
  for (const d of program.days) for (const e of d.exercises) assert.ok(e.exerciseId, `${e.name} resolves`);
  assert.deepEqual(program.days.map((d) => dayModeOf(d.key)), ["strength-day", "strength-day", "strength-day", "tempo-day", "tempo-day", "tempo-day"]);
  // No single-leg work (left adductor flag) and no barbell hinge (lower back).
  for (const d of program.days) for (const e of d.exercises) {
    const ex = index.byId.get(e.exerciseId);
    if (/^Legs/.test(d.key)) assert.ok(!ex.unilateral, `${e.name} is bilateral`);
    assert.ok(!/deadlift/i.test(ex.name));
  }
});

test("strength day: lower ranges, standard tempo, load-first; tempo day: higher ranges, the block tempo", () => {
  const sets = oldHistory("2026-10-05", 6);
  const dir = resolveDirectives([]);
  const date = "2026-11-20";
  const s = planDay({ day: day("Push A — Strength"), program, date, sets, index, directives: dir });
  assert.equal(s.block.dayMode, "strength-day");
  const bench = s.exercises.find((it) => it.ex.id === "barbell-bench-press");
  assert.deepEqual(bench.repRange, [5, 8]);
  assert.equal(bench.tempo.mode, "standard");
  assert.equal(bench.restSec, 180);
  assert.match(blockLine(s.block, 2), /^Strength day · /);

  const t = planDay({ day: day("Push B — Tempo"), program, date, sets, index, directives: dir });
  assert.equal(t.block.dayMode, "tempo-day");
  const press = t.exercises.find((it) => it.ex.id === "machine-incline-press");
  assert.deepEqual(press.repRange, [8, 12]);
  assert.equal(press.tempo.mode, "block");
  assert.match(blockLine(t.block, 2), /^Tempo day · /);
});

test("tempo day: first time is converted from normal sets with a check; after that it only compares with tempo days", () => {
  const sets = oldHistory("2026-10-05", 6);
  const dir = resolveDirectives([]);
  const t1 = planDay({ day: day("Push B — Tempo"), program, date: "2026-11-20", sets, index, directives: dir });
  const press = t1.exercises.find((it) => it.ex.id === "machine-incline-press");
  assert.ok(press.decision.reason?.converted || press.decision.lever === "calibrate", "first tempo session starts from converted weights");
  const top = Math.max(...press.decision.sets.map((x) => x.load));
  assert.ok(top < 125, `tempo weight (${top}) is lighter than the last normal sets (125)`);

  // Log a tempo session at 90 lb, then the next tempo day progresses from it,
  // not from the 125 lb normal sets.
  const logged = [...sets];
  for (let k = 0; k < 3; k++) logged.push({ date: "2026-11-20", id: "machine-incline-press", side: "both", setIndex: k, load: 90, reps: 10, rir: null, day: "Push B — Tempo" });
  const ctx = dayContexts(logged).get("machine-incline-press");
  assert.equal(ctx.get("2026-11-20"), "tempo");
  const { history, converted } = contextHistory(exerciseHistory(logged, "machine-incline-press"), [], "tempo-day", ctx);
  assert.equal(converted, false);
  assert.deepEqual(history.map((h) => h.date), ["2026-11-20"]);
  const t2 = planDay({ day: day("Push B — Tempo"), program, date: "2026-11-27", sets: logged, index, directives: dir });
  const p2 = t2.exercises.find((it) => it.ex.id === "machine-incline-press");
  assert.ok(!p2.decision.reason?.converted);
  assert.ok(p2.decision.sets.every((x) => x.load <= 95), "stays near the tempo weight");
  assert.ok(p2.decision.sets[0].reps >= 10 || p2.decision.sets[0].load > 90, "progresses reps (or weight at the top)");
});

test("rows carry their day into the engine", () => {
  const { sets } = normalizeRows([{ date: "2026-12-08", day: "Push B — Tempo", exercise: "Pec deck", set: 1, weight: 150, reps: 12 }], index);
  assert.equal(sets[0].day, "Push B — Tempo");
});
