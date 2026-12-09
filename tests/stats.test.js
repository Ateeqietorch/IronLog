import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { periodBounds, elapsedDays, muscleSets, weeklyGoals, goalStatus, summary, prsIn, liftChanges, liftGoalProgress, trend, weightChange, epley } from "../engine/stats.js";

const index = indexCatalog(CURATED);
const set = (date, id, load, reps, setIndex = 0, side = "both", rir = null) => ({ date, id, side, setIndex, load, reps, rir });
const many = (date, id, n, load, reps) => Array.from({ length: n }, (_, i) => set(date, id, load, reps, i));

test("weeks run Monday–Sunday, months are calendar months", () => {
  assert.deepEqual(periodBounds("week", "2026-12-09"), { kind: "week", start: "2026-12-07", end: "2026-12-14", days: 7 });
  assert.equal(periodBounds("week", "2026-12-09", 1).start, "2026-11-30");
  assert.deepEqual(periodBounds("month", "2026-12-09"), { kind: "month", start: "2026-12-01", end: "2027-01-01", days: 31 });
  assert.equal(periodBounds("month", "2026-01-15", 1).start, "2025-12-01");
  assert.equal(periodBounds("month", "2026-02-10").days, 28);
  assert.equal(elapsedDays(periodBounds("week", "2026-12-09"), "2026-12-09"), 3);
});

test("bench counts 1 for chest, half for triceps; direct count is chest only", () => {
  const p = periodBounds("week", "2026-12-09");
  const m = muscleSets(many("2026-12-08", "barbell-bench-press", 4, 185, 8), index, p);
  assert.equal(m.chest.sets, 4);
  assert.equal(m.chest.direct, 4);
  assert.ok(m.triceps.sets > 0 && m.triceps.sets < 4);
  assert.equal(m.triceps.direct, 0);
});

test("a unilateral set logged L and R counts once", () => {
  const p = periodBounds("week", "2026-12-09");
  const id = "dumbbell-curl" in Object.fromEntries(index.byId) ? "dumbbell-curl" : [...index.byId.values()].find((e) => (e.contributions?.biceps ?? 0) >= 1).id;
  const sets = [set("2026-12-08", id, 30, 10, 0, "L"), set("2026-12-08", id, 30, 10, 0, "R"), set("2026-12-08", id, 30, 9, 1, "L"), set("2026-12-08", id, 30, 9, 1, "R")];
  assert.equal(muscleSets(sets, index, p).biceps.direct, 2);
  assert.equal(summary(sets, p).sets, 2);
});

test("goal status: running week judges against pace, finished week against the goal", () => {
  const goals = weeklyGoals({ chest: { level: "grow", weeklyTarget: 12, floor: 8, max: 22 } });
  assert.equal(goals.chest.goal, 12);
  assert.ok(!goals.triceps, "with a plan, only planned muscles are goals");
  const sets = many("2026-12-08", "barbell-bench-press", 6, 185, 8);
  const running = goalStatus({ sets, index, period: periodBounds("week", "2026-12-09"), goals, today: "2026-12-09" });
  assert.equal(running.rows[0].status, "on-pace"); // 6 done, pace 12×3/7≈5.1
  assert.equal(running.rows[0].left, 6);
  assert.equal(running.pct, 50);
  const done = goalStatus({ sets, index, period: periodBounds("week", "2026-12-09"), goals, today: "2026-12-20" });
  assert.equal(done.rows[0].status, "under"); // 6 < floor 8
  const month = goalStatus({ sets, index, period: periodBounds("month", "2026-12-09"), goals, today: "2026-12-09" });
  assert.equal(month.rows[0].goal, Math.round(12 * 31 / 7 * 10) / 10);
});

test("without a plan, goals fall back to the productive landmarks", () => {
  const g = weeklyGoals(null);
  assert.equal(g.chest.goal, 12);
  assert.equal(g.chest.floor, 8);
  assert.ok(!g.traps);
});

test("summary totals workouts, sets, reps and volume load", () => {
  const sets = [...many("2026-12-07", "barbell-bench-press", 3, 100, 10), ...many("2026-12-09", "barbell-bench-press", 2, 100, 8), ...many("2026-12-01", "barbell-bench-press", 3, 100, 10)];
  const s = summary(sets, periodBounds("week", "2026-12-09"));
  assert.deepEqual(s, { workouts: 2, sets: 5, reps: 46, tonnage: 4600 });
});

test("a PR needs two earlier sessions and beats every one of them", () => {
  const id = "barbell-bench-press";
  const sets = [set("2026-11-02", id, 185, 8), set("2026-11-09", id, 185, 9), set("2026-11-16", id, 190, 6), set("2026-12-08", id, 190, 9)];
  const prs = prsIn(sets, periodBounds("week", "2026-12-09"));
  assert.equal(prs.length, 1);
  assert.equal(prs[0].load, 190);
  assert.equal(prsIn(sets.slice(0, 2), periodBounds("week", "2026-11-09")).length, 0);
});

test("lift change compares best set to the previous period's best", () => {
  const id = "barbell-bench-press";
  const sets = [set("2026-11-30", id, 185, 8), set("2026-12-03", id, 135, 15), set("2026-12-08", id, 190, 8)];
  const [c] = liftChanges(sets, periodBounds("week", "2026-12-09"), periodBounds("week", "2026-12-09", 1));
  assert.equal(c.id, id);
  assert.ok(c.pct > 2 && c.pct < 3, String(c.pct));
});

test("lift goal: progress from where you started toward the target", () => {
  const id = "barbell-bench-press";
  const sets = [set("2026-11-02", id, 185, 8), set("2026-12-01", id, 195, 8)];
  const g = liftGoalProgress({ exerciseId: id, load: 205, reps: 8, created: "2026-11-05" }, sets, "2026-12-09");
  assert.equal(g.start, Math.round(epley(185, 8) * 10) / 10);
  assert.equal(g.pct, 50);
  assert.equal(g.hitAt, null);
  assert.equal(g.repsAtGoal, 6);
  const hit = liftGoalProgress({ exerciseId: id, load: 195, reps: 8, created: "2026-11-05" }, sets, "2026-12-09");
  assert.equal(hit.pct, 100);
  assert.equal(hit.hitAt.date, "2026-12-01");
});

test("trend lists periods oldest first and marks the current one", () => {
  const sets = many("2026-12-08", "barbell-bench-press", 4, 185, 8);
  const t = trend({ sets, index, kind: "week", today: "2026-12-09", n: 4, goals: weeklyGoals(null) });
  assert.deepEqual(t.map((x) => x.start), ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
  assert.deepEqual(t.map((x) => x.sets), [0, 0, 0, 4]);
  assert.ok(t[3].current);
});

test("bodyweight change within a period", () => {
  const w = [{ date: "2026-11-28", weight: 152 }, { date: "2026-12-02", weight: 151.4 }, { date: "2026-12-08", weight: 150.6 }];
  assert.equal(weightChange(w, periodBounds("month", "2026-12-09")).change, -0.8);
  assert.equal(weightChange([], periodBounds("month", "2026-12-09")), null);
});
