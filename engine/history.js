// Editing workouts that are already saved, and reading rest times back out of
// the log. Pure: rows in, rows out (row objects from data/log.js).
const num = (v) => Number(String(v).trim());

// "8" on a one-sided exercise means 8 a side; "8/7" is left/right.
export function sideText(v) {
  const m = String(v ?? "").match(/L:\s*([\d.]+)\s*\/\s*R:\s*([\d.]+)/i);
  if (!m) return String(v ?? "");
  return m[1] === m[2] ? m[1] : `${m[1]}/${m[2]}`;
}
export const isSided = (v) => /L:/i.test(String(v ?? ""));
export function parseSide(text, sided, { whole = false, min = 0, max = 2000 } = {}) {
  const parts = String(text ?? "").split("/").map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.length > 2 || (parts.length === 2 && !sided)) return null;
  const n = parts.map(num);
  if (n.some((x) => !Number.isFinite(x) || x < min || x > max || (whole && !Number.isInteger(x)))) return null;
  return sided ? `L:${n[0]}/R:${n[1] ?? n[0]}` : n[0];
}

// rows: every row of one workout. exercises: [{ name, id, sided, sets:
// [{ from, weight, reps }] }], from = the original row (null for a new set).
// Returns { rows } or { error }.
export function rebuildSession(rows, exercises) {
  const base = rows[0];
  if (!base) return { error: "That workout isn't in your log" };
  const out = [];
  for (const e of exercises) {
    let n = 0;
    const like = rows.find((r) => r.exercise === e.name);
    for (const x of e.sets) {
      const weight = parseSide(x.weight, e.sided), reps = parseSide(x.reps, e.sided, { whole: true, min: 1, max: 100 });
      if (weight == null || reps == null) return { error: `${e.name}: set ${n + 1} needs a weight and whole reps` };
      n++;
      const same = x.from && String(x.from.weight) === String(weight) && String(x.from.reps) === String(reps);
      const blank = { date: base.date, day: base.day, exercise: e.name, notes: like?.notes ?? "", sessionKey: base.sessionKey, completed: "1", exerciseId: e.id ?? like?.exerciseId ?? "", engineVersion: base.engineVersion ?? "", sessionNote: base.sessionNote ?? "" };
      // Changed numbers drop the old effort rating: it described another set.
      out.push({ ...(x.from ?? blank), set: n, weight, reps, rpe: same ? x.from.rpe : "", ...(x.from?.setType && !same ? { setType: "" } : {}) });
    }
  }
  return out.length ? { rows: out } : { error: "Keep at least one set" };
}

// Real rest between sets: { n, avg, planned } in seconds. Gaps over ten
// minutes are breaks, not rest. The gap includes doing the set itself.
export function restStats(list) {
  const ok = list.map((x) => ({ rest: Number(x.rest ?? x.restSec), planned: Number(x.restPlanned) })).filter((x) => x.rest > 0 && x.rest <= 600);
  if (ok.length < 2) return null;
  const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return { n: ok.length, avg: mean(ok.map((x) => x.rest)), planned: mean(ok.map((x) => x.planned).filter((x) => x > 0)) };
}
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
export const restText = (st) => (st ? `Rest between sets averaged ${clock(st.avg)}${st.planned ? ` (timer asked for ${clock(st.planned)})` : ""}, counting the set itself.` : "");

// Lift goals: how far from where you started to the target, by estimated
// strength, plus whether you've actually done it.
export function goalProgress(goal, sets, effOf = (x) => x) {
  const e = (load, reps) => effOf(load) * (1 + reps / 30);
  const mine = sets.filter((s) => s.id === goal.exerciseId && s.load > 0 && s.reps > 0);
  const best = mine.length ? mine.filter((s) => s.date >= mine.map((x) => x.date).sort().at(-1).slice(0, 7)).reduce((b, s) => (!b || e(s.load, s.reps) > e(b.load, b.reps) ? s : b), null) : null;
  const done = mine.some((s) => s.date >= goal.at && effOf(s.load) >= effOf(goal.load) && s.reps >= goal.reps);
  const want = e(goal.load, goal.reps), now = best ? e(best.load, best.reps) : 0, from = goal.start || now;
  const pct = done ? 100 : want <= from ? 99 : Math.max(0, Math.min(99, Math.round(((now - from) / (want - from)) * 100)));
  return { pct, done, best };
}
