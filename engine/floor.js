// Last time is the floor. A plan never asks for less than you actually did
// last time at the same point in the exercise, unless there's a reason it
// should — and then it says which:
//   - deload week, or the first week back after a break (block.reentry)
//   - the start of a new block (first session of this lift in it)
//   - you marked the muscle still sore
//   - more than 16 days since you last did this lift
//   - a test/calibration set, a back-off or recalibrate lever, or weights
//     converted from a different tempo/pause context
//
// "Less" is judged set by set, with fatigue accounted for: set i today is
// compared with last time's sets at position i or later (they were done at
// least as tired) that hit at least as many reps. If you did 70×6 as your
// third set, today's third set at 6 reps is at least 70.
//
// After the floor, the plan has to beat last time somewhere. If every set
// only matches, the heaviest climbing set gets one more rep.
import { daysBetween } from "./model.js";
import { toEffective } from "./prescribe.js";

const EXEMPT_LEVERS = new Set(["deload", "back-off", "recalibrate", "calibrate", "manual"]);
export const FLOOR_MAX_GAP = 16;

const fmt = (sets) => sets.map((s) => `${s.load}×${s.reps}`).join(", ");

// Why today may go lighter than last time, or null when it shouldn't.
export function lighterReason({ decision, block = {}, extraRir = 0, lastDate, date, converted = false }) {
  if (!lastDate) return "first time";
  if (block?.deload) return "deload week";
  if (block?.reentry) return "first week back after a break";
  if (EXEMPT_LEVERS.has(decision?.lever)) return decision.lever === "back-off" ? "backing off" : decision.lever;
  if (converted || decision?.reason?.converted) return "different tempo from last time";
  if (extraRir > 0) return "still sore";
  const gap = daysBetween(lastDate, date);
  if (gap > FLOOR_MAX_GAP) return `${gap} days since last time`;
  if (block?.start && lastDate < block.start) return "new block";
  return null;
}

export function holdLastTime({ ex, decision, history, date, block = {}, extraRir = 0, converted = false, gymProfile = null, bodyweight = null }) {
  const last = history?.[history.length - 1];
  if (!decision?.sets?.length || !last?.sets?.length || !ex) return decision;
  if (decision.sets.some((s) => !Number.isFinite(Number(s.load)))) return decision;
  const bw = bodyweight ?? 0;
  const eff = (v) => toEffective(ex, Number(v), bw);
  const lastSets = last.sets.map((s) => ({ load: Number(s.load), reps: Number(s.reps) }));
  const below = (sets) => sets.some((s, i) => {
    const refs = lastSets.filter((x, j) => j >= i && x.reps >= s.reps);
    return refs.length && eff(s.load) < Math.max(...refs.map((x) => eff(x.load))) - 1e-9;
  });

  const why = lighterReason({ decision, block, extraRir, lastDate: last.date, date, converted });
  if (why) {
    if (!below(decision.sets) || why === "first time") return decision;
    const note = `Lighter than last time (${fmt(lastSets)}) on purpose: ${why}.`;
    return { ...decision, text: `${decision.text ?? ""} ${note}`.trim(), reason: { ...decision.reason, lighter: why } };
  }

  // 1. Floor each set.
  let raised = false;
  let sets = decision.sets.map((s, i) => {
    // The set before a maxed-out top set sits one pin lower on purpose, so the
    // top set can add reps.
    if (s.test || s.underMax) return s;
    const refs = lastSets.filter((x, j) => j >= i && x.reps >= s.reps);
    if (!refs.length) return s;
    const best = refs.reduce((a, b) => (eff(b.load) > eff(a.load) ? b : a));
    if (eff(s.load) >= eff(best.load) - 1e-9) return s;
    raised = true;
    return { ...s, load: best.load, floored: true };
  });
  // Climbing sets stay climbing (or level) up to the heaviest one.
  const topIdx = sets.reduce((t, s, i) => (eff(s.load) > eff(sets[t].load) + 1e-9 ? i : t), 0);
  for (let i = 1; i <= topIdx; i++) if (eff(sets[i].load) < eff(sets[i - 1].load)) sets[i] = { ...sets[i], load: sets[i - 1].load };

  // 2. Beat it somewhere: positionally, a heavier set or more reps at the
  // same weight. If nothing beats it, +1 rep on the heaviest climbing set.
  const beats = sets.some((s, i) => {
    const l = lastSets[i];
    if (!l) return false;
    return eff(s.load) > eff(l.load) + 1e-9 || (Math.abs(eff(s.load) - eff(l.load)) < 1e-9 && s.reps > l.reps);
  }) || sets.length > lastSets.length;
  let bumped = null;
  if (!beats) {
    let h = 0;
    for (let i = 0; i < sets.length; i++) if (!sets[i].backoff && eff(sets[i].load) >= eff(sets[h].load) - 1e-9) h = i;
    sets[h] = { ...sets[h], reps: sets[h].reps + 1, bumped: true };
    bumped = h;
  }
  if (!raised && bumped == null) return decision;

  const parts = [];
  if (raised) parts.push(`Never less than last time (${fmt(lastSets)}).`);
  if (bumped != null) parts.push(`Set ${bumped + 1} gets one more rep than last time${raised ? "" : ` (${fmt(lastSets)})`} so today beats it.`);
  let text = decision.text ?? "";
  // The old numbers in the decision's text are stale now.
  if (decision.sets?.length) text = text.replace(fmt(decision.sets), fmt(sets));
  return {
    ...decision,
    load: sets[0].load,
    sets,
    text: `${text} ${parts.join(" ")}`.trim(),
    reason: { ...decision.reason, floor: { last: { date: last.date, sets: lastSets }, raised, bumped } },
  };
}

