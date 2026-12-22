// One exercise's story for its page: an estimated max per session, split into
// tempo and normal work (they aren't comparable), best sets, and the change
// over the last weeks. Pure.
import { exerciseHistory } from "./progress.js";
import { dayContexts } from "./brain.js";
import { toEffective } from "./prescribe.js";

export function exerciseStats(sets, ex, { bodyweight = 0 } = {}) {
  const mine = sets.filter((s) => s.id === ex.id);
  const ctx = dayContexts(mine).get(ex.id);
  const est = (s) => toEffective(ex, s.load, bodyweight) * (1 + s.reps / 30);
  const sessions = exerciseHistory(mine, ex.id).map((h) => {
    const best = h.sets.reduce((b, s) => (!b || est(s) > est(b) ? s : b), null);
    return { date: h.date, tempo: ctx?.get(h.date) === "tempo", sets: h.sets, best, est: Math.round(est(best)) };
  }).filter((h) => h.est > 0);
  const normal = sessions.filter((h) => !h.tempo), tempo = sessions.filter((h) => h.tempo);
  const top = (xs) => xs.reduce((b, h) => (!b || h.est > b.est ? h : b), null);
  // Change: the best of the last two sessions against the best of the two
  // that ended about six weeks before.
  const change = (xs) => {
    if (xs.length < 3) return null;
    const last = xs.slice(-2), cut = new Date(Date.parse(xs[xs.length - 1].date + "T00:00:00Z") - 42 * 864e5).toISOString().slice(0, 10);
    const inside = xs.filter((h) => h.date >= cut), first = inside.slice(0, 2);
    if (inside.length < 3) return null;
    const a = Math.max(...first.map((h) => h.est)), b = Math.max(...last.map((h) => h.est));
    return { pct: Math.round(((b - a) / a) * 1000) / 10, since: first[0].date };
  };
  return { sessions, best: top(normal), bestTempo: top(tempo), change: change(normal), changeTempo: change(tempo) };
}
