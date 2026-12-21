// Tempo days: progress reps at one weight. Pure.
//
// The job each session is more total reps than last time at the same weight
// and tempo. When every set reaches the top of the range, the weight goes up
// and the reps start again lower. It reads what you did, not a strength
// estimate, so there's no "hold" week after week.
import { daysBetween, defaultK } from "./model.js";
import { rungs } from "./adjust.js";

const DECAY = 0.975;
const fmt = (xs) => xs.map((s) => `${s.load}×${s.reps}`).join(", ");

export function repsFirstSets({ ex, history, repRange, nSets = 3, rir = 1, date, bodyweight = null, gymProfile = null, lastAny = null, blockStart = null }) {
  let last = history?.[history.length - 1];
  if (!last?.sets?.length) return null;
  const gap = Math.max(0, daysBetween(lastAny ?? last.date, date));
  // The first week of a block is easy on purpose. Build on the session before
  // it when that one did more, so an easy week never costs you a month.
  const sum = (h) => h.sets.reduce((a, s) => a + s.load * s.reps, 0) / h.sets.length;
  const before1 = history[history.length - 2];
  if (rir < 3 && blockStart && before1 && last.date >= blockStart && daysBetween(blockStart, last.date) < 7 && before1.date < blockStart
    && daysBetween(before1.date, date) <= 42 && sum(before1) > sum(last)) { last = before1; history = history.slice(0, -1); }
  if (gap > 28) return null;
  const k = defaultK(ex.kClass);
  const [lo, hi] = repRange;
  const lad = rungs(ex, bodyweight ?? 0, gymProfile);
  const effOf = (v) => lad.find((c) => c.logged === v)?.eff ?? (["bodyweight-plus", "assisted"].includes(ex.loadType) ? null : Number(v));
  if (!lad.length || last.sets.some((s) => !(effOf(s.load) > 0))) return null;
  const strength = (s, i) => (effOf(s.load) * (1 + s.reps / k)) / DECAY ** i;
  const E = Math.max(...last.sets.map(strength));
  const lastText = fmt(last.sets);
  const easy = rir >= 3; // first week of a block
  const done = (lever, sets, text, extra = {}) => {
    const out = sets.map((s, i) => ({ index: i, load: s.load, reps: Math.max(1, s.reps), rir, ...(i === sets.length - 1 ? { last: true } : {}) }));
    return { lever, load: out[0].load, sets: out, text: `${text}: ${fmt(out)}.`, reason: { lever, repsFirst: true, gapDays: gap, last: { date: last.date, sets: last.sets.map((s) => ({ load: s.load, reps: s.reps, rir: s.rir })) }, range: [lo, hi], rir, ...extra } };
  };
  // Every set at one weight, picked so set 1 lands on `aim` with a rep left.
  const straightAt = (rung) => {
    let cur = rung, prev = Infinity;
    return Array.from({ length: nSets }, (_, i) => {
      const at = (c) => Math.floor(k * ((E * DECAY ** i) / c.eff - 1) - 1 + 0.35);
      if (at(cur) < lo - 1) { const l = [...lad].reverse().find((c) => c.eff < cur.eff && at(c) >= lo); if (l) { cur = l; prev = Infinity; } }
      // At a weight you've just used, at most two more reps than you did.
      const did = last.sets.filter((s) => s.load === cur.logged).map((s) => s.reps);
      const reps = Math.max(1, Math.min(hi, prev, at(cur), did.length ? Math.max(...did) + 2 : Infinity));
      prev = reps;
      return { load: cur.logged, reps };
    });
  };
  const near = (aim) => { const ideal = E / (1 + (aim + 1) / k); let b = lad[0]; for (const c of lad) if (c.eff <= ideal + 1e-9) b = c; return b; };

  // The weight you mostly used, if most sets used one.
  const counts = new Map();
  for (const s of last.sets) counts.set(s.load, (counts.get(s.load) ?? 0) + 1);
  const [work, times] = [...counts].sort((a, b) => b[1] - a[1] || effOf(b[0]) - effOf(a[0]))[0];
  const wEff = effOf(work);
  const mostly = times * 2 > last.sets.length;
  if (!mostly) {
    const sets = straightAt(near(Math.round((lo + hi) / 2)));
    return done("add-reps", sets, `Last time went up in weight (${lastText}). Tempo days progress best at one weight, and those sets say about ${sets[0].load}`, { settled: true });
  }

  // Last time's sets at the working weight, most reps first. Lighter sets at
  // the end stay as the back-off sets they were; other weights are read as
  // reps at the working weight, by at most one more than you did there.
  let tail = 0;
  while (tail < last.sets.length - 1 && effOf(last.sets[last.sets.length - 1 - tail].load) < wEff - 1e-9) tail++;
  const main = last.sets.slice(0, last.sets.length - tail);
  const bestAt = Math.max(...main.filter((s) => s.load === work).map((s) => s.reps));
  let reps = main.map((s) => (s.load === work ? s.reps : Math.min(bestAt + 1, Math.floor(k * ((effOf(s.load) * (1 + s.reps / k)) / wEff - 1) + 1e-6)))).map((r) => Math.max(1, r)).sort((a, b) => b - a);
  const back = last.sets.slice(last.sets.length - tail).slice(0, Math.max(0, nSets - reps.length)).map((s) => ({ load: s.load, reps: s.reps }));
  const nMain = nSets - back.length;
  const ended = main[main.length - 1];
  while (reps.length < nMain) reps.push(Math.max(1, reps[reps.length - 1] - 1));
  reps = reps.slice(0, nMain);
  // A set that would land well under the range gets a lighter weight instead
  // of a handful of reps.
  const place = (list) => {
    const out = list.map((r, i) => {
      if (i === 0 || r >= lo - 1) return { load: work, reps: r };
      const c = [...lad].reverse().find((x) => x.eff < wEff && Math.floor(k * ((wEff * (1 + r / k)) / x.eff - 1) + 1e-6) >= lo);
      return c ? { load: c.logged, reps: Math.min(hi, Math.floor(k * ((wEff * (1 + r / k)) / c.eff - 1) + 1e-6)) } : { load: work, reps: r };
    });
    for (let i = 1; i < out.length; i++) if (effOf(out[i].load) > effOf(out[i - 1].load)) out[i] = { ...out[i - 1] };
    return [...out, ...back];
  };
  const under = (h) => { const at = h.sets.filter((s) => s.load >= work); return at.length && at.filter((s) => s.reps < lo).length * 2 > h.sets.length; };
  const prev = history.length > 1 ? history[history.length - 2] : null;

  // Every set at the top of the range: next weight up.
  if (reps.every((r) => r >= hi)) {
    const up = lad.find((c) => c.eff > wEff + 1e-9);
    if (up) {
      const at = (i) => Math.floor(k * ((E * DECAY ** i) / up.eff - 1) - 1 + 0.35);
      if (at(0) >= lo - 1 || reps.every((r) => r >= hi + 3)) return done("add-load", straightAt(up).map((s) => ({ ...s, reps: Math.max(lo - 2, s.reps) })), `Every set reached ${hi} at ${work}, so the weight goes up`, { from: work, to: up.logged });
      return done("coarse", place(reps.map((r) => Math.min(hi + 3, r + 1))), `The next weight (${up.logged}) is a big jump, so earn it with more reps at ${work}`, { next: up.logged });
    }
  }
  // Two sessions mostly under the range: a weight that fits it.
  if (under(last) && prev && under(prev)) {
    const sets = straightAt(near(lo + 2));
    if (effOf(sets[0].load) < wEff) return done("back-off", sets, `Two sessions mostly under ${lo} reps at ${work}, so a weight that keeps every set in range`, { from: work, to: sets[0].load });
  }
  if (easy) return done("hold", place(reps.map((r) => Math.max(Math.min(r, lo), r - 1))), "First week of a block, so last time's weight with a rep to spare");
  if (gap > 16) return done("hold", place(reps.map((r) => Math.min(r, Math.max(hi, bestAt)))), `${gap} days since last time, so match it first`);

  // Add reps. If the last, all-out set matched the ones before it there was
  // more in the tank, so every set gets one; otherwise one or two sets do.
  const cap = Math.max(hi, ...reps);
  const before = main.length > 1 ? main[main.length - 2] : null;
  const fresh = before && ended.load === before.load && ended.rir != null && ended.reps > before.reps;
  let left = fresh ? nMain : ended.reps >= (before?.reps ?? Infinity) ? 2 : 1;
  const next = [...reps];
  const total = left;
  for (let guard = 0; guard < 20 && left > 0; guard++) {
    // The latest set that's behind the one before it catches up first.
    let i = -1;
    for (let j = nMain - 1; j > 0; j--) if (next[j] < next[j - 1] && next[j] < cap && next[j] - reps[j] < 1) { i = j; break; }
    if (i < 0 && next[0] < Math.max(hi, reps[0]) && next[0] - reps[0] < 1) i = 0;
    if (i < 0) break;
    next[i] += 1; left--;
  }
  const n = total - left;
  if (!n) { const j = next.findIndex((r) => r < hi); if (j >= 0) next[j] += 1; }
  return done("add-reps", place(next), `Same weight and tempo, ${n > 1 ? `${n} more reps` : "one more rep"} in total than last time (${lastText})`, { inc: 1 });
}
