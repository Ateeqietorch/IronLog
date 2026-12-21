// Per-exercise progression (COACH-BRAIN.md §2). Pure.
//
// Every session each exercise gets one lever, chosen from what you actually
// did last time — not from the calendar:
//   add-reps     same weight, one more rep per set (two if it was easy)
//   add-load     you reached the top of the range: next weight up, reps reset
//   coarse       next weight is too big a jump (20 → 25 lb dumbbells): more reps first
//   hold         last time was a grind, or you've been away 11–28 days: own the numbers
//   back-off     two sessions in a row under the range: lighter, back in range
//   recalibrate  away 4+ weeks: a little lighter, set 1 checks it
//   intensify    no progress for several sessions: same numbers plus a technique
//                (myo-reps or long-length partials) on the last set
//   calibrate    no history: the caller runs the cold start
//
// Why anchored to last time: on Ateeq's log, "same reps as last time" predicts
// the next session (±1.4 reps) better than the strength model with logged
// reps-in-reserve (±2.3) — self-rated RIR is too noisy to steer by. So reps
// and loads come from your own previous sets; the strength model is only used
// to convert between weights when the load changes.
import { daysBetween, defaultK } from "./model.js";
import { ladderFor, toEffective, aimReps } from "./prescribe.js";
import { comparePerformance } from "./volume.js";
import { typeRange } from "./programs.js";

export const LEVERS = Object.freeze(["add-reps", "add-load", "coarse", "hold", "back-off", "recalibrate", "intensify", "deload", "calibrate"]);
export const DEFAULT_DECAY = 0.975; // per-set strength drop at a steady effort, from Ateeq's sets
export const HOLD_AFTER = 16;      // days away before "match last time" instead of progressing
export const RECALIBRATE_AFTER = 28;

// Sessions for one exercise from normalizeRows output, oldest first.
// Unilateral sides merge into one set per set number: same load, the weaker
// side's reps.
export function exerciseHistory(sets, id) {
  const byDate = new Map();
  for (const s of sets) {
    if (s.id !== id || !(s.load > 0) || !(s.reps > 0)) continue;
    if (!byDate.has(s.date)) byDate.set(s.date, new Map());
    const d = byDate.get(s.date);
    const prev = d.get(s.setIndex);
    if (!prev) d.set(s.setIndex, { setIndex: s.setIndex, load: s.load, reps: s.reps, rir: s.rir });
    else d.set(s.setIndex, { ...prev, load: Math.max(prev.load, s.load), reps: Math.min(prev.reps, s.reps), rir: prev.rir ?? s.rir });
  }
  return [...byDate].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, m]) => ({ date, sets: [...m.values()].sort((a, b) => a.setIndex - b.setIndex) }));
}

// The rep range in force: the slot's, then any directive (a per-exercise or
// per-pattern range, then a minimum-reps floor).
export function effectiveRange(slotRange, ex, dir = null) {
  // A program type with its own ranges (Tempo, Metabolic, Strength base)
  // replaces the slot's; your own range and floor directives still win.
  let [lo, hi] = typeRange(dir?.programType, ex) ?? slotRange ?? ex?.defaultRepRange ?? [8, 12];
  const kind = ex?.kClass === "isolation" ? "isolation" : "compound";
  const rr = dir?.repRanges ?? {};
  const pick = rr[ex?.id] ?? rr[ex?.pattern] ?? rr[kind] ?? rr.all;
  if (pick) [lo, hi] = pick;
  const floor = dir?.minReps?.[ex?.id] ?? dir?.minReps?.[kind] ?? dir?.minReps?.all;
  if (floor && lo < floor) { const span = Math.max(2, hi - lo); lo = floor; hi = Math.max(hi, lo + span); }
  return [lo, hi];
}

// Sessions since your last best (gaps over 14 days reset the count).
// Deload sessions don't count either way. Strength per session comes from
// the honest reading where there is one (comparePerformance), so reps the
// plan handed you don't count as progress, and holding them isn't a stall.
export function stallCount(history, k = 30, skipDates = null) {
  const h = skipDates?.size ? history.filter((x) => !skipDates.has(x.date)) : history;
  let n = 0;
  for (let i = h.length - 1; i >= 1; i--) {
    if (daysBetween(h[i - 1].date, h[i].date) > 14) break;
    // Improved on the session before, or on the one before that (small
    // weekly gains can sit under the threshold one week at a time).
    const c = comparePerformance(h[i - 1], h[i], k);
    const c2 = i >= 2 && daysBetween(h[i - 2].date, h[i].date) <= 28 ? comparePerformance(h[i - 2], h[i], k) : null;
    if (c === 1 || c2 === 1) break;
    n++;
  }
  return n;
}

// Logged reps in reserve, for estimating strength. Optimistic ratings are
// capped at two above today's target (self-rated RIR runs generous), but a
// set rated harder than the target is taken at its word: clamping it up to
// the target overstated strength and inflated the next prescription.
const rirClamp = (rir, r) => Math.max(0, Math.min(r + 2, rir ?? r));

// Reps to add or remove because today's effort target differs from how hard
// last time was. 100×8 with 1–2 left, then a target of 3 left, is about 1.5
// reps fewer at the same weight before any progression. Easier-than-target
// sets earn at most 2 extra (ratings run generous); harder ones count fully.
export function rirShift(loggedRir, r) {
  if (loggedRir == null || loggedRir === "" || Number.isNaN(Number(loggedRir))) return 0;
  const d = Number(loggedRir) - r;
  return Math.max(-4, Math.min(2, d));
}

// Candidate loads with their effective weight, lightest effective first.
function candidates(ex, ladder, bodyweight) {
  const bw = bodyweight > 0 ? bodyweight : null;
  const eff = (v) => (["bodyweight-plus", "assisted"].includes(ex.loadType) && !bw ? (ex.loadType === "assisted" ? 300 - v : 100 + v) : toEffective(ex, v, bw));
  return ladder.map((v) => ({ logged: v, eff: eff(v) })).filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
}

const repsAt = (E, eff, k, decay, i, r) => Math.round(k * ((E * decay ** i) / eff - 1) - r);

// Decide today's sets for one exercise.
// history: exerciseHistory(); model: strength model (for k and decay);
// rir: target reps in reserve today; sets: how many sets the brain allocated.
export function decide({ ex, history, model = null, repRange, rir = 2, sets: nSets = 3, date, gymProfile = null, ladder = null,
  bodyweight = null, policy = "balanced", techniques = { "myo-reps": true, "lengthened-partials": true }, finalWeek = false, deload = false,
  muscleGapDays = null, calibrate = false, skipDates = null }) {
  if (!history?.length) return { lever: "calibrate", text: "No history on this one yet, so set 1 is a calibration set a little short of failure; the rest of today's sets are set from it.", reason: { lever: "calibrate", range: repRange, rir } };
  const k = model?.k ?? defaultK(ex.kClass);
  const decay = Math.min(0.99, Math.max(0.94, model?.fatigueDecay && model.fatigueDecay < 1 ? model.fatigueDecay : DEFAULT_DECAY));
  const [lo, hi] = repRange;
  const aim = aimReps(repRange, policy);
  // Deload sessions aren't a starting point: their lighter sets and easy
  // effort would carry into the next block. Progress from the last normal
  // session instead (time away still counts from the real last session).
  const usable = skipDates?.size ? history.filter((h) => !skipDates.has(h.date)) : history;
  const anchorHist = usable.length ? usable : history;
  const last = anchorHist[anchorHist.length - 1];
  const prev = anchorHist.length > 1 ? anchorHist[anchorHist.length - 2] : null;
  const gap = Math.max(0, daysBetween(history[history.length - 1].date, date));
  // Top set: set 1 at the heaviest load you used (ramping up is common).
  const topLoad = Math.max(...last.sets.map((s) => s.load));
  const top = last.sets.find((s) => s.load === topLoad);
  const firstTop = top;
  const lad = candidates(ex, ladder ?? ladderFor(ex, gymProfile), bodyweight);
  const effOf = (logged) => candidates(ex, [logged], bodyweight)[0]?.eff ?? logged;
  const isolation = ex.kClass === "isolation";
  const r = rir;
  const eTop = effOf(top.load);
  // What last time actually proved. Only rated sets are a real reading:
  // the max-reps last set, test sets, a set you fell short on (0 left), or
  // sets you rated yourself. A set where you just hit the target is saved
  // unrated: it proves at least those reps, nothing about what was left.
  const atIdx = (s) => last.sets.indexOf(s);
  const strengthOf = (s, rr) => (effOf(s.load) * (1 + (s.reps + rr) / k)) / decay ** atIdx(s);
  const rated = last.sets.filter((s) => s.rir != null);
  const Eproven = Math.max(...last.sets.map((s) => strengthOf(s, 0)));
  const Ehonest = rated.length ? Math.max(Eproven, ...rated.map((s) => strengthOf(s, rirClamp(s.rir, r)))) : null;
  // Strength used to pick a new weight: the honest reading, else what the
  // sets you did prove (never more).
  const Elast = Ehonest ?? Eproven;
  // Every set rated by you (effort buttons on): your ratings are the
  // reading, and the classic double progression applies (+1 rep, capped by
  // what your ratings say you can do). Rep-target mode (the default) mixes
  // unrated hit sets with a rated max-reps set, and that set decides.
  const allRated = rated.length === last.sets.length;
  const best = rated.reduce((b, x) => (strengthOf(x, rirClamp(x.rir, r)) > strengthOf(b, rirClamp(b.rir, r)) ? x : b), top);
  const uneven = allRated && strengthOf(best, rirClamp(best.rir, r)) > strengthOf(top, rirClamp(top.rir, r)) * (1 + 2.5 / k);
  // The set the range checks go by: set 1, or the best set when set 1's
  // rating was clearly off.
  const judge = uneven ? best : top;
  const stalls = stallCount(history, k, skipDates);
  const fmt = (xs) => xs.map((s) => `${s.load}×${s.reps}`).join(", ");
  const lastText = fmt(last.sets);
  const base = { gapDays: gap, last: { date: last.date, sets: last.sets.map((s) => ({ load: s.load, reps: s.reps, rir: s.rir })) }, range: [lo, hi], aim, rir: r, stalls };

  // Sets from a strength estimate: a load for set 1 near the aim, then the
  // same load with fatigue, dropping to a lighter "back-off" load for any set
  // that would fall under the range.
  const fromEstimate = (E, rr, { maxEff = Infinity, minEff = 0 } = {}) => {
    const ideal = E / (1 + (aim + rr) / k);
    const pool = lad.filter((c) => c.eff <= maxEff + 1e-9 && c.eff >= minEff - 1e-9);
    const usable = pool.length ? pool : lad;
    let pick = usable.reduce((b, c) => (Math.abs(c.eff - ideal) < Math.abs(b.eff - ideal) ? c : b), usable[0]);
    const out = [];
    let cur = pick;
    for (let i = 0; i < nSets; i++) {
      let reps = repsAt(E, cur.eff, k, decay, i, rr);
      if (reps < lo - 1 && i > 0) {
        const lighter = [...lad].reverse().find((c) => c.eff < cur.eff && repsAt(E, c.eff, k, decay, i, rr) >= lo);
        if (lighter) { cur = lighter; reps = repsAt(E, cur.eff, k, decay, i, rr); }
      }
      out.push({ index: i, load: cur.logged, reps: Math.max(1, Math.min(reps, hi + 3)), rir: rr, backoff: cur !== pick || undefined });
    }
    return out;
  };

  // Sets anchored to last time: same load per set, reps + inc, capped at the
  // top of the range (or above it when the ladder is too coarse).
  const anchored = (inc, { cap = hi } = {}) => {
    const out = [];
    for (let i = 0; i < nSets; i++) {
      const b = last.sets[Math.min(i, last.sets.length - 1)];
      const extra = i >= last.sets.length ? -1 : 0; // a set you didn't do last time: one fewer
      // Lighter (ramp-up or back-off) sets aren't held to the top of the range.
      const c = b.load < topLoad ? Math.max(cap, b.reps) : cap;
      // Same weight, last time's reps, shifted only by a rating you gave
      // yourself. With a real reading from last time (the max-reps set, a
      // test set, a set you fell short on), reps go to what it says you can
      // do at today's effort, but up by at most a rep a week (two on sets of
      // 12+), so one good set can't rewrite the plan.
      const hold = Math.floor(b.reps + rirShift(b.rir, r) + extra);
      let reps;
      if (Ehonest != null) {
        const capR = Math.floor(k * ((Ehonest * decay ** i) / effOf(b.load) - 1) - r + 1e-6);
        // A later set that beat set 1 by more than fatigue explains (80×10,
        // 80×12, 80×15) means set 1's rating was off: go by the best set.
        if (allRated) reps = uneven && b.load === topLoad ? Math.max(Math.min(hold + inc, capR + 1), capR) : Math.min(hold + inc, capR + 1);
        else reps = inc > 0 ? Math.min(capR, b.reps + (b.reps >= 12 ? 2 : 1)) : Math.min(hold, capR);
        if (extra < 0) reps = Math.min(reps, hold);
      } else reps = hold;
      out.push({ index: i, load: b.load, reps: Math.max(1, Math.min(c, reps)), rir: r });
    }
    // Same weight, same effort: a later set never asks for more reps than
    // an earlier one (you only get more tired).
    for (let i = 1; i < out.length; i++) {
      if (out[i].load === out[i - 1].load && out[i].reps > out[i - 1].reps) out[i] = { ...out[i], reps: out[i - 1].reps };
    }
    // Keep sets in the range: a set that would fall under it gets a lighter load.
    const t0 = out.find((x) => x.load === topLoad) ?? out[0];
    const E1 = (effOf(t0.load) * (1 + (t0.reps + r) / k)) / decay ** out.indexOf(t0);
    for (let i = 0; i < out.length; i++) {
      if (out[i].reps >= lo - 1) continue;
      const lighter = [...lad].reverse().find((c) => c.eff < effOf(out[i].load) && repsAt(E1, c.eff, k, decay, i, r) >= lo);
      if (lighter) {
        for (let j = i; j < out.length; j++) out[j] = { ...out[j], load: lighter.logged, reps: Math.max(lo, Math.min(hi, repsAt(E1, lighter.eff, k, decay, j, r))), backoff: true };
        break;
      }
    }
    return out;
  };

  const result = (lever, setsOut, text, extra = {}) => {
    const s = setsOut.map((x, i) => ({ ...x, last: i === setsOut.length - 1 }));
    // Same weight, same effort: never more reps on a later set.
    for (let i = 1; i < s.length; i++) if (s[i].load === s[i - 1].load && s[i].reps > s[i - 1].reps) s[i] = { ...s[i], reps: s[i - 1].reps };
    text = text.replace(fmt(setsOut), fmt(s));
    if (finalWeek && isolation && r <= 1) s[s.length - 1] = { ...s[s.length - 1], rir: 0 };
    // Calibration: set 1 is a test set taken to about 1 rep left at the same
    // weight. The sets after it are recalculated from what you actually do.
    if (calibrate && !["deload", "recalibrate"].includes(lever) && s.length > 1) {
      const testRir = Math.max(0, Math.min(1, r));
      const t = s[0];
      s[0] = { ...t, reps: Math.max(1, t.reps + Math.max(0, (t.rir ?? r) - testRir)), rir: testRir, test: true };
      text = `${text} Set 1 is a test set: take it to about ${testRir} rep${testRir === 1 ? "" : "s"} left, and the rest of today is set from what you actually do.`;
      extra = { ...extra, test: true };
    }
    return { lever, load: s[0].load, sets: s, text, reason: { ...base, lever, ...extra } };
  };

  // Deload: about 10% lighter, every set 4+ reps short of failure, half the
  // sets (the brain halves the count). Worked out from strength, because sets
  // where you hit the target are saved unrated: repeating last time's opening
  // sets would be a normal hard session, not a deload.
  if (deload) {
    const E = Math.max(...last.sets.map((s) => (effOf(s.load) * (1 + (s.reps + Math.min(1, s.rir ?? 1)) / k)) / decay ** atIdx(s)));
    const base0 = effOf(last.sets[0].load);
    const target = Math.max(4, r);
    const at = (c, i) => Math.floor(k * ((E * decay ** i) / c.eff - 1) - target);
    const want = Math.max(3, Math.min(lo, last.sets[0].reps - 1));
    const under = lad.filter((c) => c.eff <= base0 * 0.92 + 1e-9);
    const pool = under.length ? under : [lad[0]];
    const pick = [...pool].reverse().find((c) => at(c, nSets - 1) >= want) ?? pool[0];
    const cap = Math.max(want, Math.min(hi, last.sets[0].reps));
    const setsOut = Array.from({ length: nSets }, (_, i) => ({ index: i, load: pick.logged, reps: Math.max(1, Math.min(cap, at(pick, i))), rir: target }));
    return result("deload", setsOut, `Deload: about 10% lighter, stop with 4 or more reps left, half the sets: ${fmt(setsOut)}. Recovery is the point this week.`);
  }
  // Away a while: be conservative and let set 1 recalibrate.
  if (gap > RECALIBRATE_AFTER) {
    const f = 1 - Math.min(0.1, (0.008 * (gap - 14)) / 7);
    const E = Elast * f;
    const setsOut = fromEstimate(E, r + 1);
    // One fewer set only when the muscle itself has been idle that long,
    // not just this exercise.
    const idle = muscleGapDays == null || muscleGapDays > 28;
    return result("recalibrate", idle ? setsOut.slice(0, Math.max(2, nSets - 1)) : setsOut,
      `Back after ${gap} days, so about ${Math.round((1 - f) * 100)}% lighter with an extra rep in the tank. Set 1 checks it and the rest adjust.`,
      { detrainPct: Math.round((1 - f) * 100) });
  }
  // Strength holds for weeks (Bosquet 2013), so a normal rotation of 10–16
  // days between exposures still progresses; 17–28 days, match last time.
  if (gap > HOLD_AFTER) {
    return result("hold", anchored(0), `${gap} days since last time, so match it before pushing: ${fmt(anchored(0))}.`);
  }

  const grind = judge.rir === 0 && r >= 1 && judge.reps < hi;
  const easy = judge.rir != null && judge.rir >= r + 2;
  // Weight goes up on two signals: set 1 reached the top of the range, and
  // the real reading says set 1 had a rep to spare there at today's effort.
  // (Judging by the max-reps last set alone jumped the weight too early.)
  const roomAtTop = Ehonest == null || allRated || repsAt(Ehonest, eTop, k, decay, 0, r) >= hi + 1;
  const atTop = (judge.reps >= hi && roomAtTop) || (easy && judge.reps >= hi - 1);

  if (atTop) {
    // Next weight up: the heaviest rung whose predicted set-1 reps still land
    // near the bottom of the range (at least one rung).
    const heavier = lad.filter((c) => c.eff > eTop + 1e-9);
    // One rung at least; beyond that at most ~5% (compounds) or ~10%
    // (isolation, coarser steps) per session, landing nearest the aim.
    const maxEff = Math.max(heavier[0]?.eff ?? 0, eTop * (1 + (isolation ? 0.1 : 0.05)));
    const fits = heavier.filter((c) => c.eff <= maxEff + 1e-9 && repsAt(Elast, c.eff, k, decay, 0, r) >= lo);
    if (fits.length) {
      const pick = fits.reduce((b, c) => {
        const db = Math.abs(repsAt(Elast, b.eff, k, decay, 0, r) - aim), dc = Math.abs(repsAt(Elast, c.eff, k, decay, 0, r) - aim);
        return dc < db || (dc === db && c.eff > b.eff) ? c : b;
      }, fits[0]);
      const setsOut = fromEstimate(Elast, r, { maxEff: pick.eff, minEff: pick.eff });
      return result("add-load", setsOut, `${top.reps} reps last time hit the top of ${lo}–${hi}, so the weight goes up: ${fmt(setsOut)}.`, { from: top.load, to: pick.logged });
    }
    // The next rung is too big a jump (coarse dumbbells, stacks): earn it with reps.
    if (top.reps < hi + 3 && heavier.length) {
      const setsOut = anchored(1, { cap: hi + 3 });
      return result("coarse", setsOut, `The next weight up (${heavier[0].logged}) is too big a jump from ${top.load}, so more reps at ${top.load} first: ${fmt(setsOut)}.`, { next: heavier[0].logged });
    }
    if (heavier.length) {
      const pick = heavier[0];
      const setsOut = fromEstimate(Elast, r, { maxEff: pick.eff, minEff: pick.eff }).map((s) => ({ ...s, reps: Math.max(lo - 1, s.reps) }));
      return result("add-load", setsOut, `You've earned the jump to ${pick.logged}: ${fmt(setsOut)}. Expect the reps to start low.`, { from: top.load, to: pick.logged, bigJump: true });
    }
  }

  if (judge.reps < lo) {
    const prevLoad = prev ? Math.max(...prev.sets.map((s) => s.load)) : null;
    const prevTop = prev?.sets?.find((s) => s.load === prevLoad);
    const twice = prevTop && daysBetween(prev.date, last.date) <= 21 && prevTop.reps < lo && prevTop.load >= top.load;
    if (twice) {
      const setsOut = fromEstimate(Elast, r, { maxEff: eTop - 1e-6 });
      return result("back-off", setsOut, `Two sessions in a row under ${lo} reps at ${top.load}, so lighter to get back in range: ${fmt(setsOut)}.`, { from: top.load, to: setsOut[0].load });
    }
    // The extra rep goes on the first set at that weight (the freshest);
    // the ordering rule in result() keeps later sets from passing it.
    const ti = last.sets.indexOf(firstTop);
    const setsOut = anchored(0).map((s, i) => (i === ti ? { ...s, reps: Math.max(s.reps, Math.min(lo, top.reps + 1)) } : s));
    return result("hold", setsOut, `Under the range last time (${top.reps} at ${top.load}). Same weight, aim for ${setsOut[ti]?.reps ?? lo}: ${fmt(setsOut)}.`);
  }

  if (grind) {
    const setsOut = anchored(0);
    return result("hold", setsOut, `Set 1 went to failure last time, so same numbers today and own them: ${fmt(setsOut)}.`);
  }

  const setsOut = anchored(1);
  const shift = rirShift(top.rir, r);
  const technique = stalls >= 3 ? pickTechnique(ex, techniques) : null;
  if (technique) {
    return result("intensify", setsOut, `No progress for ${stalls} sessions, so same plan plus ${technique === "myo-reps" ? "myo-reps after the last set (rest 15 s, 3–5 reps, repeat 3×)" : "long-length partials after the last set (half reps in the stretched half until failure)"}: ${fmt(setsOut)}.`, { technique });
  }
  const gained = setsOut.some((x, i) => x.reps > (last.sets[Math.min(i, last.sets.length - 1)]?.reps ?? x.reps));
  if (!gained) {
    const why = shift <= -1 ? `Last time you rated ${top.rir} left; today's target is ${r}, so a rep fewer`
      : Ehonest == null ? `Same reps as last time; the effort target (${r} left) is the progression this week`
      : `Same reps as last time: your last set showed you're right where the plan expects, so the effort target (${r} left) does the progressing`;
    return result("hold", setsOut, `${why}: ${fmt(setsOut)}.`, { inc: 0, shift });
  }
  const why = shift <= -1
    ? `Last time you had ${top.rir} left; today's target is ${r} left, so fewer reps at the same weight, plus one for progress`
    : shift >= 1 ? `Last time looked easier than today's target (${top.rir} left vs ${r}), so more reps` : allRated ? "One more rep than last time" : "Your last set showed reps to spare, so one more rep";
  return result("add-reps", setsOut, `${why}: ${fmt(setsOut)}.`, { inc: Math.max(...setsOut.map((x, i) => x.reps - (last.sets[Math.min(i, last.sets.length - 1)]?.reps ?? x.reps))), shift });
}

// Myo-reps suit machines and cables; long-length partials suit exercises that
// load the muscle stretched (Wolf et al. 2025; Strey et al. 2026). Free-weight
// compounds get neither.
export function pickTechnique(ex, allowed = {}) {
  const machine = ex.stability === "high" || ex.equipment === "cable";
  if (ex.kClass !== "isolation" && !machine) return null;
  if ((ex.lengthenedBias ?? 0.5) >= 0.65 && allowed["lengthened-partials"] !== false) return "lengthened-partials";
  if (allowed["myo-reps"] !== false) return "myo-reps";
  if (allowed["lengthened-partials"] !== false) return "lengthened-partials";
  return null;
}

// Plain-language name for a lever, for chips on the Train screen.
export function leverLabel(d) {
  if (!d) return "";
  switch (d.lever) {
    case "add-reps": return d.reason?.inc > 1 ? "+2 reps" : "+1 rep";
    case "add-load": return d.reason?.to != null && d.reason?.from != null ? `+${Math.round((d.reason.to - d.reason.from) * 10) / 10} lb` : "Heavier";
    case "coarse": return "+1 rep";
    case "hold": return "Hold";
    case "back-off": return "Back off";
    case "recalibrate": return "Recalibrate";
    case "intensify": return d.reason?.technique === "myo-reps" ? "+ Myo-reps" : "+ Partials";
    case "deload": return "Deload";
    case "calibrate": return "Calibrate";
    case "pyramid": return "Pyramid";
    default: return "";
  }
}
