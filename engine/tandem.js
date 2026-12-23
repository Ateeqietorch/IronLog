// Strength and tempo days in tandem. Pure.
//
// Each kind of day keeps its own history (a slow rep is harder than a normal
// one), but it's the same muscle, so each day's numbers also have to make
// sense next to what the other one just showed:
//
//   weight + reps  linkDays(): when the other day says today's weight leaves
//                  2+ reps spare beyond the plan, today moves up, one bounded
//                  step a session. Tempo restarts at the low end of its range
//                  and climbs again; strength keeps its reps and adds weight.
//   sets           shareSets(): both days work toward one weekly number, so a
//                  day that was cut short is partly made up on the other, and
//                  a day that ran long is eased.
//
// The link only raises. Being behind the other day is not a reason to go
// lighter than last time, and a weight you came up short on isn't offered
// again until your own sets on that day earn it.
import { daysBetween, defaultK } from "./model.js";
import { rungs } from "./adjust.js";
import { CONTEXT_FACTOR } from "./programs.js";

export const LINK_DAYS = 21;  // how recent the other day has to be
export const SPARE_REPS = 2;  // spare reps before the link acts
const DECAY = 0.975;
const MISS_DAYS = 42;
const fmt = (xs) => xs.map((s) => `${s.load}×${s.reps}`).join(", ");
const SKIP = new Set(["calibrate", "recalibrate", "deload", "back-off", "manual"]);

// other: sessions of the SAME exercise done on the other kind of day (never
// deloads), oldest first. own: today's kind of day, oldest first.
export function linkDays({ ex, decision, other, own = [], type, repRange, rir = 1, date, gymProfile = null, bodyweight = null }) {
  if (!["tempo-day", "strength-day"].includes(type) || !decision?.sets?.length || !ex) return decision;
  if (SKIP.has(decision.lever) || decision.reason?.test || decision.reason?.converted) return decision;
  const src = [...(other ?? [])].reverse().find((h) => { const d = daysBetween(h.date, date); return d >= 0 && d <= LINK_DAYS; });
  if (!src) return decision;
  const lad = rungs(ex, bodyweight ?? 0, gymProfile);
  const effOf = (v) => lad.find((c) => c.logged === Number(v))?.eff ?? (["bodyweight-plus", "assisted"].includes(ex.loadType) ? null : Number(v));
  if (!lad.length || [...decision.sets, ...src.sets].some((s) => !(effOf(s.load) > 0))) return decision;

  const k = defaultK(ex.kClass);
  const tempo = type === "tempo-day";
  const factor = tempo ? CONTEXT_FACTOR.tempo : 1 / CONTEXT_FACTOR.tempo;
  // Only what was actually done counts: no credit for guessed spare reps.
  const best = src.sets.reduce((a, b) => (effOf(b.load) * (1 + b.reps / k) > effOf(a.load) * (1 + a.reps / k) ? b : a));
  const E = effOf(best.load) * (1 + best.reps / k) * factor;
  const top = decision.sets.reduce((a, b) => (effOf(b.load) > effOf(a.load) ? b : a));
  const topEff = effOf(top.load);
  const left = Number.isFinite(Number(top.rir)) ? Number(top.rir) : rir;
  if (k * (E / topEff - 1) - top.reps - left < SPARE_REPS) return decision;

  // Heaviest weight that still allows the reps, at most ~10% up on isolation
  // and ~5% on compounds for tempo, half that on strength days; one step of
  // the machine is always allowed.
  const [lo, hi] = repRange;
  const wantReps = tempo ? lo : top.reps;
  const heavier = lad.filter((c) => c.eff > topEff + 1e-9);
  const max = topEff * (1 + (ex.kClass === "isolation" ? 0.1 : 0.05) * (tempo ? 1 : 0.5));
  const missed = (own ?? []).filter((h) => daysBetween(h.date, date) <= MISS_DAYS).flatMap((h) => {
    // Best set at each weight that day; short there means that weight waits.
    const by = new Map();
    for (const s of h.sets) by.set(s.load, Math.max(by.get(s.load) ?? 0, s.reps));
    return [...by].filter(([, reps]) => reps < wantReps - 1).map(([load]) => effOf(load)).filter((v) => v > topEff + 1e-9);
  });
  const lid = missed.length ? Math.min(...missed) : Infinity;
  const pick = heavier.filter((c, i) => (i === 0 || c.eff <= max + 1e-9) && c.eff < lid - 1e-9 && k * (E / c.eff - 1) - left >= wantReps - 0.5).at(-1);
  if (!pick) return decision;

  let sets;
  if (tempo) {
    let prev = Infinity;
    sets = decision.sets.map((s, i) => {
      const fit = Math.floor(k * ((E * DECAY ** i) / pick.eff - 1) - left + 0.5);
      const reps = Math.max(1, Math.min(prev, hi, Math.max(lo - 1, fit)));
      prev = reps;
      return { ...s, load: pick.logged, reps };
    });
  } else {
    // Same shape and reps, every set up by the same share.
    const up = pick.eff / topEff;
    sets = decision.sets.map((s) => {
      if (s.load === top.load) return { ...s, load: pick.logged };
      const c = lad.filter((x) => x.eff <= effOf(s.load) * up + 1e-9).at(-1);
      return c && c.eff > effOf(s.load) ? { ...s, load: c.logged } : s;
    });
  }
  const day = tempo ? "strength" : "tempo";
  return {
    ...decision, lever: "add-load", load: tempo ? sets[0].load : pick.logged, sets,
    text: `Your ${day} day (${best.load}×${best.reps}) says ${top.load} is too light here, so the weight goes up${tempo ? " and the reps start low in the range" : ""}: ${fmt(sets)}.`,
    reason: { ...decision.reason, lever: "add-load", tandem: { from: top.load, to: pick.logged, day, date: src.date, load: best.load, reps: best.reps } },
  };
}

// Sets for a muscle today, given what the other kind of day gave it.
// done: sets it got there (0 if it was skipped), null when that day hasn't
// come round in the last week. One set either way; the rest of the weekly
// target is spread as usual.
export function shareSets(want, done, perSession) {
  if (done == null || !(perSession > 0)) return 0;
  const gap = perSession - done;
  if (gap >= 1.5) return 1;
  if (gap <= -2 && want > 2) return -1;
  return 0;
}
