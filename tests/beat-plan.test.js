import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { replayHistory, normalizeRows } from "../engine/replay.js";
import { planDay } from "../engine/brain.js";
import { resolveDirectives } from "../engine/directives.js";
import { buildSession, logSet, metOrBeat } from "../ui/session.js";
import { loadProgram } from "../data/program.js";

test("metOrBeat: judged against today's prescription", () => {
  const p = { load: 250, reps: 10, rir: 2 };
  assert.ok(metOrBeat({ load: 250, reps: 11, rir: 2 }, p));
  assert.ok(metOrBeat({ load: 250, reps: 10, rir: 2 }, p));
  assert.ok(metOrBeat({ load: 255, reps: 10, rir: 3 }, p));
  assert.ok(metOrBeat({ load: 250, reps: 12, rir: 0 }, p), "went to failure but got the reps plus reserve");
  assert.ok(!metOrBeat({ load: 250, reps: 11, rir: 0 }, p), "11 to failure is less than 10 with 2 left");
  assert.ok(!metOrBeat({ load: 250, reps: 9, rir: 2 }, p));
  assert.ok(!metOrBeat({ load: 245, reps: 12, rir: 2 }, p));
});

test("beating the prescribed reps never lowers the next set", () => {
  const index = indexCatalog(CURATED);
  const program = loadProgram(index);
  const day = program.days.find((d) => d.exercises.some((s) => s.exerciseId));
  const date = "2026-11-30";
  const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const rows = [];
  const slots = day.exercises.filter((s) => s.exerciseId).slice(0, 4);
  for (let w = 0; w < 5; w++) {
    const d = addDays(date, -35 + w * 7);
    for (const s of slots) for (let k = 1; k <= 3; k++) rows.push({ date: d, day: day.key, exercise: s.name, set: k, weight: 240 + w * 5, reps: 11 - k, notes: "", sessionKey: `${d}_${day.key}`, rpe: 8, completed: true, exerciseId: s.exerciseId });
  }
  const { models } = replayHistory(rows, index);
  const sets = normalizeRows(rows, index).sets;
  for (const directives of [resolveDirectives([]), resolveDirectives([{ id: "n", kind: "new_block", from: "2026-11-16", at: "2026-11-16" }])]) {
    const brain = planDay({ day, program, date, sets, index, directives });
    const s = buildSession({ day, index, models, date, weekInfo: brain.weekInfo, brain, ctx: { directives, sets, index, program } });
    s.exercises.forEach((e, i) => {
      if (!e.plan?.sets?.length || e.plan.sets.length < 2 || e.plan.sets[0].test) return;
      const t = e.plan.sets[0];
      for (const extra of [1, 2]) {
        const after = logSet(s, i, { load: t.load, reps: t.reps + extra, rir: t.rir }).exercises[i].plan.sets;
        for (const n of after.slice(1)) {
          const old = e.plan.sets.find((x) => x.index === n.index);
          assert.ok(n.load > old.load || (n.load === old.load && n.reps >= old.reps), `${e.ex.id}: did ${t.load}x${t.reps + extra}, set ${n.index + 1} went ${old.load}x${old.reps} → ${n.load}x${n.reps}`);
        }
      }
    });
  }
});
