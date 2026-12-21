// Re-planning the sets you haven't done, from the set you just did. Pure.
//
// One rule: a set is judged against what was planned for TODAY, never against
// the long-term strength model. The model mixes different stations, tempos and
// old records, so using it mid-workout turned "42.5×8 beat 40×8" into "next:
// 85×11" and dropped the weight after sets that went well.
//
//   beat the plan   later sets stay where they were or go up, never down
//   about on plan   nothing changes (a rep's worth of strength either way)
//   short by a rep  later sets ease by a rep
//   well short      later sets follow what the set showed
import { defaultK } from "./model.js";
import { ladderFor, toEffective, aimReps } from "./prescribe.js";

const DECAY = 0.975; // strength lost per set from fatigue
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export const minReps = (reps) => (reps && typeof reps === "object" ? Math.min(reps.L, reps.R) : Number(reps));

// Rungs you can load, lightest effective weight first.
export function rungs(ex, bodyweight = 0, gymProfile = null) {
  return ladderFor(ex, gymProfile).map((v) => ({ logged: v, eff: toEffective(ex, v, bodyweight ?? 0) }))
    .filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
}
const unitOf = (ex) => (ex?.loadType === "dumbbell-pair" ? " lb each hand" : " lb");
const nextText = (sets, i, ex) => { const n = sets.find((s) => s.index > i); return n ? ` Next: ${n.load}${unitOf(ex)} for ${n.reps}.` : ""; };

// How this set compared with its plan, as a strength ratio (1 = as planned).
// Reps left count only when you rated them; a hit target is taken at the
// plan's effort, and a miss means the reps ran out there.
export function planRatio(rec, planned, ex, { bodyweight = 0, inferred = true } = {}) {
  const k = defaultK(ex.kClass);
  const eff = (v) => toEffective(ex, Number(v), bodyweight ?? 0);
  const reps = minReps(rec.reps), prir = num(planned.rir) ?? 2, rir = num(rec.rir);
  // An inferred 0 (you fell short) would count the miss twice: the reps are
  // already missing. A rating you gave is taken as it is.
  const used = rir == null || (inferred && rir < prir && reps < planned.reps) ? prir : rir;
  const wanted = eff(planned.load) * (1 + (planned.reps + prir) / k);
  return wanted > 0 ? (eff(rec.load) * (1 + (reps + used) / k)) / wanted : 1;
}
const repWorth = (planned, ex) => 1 / (defaultK(ex.kClass) + planned.reps + (num(planned.rir) ?? 2));

// Straight sets. Returns a new plan, or the same one when nothing changes.
export function adjustStraight(plan, rec, planned, repRange, ex, { bodyweight = 0, gymProfile = null } = {}) {
  const k = defaultK(ex.kClass);
  const eff = (v) => toEffective(ex, Number(v), bodyweight ?? 0);
  if (!(eff(rec.load) > 0) || !(eff(planned.load) > 0)) return plan;
  const [lo, hi] = repRange ?? [1, 99];
  const reps = minReps(rec.reps);
  const one = repWorth(planned, ex);
  const ratio = planRatio(rec, planned, ex, { bodyweight });
  const heavier = eff(rec.load) > eff(planned.load) + 1e-9;
  const same = Math.abs(eff(rec.load) - eff(planned.load)) < 1e-9;
  const beat = ratio >= 1 - 1e-9;
  const went = `${rec.load}×${reps}`, was = `${planned.load}×${planned.reps}`;
  // Within a rep's worth at the planned weight or lighter: the plan stands.
  if (!heavier && Math.abs(ratio - 1) <= one * 1.05) return plan;
  const lad = rungs(ex, bodyweight, gymProfile);
  const scale = Math.max(0.8, Math.min(1.2, beat ? (heavier ? ratio : Math.max(1, ratio - one)) : ratio + one));
  let prev = { eff: eff(rec.load), reps };
  let changed = false;
  const sets = plan.sets.map((s) => {
    if (s.index <= rec.index) return s;
    const r = num(s.rir) ?? 2;
    const able = eff(s.load) * (1 + (s.reps + r) / k) * scale;
    const repsAt = (e) => Math.floor(k * (able / e - 1) - r + 0.35);
    let load = s.load, n = s.reps;
    if (beat || (heavier && ratio > 1 - one * 1.5)) {
      // Went heavier: keep that weight while it stays in the range, else the
      // heaviest weight that does, and never under what was planned.
      if (heavier && eff(rec.load) > eff(s.load) + 1e-9) {
        const at = repsAt(eff(rec.load));
        if (at >= lo - 1) { load = rec.load; n = at; }
        else {
          const mid = [...lad].reverse().find((c) => c.eff < eff(rec.load) && c.eff > eff(s.load) + 1e-9 && repsAt(c.eff) >= lo);
          if (mid) { load = mid.logged; n = repsAt(mid.eff); }
        }
      } else n = Math.min(s.reps + 2, Math.max(s.reps, repsAt(eff(s.load))));
      if (load === s.load) n = Math.max(n, s.reps);
      n = Math.min(n, Math.max(hi + 3, s.reps));
    } else {
      n = Math.min(s.reps, Math.max(1, repsAt(eff(s.load))));
      if (n < lo - 1) {
        const lighter = [...lad].reverse().find((c) => c.eff < eff(s.load) && repsAt(c.eff) >= lo);
        if (lighter) { load = lighter.logged; n = Math.min(hi, repsAt(lighter.eff)); }
      }
    }
    // Same weight as the set before: never more reps on a later set.
    if (Math.abs(eff(load) - prev.eff) < 1e-9 && n > prev.reps) n = Math.max(1, prev.reps);
    prev = { eff: eff(load), reps: n };
    if (load === s.load && n === s.reps) return s;
    changed = true;
    return { ...s, load, reps: n, adjusted: true };
  });
  if (!changed) return plan;
  const text = beat ? `${went} beat today's plan (${was}), so the rest go up.${nextText(sets, rec.index, ex)}`
    : heavier && !same && ratio > 1 - one * 1.5 ? `${went} instead of ${was}, so the rest follow that weight.${nextText(sets, rec.index, ex)}`
    : `${went} came in under today's plan (${was}), so the rest ease off.${nextText(sets, rec.index, ex)}`;
  return { ...plan, sets, text };
}

// After a test or calibration set: the rest of today comes straight from
// what that set showed.
export function planFromTest(plan, rec, planned, repRange, ex, { bodyweight = 0, gymProfile = null } = {}) {
  const k = defaultK(ex.kClass);
  const eff = (v) => toEffective(ex, Number(v), bodyweight ?? 0);
  if (!(eff(rec.load) > 0)) return plan;
  const [lo, hi] = repRange ?? [8, 12];
  const reps = minReps(rec.reps);
  const left = Math.min(3, num(rec.rir) ?? (planned && reps >= planned.reps ? num(planned.rir) ?? 1 : 0));
  const E = eff(rec.load) * (1 + (reps + left) / k);
  const lad = rungs(ex, bodyweight, gymProfile);
  const at = (e, i, r) => Math.round(k * ((E * DECAY ** (i - rec.index)) / e - 1) - r);
  let cur = { logged: Number(rec.load), eff: eff(rec.load) };
  let prevReps = reps;
  const sets = plan.sets.map((s) => {
    if (s.index <= rec.index) return s;
    const r = num(s.rir) ?? 2;
    let n = at(cur.eff, s.index, r), load = cur.logged;
    if (n > hi || n < lo - 1) {
      const aim = aimReps([lo, hi]);
      const ok = lad.filter((c) => { const x = at(c.eff, s.index, r); return x >= lo && x <= hi; });
      const pick = ok.sort((a, b) => Math.abs(at(a.eff, s.index, r) - aim) - Math.abs(at(b.eff, s.index, r) - aim) || b.eff - a.eff)[0];
      if (pick) { if (pick.logged !== cur.logged) prevReps = Infinity; cur = pick; n = at(pick.eff, s.index, r); load = pick.logged; }
    }
    n = Math.max(1, Math.min(n, prevReps));
    prevReps = n;
    return load === s.load && n === s.reps ? s : { ...s, load, reps: n, adjusted: true };
  });
  if (sets.every((s, i) => s === plan.sets[i])) return plan;
  return { ...plan, sets, text: `Set ${rec.index + 1} was the test: ${rec.load}×${reps}. The rest of today is set from it.${nextText(sets, rec.index, ex)}` };
}

// Pyramids: the reps stay (8, 6, 4…) and the weights move.
export function adjustPyramidSets(plan, rec, planned, ex, { bodyweight = 0, gymProfile = null } = {}) {
  const eff = (v) => toEffective(ex, Number(v), bodyweight ?? 0);
  if (!(eff(rec.load) > 0)) return plan;
  const reps = minReps(rec.reps);
  const one = repWorth(planned, ex);
  const ratio = planRatio(rec, planned, ex, { bodyweight });
  const heavier = eff(rec.load) > eff(planned.load) + 1e-9 && reps >= planned.reps;
  const lad = rungs(ex, bodyweight, gymProfile);
  const snap = (ideal) => { let b = lad[0]; for (const c of lad) if (c.eff <= ideal + 1e-9) b = c; return b; };
  const below = (e) => [...lad].reverse().find((c) => c.eff < e - 1e-9) ?? lad[0];
  let move = null, text = "";
  const went = `${rec.load}×${reps}`;
  if (heavier || ratio >= 1 + one * 1.5) {
    const up = Math.min(1.1, ratio);
    move = (s) => {
      let c = snap(eff(s.load) * up);
      if (heavier && !s.backoff && c.eff < eff(rec.load) && s.reps <= planned.reps) c = { logged: rec.load, eff: eff(rec.load) };
      return c.eff > eff(s.load) + 1e-9 ? c.logged : s.load;
    };
    text = `${went} beat the plan, so the rest of the pyramid goes up.`;
  } else if (ratio < 1 - one * 0.95) {
    if (ratio >= 1 - one * 1.6) {
      // Short by one rep: one step lighter, and not at all when the next
      // weight down is a big jump (dumbbells).
      move = (s) => { const c = below(eff(s.load)); return c.eff >= eff(s.load) * 0.96 ? c.logged : s.load; };
      text = `${went} was a rep short, so the rest drop one step.`;
    } else {
      const down = Math.max(0.8, ratio + one * 0.75);
      move = (s) => snap(eff(s.load) * down).logged;
      text = `${went} came in well under the plan, so the rest of the pyramid comes down.`;
    }
  }
  if (!move) return plan;
  let changed = false;
  const sets = plan.sets.map((s) => {
    if (s.index <= rec.index) return s;
    const load = move(s);
    if (load === s.load) return s;
    changed = true;
    return { ...s, load, adjusted: true };
  });
  return changed ? { ...plan, sets, text: `${text}${nextText(sets, rec.index, ex)}` } : plan;
}
