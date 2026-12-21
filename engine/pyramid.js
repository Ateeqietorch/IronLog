// Pyramid sets for compounds on strength days: the weight climbs as the reps
// drop (8, 6, 4), then a back-off set at 8. The heaviest set goes to about
// 1 rep left; the others to about 2. Progression is load-first: the strength
// shown last time (each set read at its target effort) plus a small step,
// so when you hit the pyramid the weights go up next time, and when you
// fall short they come down to what you showed.
import { daysBetween, defaultK } from "./model.js";
import { ladderFor, toEffective, aimReps } from "./prescribe.js";

export const PYRAMID_REPS = Object.freeze({ 3: [8, 6, 4], 4: [8, 6, 4, 8], 5: [10, 8, 6, 4, 8] });
// Isolation lifts pyramid a step higher (a 4-rep leg curl or raise is all
// joint, little muscle): 10, 8, 6, then a back-off 10.
export const PYRAMID_REPS_ISO = Object.freeze({ 3: [10, 8, 6], 4: [10, 8, 6, 10], 5: [12, 10, 8, 6, 10] });
const LOADABLE = new Set(["plates", "stack", "dumbbell-pair", "dumbbell-single"]);
const TOP_RIR = 1, RIR = 2;
const STEP = 0.015; // strength step after a pyramid you completed
// Load of each set as a share of the top (lowest-rep) set's load: the
// usual pyramid spacing (8 ≈ 86%, 6 ≈ 93% of the 4-rep weight), and the
// back-off a little under the opening set because of fatigue.
const SHARE = { 12: 0.74, 10: 0.8, 8: 0.86, 6: 0.93, 4: 1 };
const BACKOFF_SHARE = 0.82;

export const pyramidReps = (n, ex = null) => (ex?.kClass === "isolation" ? PYRAMID_REPS_ISO : PYRAMID_REPS)[Math.max(3, Math.min(5, n ?? 4))];

// Whether an exercise pyramids today.
export function pyramidApplies({ ex, type, block, directives = {} }) {
  return type === "strength-day" && ex && LOADABLE.has(ex.loadType)
    && !block?.deload && directives.techniques?.pyramid !== false;
}

const e1 = (eff, reps, rir, k) => eff * (1 + (reps + rir) / k);

// The pyramid for today, or null when there's nothing to build it from.
// history: exerciseHistory() in today's context, oldest first.
export function pyramidSets({ ex, history, model = null, nSets = 4, date, gymProfile = null, bodyweight = null, lastAny = null, newBlock = false }) {
  if (!history?.length) return null;
  const k = model?.k ?? defaultK(ex.kClass);
  const last = history[history.length - 1];
  const eff = (v) => toEffective(ex, v, bodyweight ?? 0);
  const topLoad = Math.max(...last.sets.map((s) => s.load));
  // Last time's strength comes from the heaviest set: at about 1 rep left
  // if it was a pyramid (the weights climbed), about 2 if it was straight
  // sets, unless you rated it.
  const wasPyramid = new Set(last.sets.map((s) => s.load)).size >= 3;
  const tops = last.sets.filter((s) => s.load === topLoad);
  // An unrated set can't say more than a rated one at the same weight showed
  // (105×6 then 105×5 all-out: the 6 didn't have two left).
  const topE = (s) => e1(eff(s.load), s.reps, s.rir ?? (wasPyramid ? TOP_RIR : RIR), k);
  const ratedTops = tops.filter((s) => s.rir != null);
  const lid = ratedTops.length ? Math.max(...ratedTops.map((s) => topE(s))) * 1.025 : Infinity;
  let Elast = Math.max(...tops.map((s) => (s.rir == null ? Math.min(topE(s), lid) : topE(s))));
  // The back-off set goes for max reps, so it's a real reading: well past its
  // target means more than the heavy set showed, short of it means hold.
  const target = pyramidReps(last.sets.length, ex);
  const end = last.sets[last.sets.length - 1];
  const extra = wasPyramid && last.sets.length >= 4 && end.load < topLoad && end.rir != null ? end.reps - target[target.length - 1] : 0;
  if (extra >= 2) Elast *= 1 + Math.min(0.03, extra * 0.0075);
  // lastAny: the last time you did it at all (a deload counts for time away,
  // not as a strength reading).
  const gap = Math.max(0, daysBetween(lastAny ?? last.date, date));
  const step = newBlock || extra <= -2 ? Math.min(0, gap <= 28 ? 0 : -0.05) : gap <= 16 ? STEP : gap <= 28 ? 0 : -0.05;
  const E = Elast * (1 + step);
  const ladder = ladderFor(ex, gymProfile).map((v) => ({ logged: v, eff: eff(v) })).filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
  if (!ladder.length) return null;
  const snap = (ideal) => { let best = ladder[0]; for (const c of ladder) if (c.eff <= ideal + 1e-9) best = c; return best; };
  const reps = pyramidReps(nSets, ex);
  const minR = Math.min(...reps);
  const topIdx = reps.indexOf(minR);
  let topEff = E / (1 + (minR + TOP_RIR) / k);
  // Load-first: a pyramid where every set made its reps earns the next
  // weight up on the top set, even when the plates jump more than the
  // strength step (otherwise 5 lb jumps would hold the bar forever).
  const completed = wasPyramid && last.sets.length >= 3 && last.sets.every((x, i) => x.reps >= target[i]);
  if (completed && step > 0) {
    const nextUp = ladder.find((c) => c.eff > eff(topLoad) + 1e-9);
    if (nextUp && snap(topEff).eff <= eff(topLoad) + 1e-9) topEff = nextUp.eff;
  }
  const sets = reps.map((r, i) => {
    // Share of the top set's weight: what the same strength allows at this
    // rep count, at its effort target; the back-off a
    // little lighter again for fatigue.
    const fit = (1 + (minR + TOP_RIR) / k) / (1 + (r + RIR) / k);
    const share = i === topIdx ? 1 : i > topIdx ? fit * 0.95 : fit;
    const pick = snap(topEff * share);
    const rr = i === topIdx ? TOP_RIR : RIR;
    // The heaviest setting is lighter than this set calls for (the machine
    // tops out): keep the weight and add the reps that weight allows.
    const maxed = pick === ladder[ladder.length - 1] && pick.eff < topEff * share * 0.97;
    const repsHere = maxed ? Math.min(r + 8, Math.max(r, Math.floor(k * (E / pick.eff - 1) - rr))) : r;
    return { index: i, load: pick.logged, reps: repsHere, rir: rr, ...(maxed ? { maxedOut: true } : {}), ...(i > topIdx ? { backoff: true } : {}), ...(i === reps.length - 1 ? { last: true } : {}) };
  });
  // At the top of the stack the weight can't climb, so the reps do: one more
  // than your best there, and the set before it steps down a pin.
  const maxLoad = ladder[ladder.length - 1];
  if (sets[topIdx].load === maxLoad.logged) {
    const atMax = tops.filter((s) => s.load === maxLoad.logged);
    if (atMax.length) {
      const best = Math.max(...atMax.map((s) => s.reps));
      const more = step > 0 ? 1 : 0;
      sets[topIdx] = { ...sets[topIdx], reps: Math.min(20, Math.max(sets[topIdx].reps, best + more)), maxedOut: true };
    }
    const lower = ladder[ladder.length - 2];
    for (let i = 0; i < topIdx; i++) if (lower && sets[i].load === maxLoad.logged) sets[i] = { ...sets[i], load: lower.logged, reps: Math.min(sets[i].reps, sets[topIdx].reps), underMax: true };
  }
  // Same weight back to back (a maxed-out machine): never more reps on a later set.
  for (let i = 1; i < sets.length; i++) if (sets[i].load === sets[i - 1].load && sets[i].reps > sets[i - 1].reps) sets[i] = { ...sets[i], reps: sets[i - 1].reps };
  // Climbing sets never go down in weight before the top set.
  for (let i = 1; i <= topIdx; i++) if (sets[i].load < sets[i - 1].load) sets[i] = { ...sets[i], load: sets[i - 1].load };
  const why = newBlock ? "First time in a new block, so it starts from what you did before the deload."
    : completed && step > 0 ? "You made every set of the last pyramid, so the weights go up."
    : step > 0 ? "The weights follow what your heaviest set showed last time."
    : gap <= 16 ? "The back-off set fell short last time, so the weights hold."
    : step < 0 ? "A month or more away, so the pyramid starts about 5% lighter."
    : "Two to four weeks away, so the pyramid holds last time's strength.";
  const maxNote = sets.some((x) => x.maxedOut) ? ` ${ladder[ladder.length - 1].logged} is the most this machine takes, so those sets add reps instead of weight.` : "";
  const text = `Pyramid: ${sets.map((s) => `${s.load}×${s.reps}`).join(", ")}.${maxNote} Weight climbs as reps drop; the ${minR}-rep set goes to about 1 rep left, the rest about 2, then a lighter back-off set. ${why}`;
  return { lever: "pyramid", load: sets[topIdx].load, sets, text, reason: { lever: "pyramid", pyramid: true, gapDays: gap, last: { date: last.date, sets: last.sets.map((s) => ({ load: s.load, reps: s.reps, rir: s.rir })) }, rir: RIR } };
}

// Straight sets on a strength day (isolation, or a compound with pyramids
// off) when last time's reps sit above the low end of today's range: move
// to the heavier weight your last session says you can do for the aim
// (low in the range), instead of holding a lighter weight for high reps.
export function heavierStraightSets({ ex, history, model = null, repRange, nSets = 3, date, gymProfile = null, bodyweight = null, rir = 2 }) {
  if (!history?.length) return null;
  const k = model?.k ?? defaultK(ex.kClass);
  const last = history[history.length - 1];
  const gap = Math.max(0, daysBetween(last.date, date));
  if (gap > 28) return null;
  const eff = (v) => toEffective(ex, v, bodyweight ?? 0);
  const E = Math.max(...last.sets.map((s) => e1(eff(s.load), s.reps, s.rir ?? RIR, k)));
  const aim = aimReps(repRange, "load-first");
  const ladder = ladderFor(ex, gymProfile).map((v) => ({ logged: v, eff: eff(v) })).filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
  if (!ladder.length) return null;
  let pick = ladder[0];
  for (const c of ladder) if (c.eff <= E / (1 + (aim + rir) / k) + 1e-9) pick = c;
  // Reps that weight allows at today's effort, held to the range.
  const fit = Math.max(repRange[0], Math.min(repRange[1], Math.floor(k * (E / pick.eff - 1) - rir + 1e-6)));
  const sets = Array.from({ length: nSets }, (_, i) => ({ index: i, load: pick.logged, reps: i === nSets - 1 ? Math.max(repRange[0], fit - 1) : fit, rir, ...(i === nSets - 1 ? { last: true } : {}) }));
  const text = `Strength day: heavier weight, fewer reps. Last time (${last.sets.map((s) => `${s.load}×${s.reps}`).join(", ")}) says about ${pick.logged} for ${fit} with ${rir} left: ${sets.map((s) => `${s.load}×${s.reps}`).join(", ")}.`;
  return { lever: "add-load", load: pick.logged, sets, text, reason: { lever: "add-load", from: Math.max(...last.sets.map((s) => s.load)), to: pick.logged, range: repRange, rir, strengthDay: true } };
}
