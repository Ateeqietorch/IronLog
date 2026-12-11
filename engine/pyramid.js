// Pyramid sets for compounds on strength days: the weight climbs as the reps
// drop (8, 6, 4), then a back-off set at 8. The heaviest set goes to about
// 1 rep left; the others to about 2. Progression is load-first: the strength
// shown last time (each set read at its target effort) plus a small step,
// so when you hit the pyramid the weights go up next time, and when you
// fall short they come down to what you showed.
import { daysBetween, defaultK } from "./model.js";
import { ladderFor, toEffective } from "./prescribe.js";

export const PYRAMID_REPS = Object.freeze({ 3: [8, 6, 4], 4: [8, 6, 4, 8], 5: [10, 8, 6, 4, 8] });
const LOADABLE = new Set(["plates", "stack", "dumbbell-pair", "dumbbell-single"]);
const TOP_RIR = 1, RIR = 2;
const STEP = 0.015; // strength step after a pyramid you completed
// Load of each set as a share of the top (lowest-rep) set's load: the
// usual pyramid spacing (8 ≈ 86%, 6 ≈ 93% of the 4-rep weight), and the
// back-off a little under the opening set because of fatigue.
const SHARE = { 10: 0.8, 8: 0.86, 6: 0.93, 4: 1 };
const BACKOFF_SHARE = 0.82;

export const pyramidReps = (n) => PYRAMID_REPS[Math.max(3, Math.min(5, n ?? 4))];

// Whether an exercise pyramids today.
export function pyramidApplies({ ex, type, block, directives = {} }) {
  return type === "strength-day" && ex && ex.kClass !== "isolation" && LOADABLE.has(ex.loadType)
    && !block?.deload && directives.techniques?.pyramid !== false;
}

const e1 = (eff, reps, rir, k) => eff * (1 + (reps + rir) / k);

// The pyramid for today, or null when there's nothing to build it from.
// history: exerciseHistory() in today's context, oldest first.
export function pyramidSets({ ex, history, model = null, nSets = 4, date, gymProfile = null, bodyweight = null }) {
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
  const Elast = Math.max(...tops.map((s) => e1(eff(s.load), s.reps, s.rir ?? (wasPyramid ? TOP_RIR : RIR), k)));
  const gap = Math.max(0, daysBetween(last.date, date));
  const step = gap <= 16 ? STEP : gap <= 28 ? 0 : -0.05;
  const E = Elast * (1 + step);
  const ladder = ladderFor(ex, gymProfile).map((v) => ({ logged: v, eff: eff(v) })).filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
  if (!ladder.length) return null;
  const snap = (ideal) => { let best = ladder[0]; for (const c of ladder) if (c.eff <= ideal + 1e-9) best = c; return best; };
  const reps = pyramidReps(nSets);
  const minR = Math.min(...reps);
  const topIdx = reps.indexOf(minR);
  let topEff = E / (1 + (minR + TOP_RIR) / k);
  // Load-first: a pyramid where every set made its reps earns the next
  // weight up on the top set, even when the plates jump more than the
  // strength step (otherwise 5 lb jumps would hold the bar forever).
  const target = pyramidReps(last.sets.length);
  const completed = wasPyramid && last.sets.length >= 3 && last.sets.every((x, i) => x.reps >= target[i]);
  if (completed && step > 0) {
    const nextUp = ladder.find((c) => c.eff > eff(topLoad) + 1e-9);
    if (nextUp && snap(topEff).eff <= eff(topLoad) + 1e-9) topEff = nextUp.eff;
  }
  const sets = reps.map((r, i) => {
    const share = i > topIdx ? BACKOFF_SHARE : (SHARE[r] ?? 1);
    return { index: i, load: snap(topEff * share).logged, reps: r, rir: i === topIdx ? TOP_RIR : RIR, ...(i > topIdx ? { backoff: true } : {}), ...(i === reps.length - 1 ? { last: true } : {}) };
  });
  // Climbing sets never go down in weight before the top set.
  for (let i = 1; i <= topIdx; i++) if (sets[i].load < sets[i - 1].load) sets[i] = { ...sets[i], load: sets[i - 1].load };
  const why = completed && step > 0 ? "You made every set of the last pyramid, so the weights go up."
    : step > 0 ? "The weights follow what your heaviest set showed last time."
    : step < 0 ? "A month or more away, so the pyramid starts about 5% lighter."
    : "Two to four weeks away, so the pyramid holds last time's strength.";
  const text = `Pyramid: ${sets.map((s) => `${s.load}×${s.reps}`).join(", ")}. Weight climbs as reps drop; the ${minR}-rep set goes to about 1 rep left, the rest about 2, then a lighter back-off set. ${why}`;
  return { lever: "pyramid", load: sets[topIdx].load, sets, text, reason: { lever: "pyramid", pyramid: true, gapDays: gap, last: { date: last.date, sets: last.sets.map((s) => ({ load: s.load, reps: s.reps, rir: s.rir })) }, rir: RIR } };
}
