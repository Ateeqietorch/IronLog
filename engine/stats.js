// Progress numbers for the Progress tab. Pure: takes normalized sets
// (engine/replay.js normalizeRows) and the catalog index, returns plain data.
//
// Sets are counted the way the coach counts them, so they line up with the
// weekly targets: a set gives 1 to each muscle the exercise mainly trains and
// ½ to muscles it also works (volumeByDate in engine/volume.js). A unilateral
// set counts once, not once per side. The "direct" count next to it is the
// plain one: 1 per set, prime movers only.
import { volumeByDate, weekOf, shiftWeek, LANDMARKS, GROWN } from "./volume.js";

const DAY = 864e5;
const r1 = (x) => Math.round(x * 10) / 10;
const toMs = (d) => Date.parse(String(d).slice(0, 10) + "T00:00:00Z");
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => iso(toMs(d) + n * DAY);
const daysIn = (start, end) => Math.round((toMs(end) - toMs(start)) / DAY);

// ── Periods ────────────────────────────────────────────────────────────────
// kind "week" (Monday–Sunday) or "month" (calendar). back = how many periods
// before the one holding `date`. end is exclusive.
export function periodBounds(kind, date, back = 0) {
  if (kind === "month") {
    const d = new Date(toMs(date));
    const y = d.getUTCFullYear(), m = d.getUTCMonth() - back;
    const start = iso(Date.UTC(y, m, 1)), end = iso(Date.UTC(y, m + 1, 1));
    return { kind, start, end, days: daysIn(start, end) };
  }
  const start = shiftWeek(weekOf(date), -back);
  return { kind: "week", start, end: shiftWeek(start, 1), days: 7 };
}

// Days of the period that have happened, counting `today` (0 before it starts).
export function elapsedDays(p, today) {
  if (today < p.start) return 0;
  if (today >= p.end) return p.days;
  return daysIn(p.start, today) + 1;
}

const inRange = (d, p) => d >= p.start && d < p.end;

// ── Sets per muscle ────────────────────────────────────────────────────────
// { [muscle]: { sets (coach count), direct, byExercise: { id: direct sets } } }
export function muscleSets(sets, index, p) {
  const out = {};
  const within = sets.filter((s) => inRange(s.date, p));
  for (const v of volumeByDate(within, index).values()) {
    for (const [m, x] of Object.entries(v)) (out[m] ??= { sets: 0, direct: 0, byExercise: {} }).sets += x;
  }
  for (const c of perExerciseDay(within)) {
    const ex = index.byId.get(c.id);
    for (const [m, f] of Object.entries(ex?.contributions ?? {})) {
      if (f < 1) continue;
      const x = (out[m] ??= { sets: 0, direct: 0, byExercise: {} });
      x.direct += c.n;
      x.byExercise[c.id] = (x.byExercise[c.id] ?? 0) + c.n;
    }
  }
  for (const x of Object.values(out)) x.sets = r1(x.sets);
  return out;
}

// One entry per exercise per day; L and R logged for the same set are one set.
function perExerciseDay(sets) {
  const by = new Map();
  for (const s of sets) {
    const k = `${s.date}|${s.id}`;
    const c = by.get(k) ?? { date: s.date, id: s.id, both: 0, L: 0, R: 0 };
    if (s.side === "L" || s.side === "R") c[s.side] += 1; else c.both += 1;
    by.set(k, c);
  }
  return [...by.values()].map((c) => ({ ...c, n: c.both + Math.max(c.L, c.R) })).filter((c) => c.n > 0);
}

// ── Weekly goal per muscle ─────────────────────────────────────────────────
// targets: plan.muscles from the brain ({ weeklyTarget, floor, max, level }).
// Without a plan, the goal is the muscle's productive landmark (MAV).
export function weeklyGoals(targets = null) {
  const out = {};
  for (const m of Object.keys(LANDMARKS)) {
    const t = targets?.[m];
    const [, MEV, MAV, MRV] = LANDMARKS[m];
    if (t) {
      if (t.level === "indirect") continue;
      out[m] = { goal: t.weeklyTarget, floor: t.floor, max: t.max, level: t.level };
    } else if (!targets && GROWN.includes(m)) out[m] = { goal: MAV, floor: MEV, max: MRV, level: "grow" };
  }
  return out;
}

// Each goal muscle against its goal for the period. Months scale the weekly
// goal by days/7. While the period is running, `pace` is how much of the goal
// you'd have by today at an even spread, and the status reads against the
// full goal only once the period is over.
export function goalStatus({ sets, index, period, goals, today }) {
  const done = muscleSets(sets, index, period);
  const scale = period.days / 7;
  const elapsed = elapsedDays(period, today);
  const over = elapsed >= period.days;
  const rows = Object.entries(goals).map(([m, g]) => {
    const d = done[m] ?? { sets: 0, direct: 0, byExercise: {} };
    const goal = r1(g.goal * scale), floor = r1(g.floor * scale), max = r1(g.max * scale);
    const pace = r1(goal * (elapsed / period.days));
    let status;
    if (d.sets > max) status = "high";
    else if (d.sets >= goal) status = "hit";
    else if (over) status = d.sets >= floor ? "short" : "under";
    else status = d.sets >= pace * 0.8 ? "on-pace" : "behind";
    return { muscle: m, level: g.level, done: d.sets, direct: d.direct, byExercise: d.byExercise, goal, floor, max, pace, left: r1(Math.max(0, goal - d.sets)), status };
  });
  rows.sort((a, b) => (a.done / (a.goal || 1)) - (b.done / (b.goal || 1)) || a.muscle.localeCompare(b.muscle));
  // Overall: share of the summed goal that's done, each muscle capped at its goal
  // (extra chest doesn't make up for missing hamstrings).
  const total = rows.reduce((t, r) => t + r.goal, 0);
  const got = rows.reduce((t, r) => t + Math.min(r.done, r.goal), 0);
  return {
    rows,
    pct: total ? Math.round((got / total) * 100) : 0,
    hit: rows.filter((r) => r.status === "hit" || r.status === "high").length,
    count: rows.length,
    elapsed, over,
  };
}

// ── Period summary ─────────────────────────────────────────────────────────
export function summary(sets, p) {
  const within = sets.filter((s) => inRange(s.date, p));
  const workouts = new Set(within.map((s) => s.date)).size;
  const nSets = perExerciseDay(within).reduce((t, c) => t + c.n, 0);
  let tonnage = 0, reps = 0;
  for (const s of within) { tonnage += (s.load || 0) * (s.reps || 0); reps += s.reps || 0; }
  return { workouts, sets: nSets, reps, tonnage: Math.round(tonnage) };
}

// ── Strength ───────────────────────────────────────────────────────────────
// Estimated 1-rep max from a set (Epley). Sets over 20 reps say little about
// strength and are left out.
export const epley = (load, reps) => (load > 0 && reps > 0 && reps <= 20 ? load * (1 + reps / 30) : null);

// Best set per exercise-side per date, oldest first: [{ date, id, side, load, reps, e }].
export function bestByDate(sets) {
  const by = new Map();
  for (const s of sets) {
    const e = epley(s.load, s.reps);
    if (e == null) continue;
    const k = `${s.id}|${s.side === "R" ? "R" : s.side === "L" ? "L" : "both"}|${s.date}`;
    const cur = by.get(k);
    if (!cur || e > cur.e) by.set(k, { date: s.date, id: s.id, side: s.side, load: s.load, reps: s.reps, e });
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Personal bests set in the period: a session whose best set beats every
// earlier session of that lift. Needs two earlier sessions so a lift's first
// weeks don't all count.
export function prsIn(sets, p, { minHistory = 2 } = {}) {
  const best = bestByDate(sets.filter((s) => s.side !== "R"));
  const seen = new Map(); // id|side -> { top, n }
  const out = [];
  for (const b of best) {
    const k = `${b.id}|${b.side}`;
    const h = seen.get(k) ?? { top: 0, n: 0 };
    if (inRange(b.date, p) && h.n >= minHistory && b.e > h.top * 1.001) out.push({ ...b, prev: r1(h.top), gain: r1(b.e - h.top) });
    if (b.e > h.top) h.top = b.e;
    h.n += 1;
    seen.set(k, h);
  }
  // Keep each lift's best PR of the period.
  const top = new Map();
  for (const x of out) if (!top.has(x.id) || x.e > top.get(x.id).e) top.set(x.id, x);
  return [...top.values()].sort((a, b) => b.gain / b.prev - a.gain / a.prev);
}

// Each lift trained in the period: its best set there against its best in
// the period before. Strength and tempo days both land in the same week, so
// a best-of-period comparison doesn't punish the lighter tempo day.
export function liftChanges(sets, p, prev) {
  const best = bestByDate(sets.filter((s) => s.side !== "R"));
  const top = (q) => {
    const m = new Map();
    for (const b of best) if (inRange(b.date, q) && (!m.has(b.id) || b.e > m.get(b.id).e)) m.set(b.id, b);
    return m;
  };
  const now = top(p), before = top(prev);
  return [...now.values()].map((b) => {
    const a = before.get(b.id);
    return { id: b.id, now: b, before: a ?? null, pct: a ? r1(((b.e - a.e) / a.e) * 100) : null };
  }).sort((x, y) => (y.pct ?? -1e9) - (x.pct ?? -1e9));
}

// ── Lift goals ─────────────────────────────────────────────────────────────
// goal: { exerciseId, load, reps, created, startE1rm }. Current strength is
// the best set in the last 6 weeks, so it tracks where you are now.
export function liftGoalProgress(goal, sets, today) {
  const target = epley(goal.load, goal.reps) ?? 0;
  const lift = bestByDate(sets.filter((s) => s.id === goal.exerciseId && s.side !== "R"));
  const recent = lift.filter((b) => b.date > addDays(today, -42) && b.date <= today);
  const cur = recent.reduce((m, b) => (!m || b.e > m.e ? b : m), null);
  const hitAt = lift.find((b) => b.date >= (goal.created ?? "0000") && b.load >= goal.load && b.reps >= goal.reps) ?? null;
  const start = goal.startE1rm ?? lift.filter((b) => b.date < (goal.created ?? today)).slice(-3).reduce((m, b) => Math.max(m, b.e), 0);
  const curE = cur?.e ?? 0;
  const span = target - start;
  const pct = hitAt || curE >= target ? 100 : span > 0 ? Math.max(0, Math.min(99, Math.round(((curE - start) / span) * 100))) : curE ? Math.min(99, Math.round((curE / target) * 100)) : 0;
  // Reps you'd get at the goal weight today, from the same formula.
  const repsAtGoal = curE && goal.load ? Math.max(0, Math.floor(30 * (curE / goal.load - 1))) : null;
  return { target: r1(target), start: r1(start), current: cur, currentE1rm: r1(curE), pct, hitAt, repsAtGoal };
}

// ── Trend ──────────────────────────────────────────────────────────────────
// Last n periods (oldest first) of total working sets and goal coverage.
export function trend({ sets, index, kind, today, n = 12, goals }) {
  const out = [];
  for (let back = n - 1; back >= 0; back--) {
    const p = periodBounds(kind, today, back);
    const g = goalStatus({ sets, index, period: p, goals, today });
    out.push({ start: p.start, sets: summary(sets, p).sets, pct: g.pct, current: back === 0 });
  }
  return out;
}

// Bodyweight change across the period from weigh-ins ({ date, weight }).
export function weightChange(weights, p) {
  const w = (weights ?? []).filter((x) => inRange(x.date, p)).sort((a, b) => a.date.localeCompare(b.date));
  if (w.length < 2) return w.length ? { first: w[0], last: w[0], change: null } : null;
  return { first: w[0], last: w[w.length - 1], change: r1(w[w.length - 1].weight - w[0].weight) };
}
