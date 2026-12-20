// Session state for the Train screen. No DOM here, so it's testable in Node.
// Every number comes from engine/prescribe.js; this file only keeps track of
// which set you're on and turns the finished session into sheet rows.
import { newModel, updateModel, loadFor, defaultK, e1rm } from "../engine/model.js";
import { prescribe, recalcRemaining, ladderFor, aimReps, toEffective } from "../engine/prescribe.js";
import { targetRir, deloadSets } from "../engine/meso.js";
import { planExercise as brainPlanExercise } from "../engine/brain.js";
import { ENGINE_VERSION } from "../engine/index.js";

export const modelFor = (models, id, side = "both") => models[`${id}|${side}`];

function modelsForExercise(models, ex) {
  const L = modelFor(models, ex.id, "L"), R = modelFor(models, ex.id, "R");
  if (ex.unilateral && (L || R)) return { models: { ...(L ? { L } : {}), ...(R ? { R } : {}) } };
  const both = modelFor(models, ex.id) ?? L ?? R;
  return both ? { model: both } : {};
}

const lastLoadOf = (m) => (m?.obs?.length ? m.obs[m.obs.length - 1].load : null);

// A first guess from the weight in your old program: assume it was meant for
// the middle of the rep range with a couple of reps left (spec §6.3 lite;
// Phase 5 adds the full cold-start estimate).
export function coldModel(ex, programWeight, repRange) {
  const k = defaultK(ex.kClass);
  const mid = aimReps(repRange);
  return newModel(ex.id, { kClass: ex.kClass, k, e1rm: programWeight * (1 + (mid + 2) / k), sd: 0.15 });
}

export function planExercise({ slot, ex, models, date, weekInfo, bodyweight, policy, gymProfile, rir = null, seed = null, presized = false }) {
  const baseRir = rir ?? targetRir(weekInfo, ex);
  const sets = weekInfo.deload && !presized ? deloadSets(slot.sets) : slot.sets;
  const common = { exercise: ex, repRange: slot.repRange, rir: baseRir, sets, date, bodyweight, policy, gymProfile, deload: weekInfo.deload };
  const found = modelsForExercise(models, ex);
  if (found.model || found.models) {
    const plan = prescribe({ ...common, ...found, lastLoad: lastLoadOf(found.model ?? Object.values(found.models)[0]) });
    if (!plan.needsCalibration && !plan.needsBodyweight) return { plan, mode: "coached", ...found };
    if (plan.needsBodyweight) return { plan: null, mode: "manual", note: "Log your bodyweight in the classic view so weighted dips and pull-ups can be coached." };
  }
  // A starting point the coach gave for this exercise (its estimate from
  // related lifts), else the weight in your old program.
  if (seed?.load > 0 && !["bodyweight-plus", "assisted"].includes(ex.loadType)) {
    const k = defaultK(ex.kClass);
    const model = newModel(ex.id, { kClass: ex.kClass, k, e1rm: seed.load * (1 + (seed.reps + (seed.rir ?? 2)) / k), sd: 0.15 });
    const plan = prescribe({ ...common, model, rir: baseRir + 1 });
    if (!plan.needsCalibration) {
      plan.text = `Starting from your coach's estimate (${seed.load} × ${seed.reps}). Set 1 checks it with a rep to spare; the rest adjust to how it goes.`;
      return { plan, mode: "calibrating", model };
    }
  }
  if (slot.programWeight > 0 && !["bodyweight-plus", "assisted"].includes(ex.loadType)) {
    const model = coldModel(ex, slot.programWeight, slot.repRange);
    const plan = prescribe({ ...common, model, rir: baseRir + 1 });
    plan.text = "First time with the new coach on this one, so set 1 starts light and checks the weight. The rest of the sets adjust to it.";
    return { plan, mode: "calibrating", model };
  }
  return { plan: null, mode: "manual", note: "No history yet. Pick a weight you could do for the top of the range with a few reps left; set 1 calibrates the rest." };
}

// The brain's decision for one exercise as a plan the Train screen and the
// in-session recalculation understand.
export function decisionToPlan(d, { ex, rir, models: found = {}, bodyweight = null }) {
  const m = found.model ?? null;
  let side = null;
  if (found.models) {
    const live = Object.entries(found.models).filter(([, x]) => x?.logE1rm != null).sort((a, b) => a[1].logE1rm - b[1].logE1rm);
    side = live[0]?.[0] ?? null;
  }
  const model = m ?? (side ? found.models[side] : null);
  const sets = d.sets.map((x) => ({ index: x.index, load: x.load, reps: x.reps, rir: x.rir, last: !!x.last, ...(x.backoff ? { backoff: true } : {}), ...(x.test ? { test: true } : {}) }));
  return {
    load: d.load, effLoad: toEffective(ex, d.load, bodyweight ?? 0), sets, lever: d.lever, technique: d.reason?.technique ?? null,
    reason: { ...d.reason, rir, baseRir: rir, e1rm: model?.logE1rm != null ? Math.round(e1rm(model) * 10) / 10 : null, changePct: null, load: d.load, side, outOfRange: false },
    text: d.text,
  };
}

// Plan one exercise through the brain (levers, effort, sets). Falls back to
// the cold start when there's no history. ctx: { sets, block, directives }.
export function planOne({ slot, ex, models, date, weekInfo, bodyweight = null, policy = "balanced", gymProfile = null, ctx, nSets = null, decided = null }) {
  const found = modelsForExercise(models, ex);
  const it = decided ?? brainPlanExercise({ ex, slot, nSets: nSets ?? slot.sets, date, sets: ctx.sets, models, block: ctx.block, directives: ctx.directives, gymProfile, bodyweight });
  const d = it.decision;
  if (d.lever === "calibrate" || !d.sets?.length) {
    const p = planExercise({ slot: { ...slot, sets: it.sets, repRange: it.repRange }, ex, models, date, weekInfo, bodyweight, policy, gymProfile, rir: it.rir, seed: ctx.directives?.seeds?.[ex.id] ?? null, presized: true });
    return { ...p, rir: it.rir, repRange: it.repRange, sets: p.plan?.sets.length ?? it.sets, lever: "calibrate", label: "Calibrate", tempo: it.tempo ?? null, restSec: it.restSec ?? null };
  }
  const plan = decisionToPlan(d, { ex, rir: it.rir, models: found, bodyweight });
  // A test set snaps today's estimate to what you actually do (gainCap 1 on set 1).
  const mode = d.reason?.test ? "calibrating" : "coached";
  return { plan, mode, ...found, rir: it.rir, repRange: it.repRange, sets: plan.sets.length, lever: d.lever, label: d.reason?.test ? "Test set" : it.label, tempo: it.tempo ?? null, restSec: it.restSec ?? null };
}

export function buildSession({ day, index, models, date, weekInfo, bodyweight = null, policy = "balanced", gymProfile = null, brain = null, ctx = null }) {
  if (brain) return buildFromBrain({ day, index, models, date, bodyweight, policy, gymProfile, brain, ctx });
  const exercises = day.exercises.map((slot, i) => {
    const ex = slot.exerciseId ? index.byId.get(slot.exerciseId) : null;
    const slotIndex = slot.origIndex ?? i;
    if (!ex) return { i, slotIndex, slot, name: slot.name, ex: null, mode: "manual", plan: null, logged: [], sets: slot.sets, note: "This exercise isn't in the catalog yet, so it's logged without coaching." };
    const p = planExercise({ slot, ex, models, date, weekInfo, bodyweight, policy, gymProfile });
    return { i, slotIndex, slot, name: slot.name, ex, ...p, logged: [], sets: p.plan?.sets.length ?? slot.sets };
  });
  return {
    date, dayKey: day.key, dayLabel: day.label, sessionKey: `${date}_${day.key}`,
    weekInfo, exercises, cur: 0, bodyweight, policy, gymProfile, startedAt: null, saved: false,
  };
}

// A session from the brain's plan (engine/brain.js planDay): exercise order,
// set counts, levers, supersets and add-ons all come from it.
function buildFromBrain({ day, index, models, date, bodyweight, policy, gymProfile, brain, ctx }) {
  const weekInfo = brain.weekInfo;
  // Superset partners share a group number (positions shift when exercises
  // are added, moved or skipped; the group doesn't).
  const group = new Map();
  (brain.supersets ?? []).forEach(([a, b], n) => { group.set(a, n + 1); group.set(b, n + 1); });
  const exercises = brain.exercises.map((it, pos) => {
    const slot = { ...it.slot, sets: it.sets, repRange: it.repRange ?? it.slot.repRange };
    const base = { i: pos, slotIndex: it.slotIndex, slot, name: it.slot.name, logged: [], ...(it.addOn ? { addOn: it.addOn } : {}),
      ...(group.has(it.key) ? { superset: group.get(it.key) } : {}) };
    if (!it.ex) return { ...base, ex: null, mode: "manual", plan: null, sets: slot.sets, note: "This exercise isn't in the catalog yet, so it's logged without coaching." };
    const p = planOne({ slot, ex: it.ex, models, date, weekInfo, bodyweight, policy, gymProfile, ctx, decided: it });
    return { ...base, ex: it.ex, ...p, slot: { ...slot, sets: p.sets } };
  });
  return {
    date, dayKey: day.key, dayLabel: day.label, sessionKey: `${date}_${day.key}`,
    weekInfo, block: brain.block, minutes: brain.minutes, budget: brain.budget, exercises, cur: 0, bodyweight, policy, gymProfile, startedAt: null, saved: false,
    engine: "brain",
  };
}

export const isDone = (e) => e.logged.length >= e.sets;

// The plan asked for myo-reps or partials after the last set, the last set
// is in, and they haven't been logged or skipped yet.
export const techniquePending = (e) => !!(e?.plan?.technique && !e.stopped && !e.techDone && e.logged.length && isDone(e));

// Log the technique after the last set: reps per mini-set (myo-reps) or
// partial reps, or skipped. Saved in the exercise's note (not as sets, so
// short mini-sets never read as a weak set to the strength model).
export function logTechnique(session, exIdx, { reps = [], skipped = false } = {}) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e?.plan?.technique) return s;
  const clean = reps.map((r) => Math.round(Number(r))).filter((r) => r > 0);
  e.techDone = { kind: e.plan.technique, reps: skipped ? [] : clean, skipped: skipped || !clean.length, load: e.logged[e.logged.length - 1]?.load ?? null };
  if (s.cur === exIdx) {
    const partner = partnerOf(s, exIdx);
    s.cur = partner != null && !isDone(s.exercises[partner]) ? partner : nextUndone(s, exIdx);
  }
  return s;
}

// "Myo-reps after the last set: 4+4+3" for the notes column.
export function techniqueText(e) {
  const t = e?.techDone;
  if (!t) return "";
  const name = t.kind === "myo-reps" ? "Myo-reps" : "Partials";
  if (t.skipped) return `${name} skipped`;
  return `${name} after the last set${t.load != null ? ` at ${t.load}` : ""}: ${t.reps.join("+")}`;
}

// The other half of an exercise's superset, if it has one.
export function partnerOf(s, i) {
  const e = s.exercises[i];
  if (!e?.superset) return null;
  const j = s.exercises.findIndex((x, k) => k !== i && x.superset === e.superset);
  return j >= 0 ? j : null;
}

export function currentSetIndex(e) {
  return e.logged.length;
}

// What the screen should show for the set you're on.
export function target(e) {
  const si = currentSetIndex(e);
  if (e.plan?.sets?.[si]) return e.plan.sets[si];
  const prev = e.logged[e.logged.length - 1];
  return { index: si, load: prev?.load ?? e.slot.programWeight ?? null, reps: prev ? Math.min(prev.reps?.L ?? prev.reps, prev.reps?.R ?? prev.reps) : e.slot.repRange[1], rir: e.plan?.reason?.rir ?? 2 };
}

const repsMin = (reps) => (typeof reps === "object" ? Math.min(reps.L, reps.R) : reps);

// Did a logged set match or beat its prescription? Same or more weight, and
// at least as many reps; or, if you went closer to failure than asked, at
// least as many reps plus reps-in-reserve as planned.
export function metOrBeat(rec, planned) {
  if (!planned || Number(rec.load) < Number(planned.load)) return false;
  const reps = repsMin(rec.reps);
  if (reps < planned.reps) return false;
  const rir = Number(rec.rir), prir = Number(planned.rir);
  if (!Number.isFinite(rir) || !Number.isFinite(prir) || rir >= prir) return true;
  return reps + rir >= planned.reps + prir;
}

// Keep each remaining set at or above what you were shown before the set
// you just beat; increases from the recalculation still go through.
export function noLowerThan(plan, before, rec, planned, ex) {
  if (!plan?.sets || !before?.sets) return plan;
  let held = false;
  const sets = plan.sets.map((s) => {
    const old = before.sets.find((x) => x.index === s.index);
    if (!old || s.index <= rec.index) return s;
    if (s.load < old.load || (s.load === old.load && s.reps < old.reps)) { held = true; return { ...old }; }
    return s;
  });
  if (!held) return plan;
  const unit = ex?.loadType === "dumbbell-pair" ? " lb each hand" : " lb";
  const next = sets.find((s) => s.index > rec.index);
  const beat = repsMin(rec.reps) > planned.reps || Number(rec.load) > Number(planned.load);
  const text = `${rec.load}×${repsMin(rec.reps)} ${beat ? "beat" : "matched"} today's plan (${planned.load}×${planned.reps}), so the rest stay at least where they were.${next ? ` Next: ${next.load}${unit} for ${next.reps}.` : ""}`;
  return { ...plan, sets, text };
}

// How far a set landed from its plan, in reps (a rating you gave counts:
// 10 reps with 3 left against a plan of 10 with 1 left is +2).
export function planGap(rec, planned) {
  let d = repsMin(rec.reps) - planned.reps;
  const rir = Number(rec.rir), prir = Number(planned.rir);
  if (rec.rir != null && rec.rir !== "" && Number.isFinite(rir) && Number.isFinite(prir)) d += rir - prir;
  return d;
}

// Adjust the sets you haven't done from how this one went against today's
// plan. Within a rep either way: nothing changes. Two or three reps over:
// one more rep on the remaining sets at this weight. Two or three under: one
// fewer (or a lighter back-off if that drops below the range).
export function adjustFromPlan(plan, rec, planned, repRange, ex) {
  const d = planGap(rec, planned);
  if (Math.abs(d) <= 1) return plan;
  const [lo, hi] = repRange ?? [1, 99];
  const step = d > 0 ? 1 : -1;
  const sets = plan.sets.map((s) => {
    if (s.index <= rec.index || Number(s.load) !== Number(planned.load)) return s;
    const reps = Math.max(1, Math.min(hi + 3, s.reps + step));
    return reps === s.reps ? s : { ...s, reps, adjusted: true };
  });
  // Falling under the range: the weight needs to change, which is the
  // strength model's job (it picks a lighter load that fits).
  if (sets.some((s) => s.adjusted && s.reps < lo - 1)) return null;
  const unit = ex?.loadType === "dumbbell-pair" ? " lb each hand" : " lb";
  const next = sets.find((s) => s.index > rec.index);
  const text = d > 0
    ? `${rec.load}×${repsMin(rec.reps)} beat today's plan (${planned.load}×${planned.reps}) by ${d}, so one more rep on the rest.${next ? ` Next: ${next.load}${unit} for ${next.reps}.` : ""}`
    : `${rec.load}×${repsMin(rec.reps)} came in ${-d} under today's plan (${planned.load}×${planned.reps}), so one fewer on the rest.${next ? ` Next: ${next.load}${unit} for ${next.reps}.` : ""}`;
  return { ...plan, sets, text };
}

// Pyramid sets climb in weight, so the usual "same load, ±1 rep" and
// strength-model re-plans would flatten them. Instead the rest of the
// pyramid keeps its reps and moves its weights by how far this set beat or
// missed its target (2+ reps off). Matching or beating never lowers them.
export function adjustPyramid(plan, rec, planned, ex, { bodyweight = 0, gymProfile = null } = {}) {
  const d = planGap(rec, planned);
  if (Math.abs(d) <= 1 && Number(rec.load) === Number(planned.load)) return plan;
  const k = defaultK(ex.kClass);
  const rir = Number.isFinite(Number(rec.rir)) && rec.rir !== "" && rec.rir != null ? Number(rec.rir) : planned.rir;
  const shown = toEffective(ex, Number(rec.load), bodyweight) * (1 + (repsMin(rec.reps) + rir) / k);
  const wanted = toEffective(ex, Number(planned.load), bodyweight) * (1 + (planned.reps + planned.rir) / k);
  let ratio = shown / wanted;
  // Beat it with more weight (same reps) or by 2+ reps: the rest go up.
  // Within a rep at the planned weight: nothing changes.
  if (ratio >= 1 && d <= 1 && Number(rec.load) <= Number(planned.load)) return plan;
  ratio = Math.max(0.8, Math.min(1.1, ratio));
  const lad = ladderFor(ex, gymProfile).map((v) => ({ logged: v, eff: toEffective(ex, v, bodyweight) })).filter((c) => c.eff > 0).sort((a, b) => a.eff - b.eff);
  const snap = (ideal) => { let best = lad[0]; for (const c of lad) if (c.eff <= ideal + 1e-9) best = c; return best?.logged; };
  const heavier = Number(rec.load) > Number(planned.load) && repsMin(rec.reps) >= planned.reps;
  const sets = plan.sets.map((s) => {
    if (s.index <= rec.index) return s;
    let load = snap(toEffective(ex, Number(s.load), bodyweight) * ratio) ?? s.load;
    // Beating never lowers a later set; a heavier set than planned lifts
    // every climbing set after it to at least that weight.
    if (ratio >= 1 && Number(load) < Number(s.load)) load = s.load;
    if (heavier && !s.backoff && Number(load) < Number(rec.load) && s.reps <= planned.reps) load = rec.load;
    return load === s.load ? s : { ...s, load, adjusted: true };
  });
  const next = sets.find((s) => s.index > rec.index);
  const unit = ex?.loadType === "dumbbell-pair" ? " lb each hand" : " lb";
  const text = ratio > 1
    ? `${rec.load}×${repsMin(rec.reps)} beat the plan, so the rest of the pyramid goes up.${next ? ` Next: ${next.load}${unit} for ${next.reps}.` : ""}`
    : `${rec.load}×${repsMin(rec.reps)} came in under the plan, so the rest of the pyramid comes down a little.${next ? ` Next: ${next.load}${unit} for ${next.reps}.` : ""}`;
  return { ...plan, sets, text };
}

// Log a set and recompute the sets that haven't started.
export function logSet(session, exIdx, entry, now = null) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!s.startedAt) s.startedAt = now;
  const si = entry.index ?? currentSetIndex(e);
  const planned = e.plan?.sets?.[si] ?? null;
  const rec = {
    index: si, load: Number(entry.load), reps: entry.reps, rir: entry.rir,
    plannedLoad: planned?.load ?? null, plannedReps: planned?.reps ?? null, plannedRir: planned?.rir ?? null,
  };
  e.logged = [...e.logged.filter((l) => l.index !== si), rec].sort((a, b) => a.index - b.index);

  if (e.ex && e.logged.length < e.sets) {
    const loggedSets = e.logged.map((l) => ({ index: l.index, load: l.load, reps: repsMin(l.reps), rir: l.rir }));
    const common = { exercise: e.ex, loggedSets, date: s.date, repRange: e.slot.repRange, bodyweight: s.bodyweight, gymProfile: s.gymProfile };
    const asPlanned = planned && Number(rec.load) === Number(planned.load) && repsMin(rec.reps) === planned.reps && (rec.rir == null || rec.rir === planned.rir);
    if (e.plan?.reason?.pyramid && planned && e.mode !== "manual") {
      if (!asPlanned) e.plan = adjustPyramid(e.plan, rec, planned, e.ex, { bodyweight: s.bodyweight ?? 0, gymProfile: s.gymProfile });
    } else if (asPlanned && e.plan && e.mode !== "manual") {
      // The set went exactly as prescribed, so the prediction was right and
      // the sets you were already shown stand. Re-running the model here only
      // moves numbers on rounding (9 → 8 reps) or swaps the load late in the
      // exercise, which reads as the app changing its mind for no reason.
    } else if (e.plan && e.mode === "coached" && planned && !planned.test && Number(rec.load) === Number(planned.load) && Math.abs(planGap(rec, planned)) <= 3) {
      // Same weight as planned and within 3 reps of it: judge the set against
      // today's plan, not the long-term strength model.
      e.plan = adjustFromPlan(e.plan, rec, planned, e.slot.repRange, e.ex)
        ?? recalcRemaining({ ...common, plan: e.plan, model: e.model, models: e.models, gainCap: 0.5 });
    } else if (e.plan && (e.mode === "coached" || e.mode === "calibrating")) {
      // Calibration sets snap the estimate to what you just did (spec §6.3).
      const before = e.plan;
      e.plan = recalcRemaining({ ...common, plan: e.plan, model: e.model, models: e.models, gainCap: e.mode === "calibrating" && si === 0 ? 1 : 0.5 });
      // Judge the set against what was prescribed for today, not the strength
      // model: matching or beating the plan never lowers the sets after it.
      if (planned && !planned.test && metOrBeat(rec, planned)) e.plan = noLowerThan(e.plan, before, rec, planned, e.ex);
    } else if (!e.plan && e.mode === "manual") {
      // First set on an unknown exercise: build a model from it, then coach the rest.
      let m = newModel(e.ex.id, { kClass: e.ex.kClass });
      const eff = toEffective(e.ex, rec.load, s.bodyweight ?? 0);
      m = updateModel(m, { load: eff, reps: repsMin(rec.reps), rir: rec.rir, setIndex: si, date: s.date });
      const p = prescribe({ model: { ...m, lastExposure: s.date }, exercise: e.ex, repRange: e.slot.repRange, rir: rec.rir, sets: e.sets, date: s.date, bodyweight: s.bodyweight });
      if (!p.needsCalibration && !p.needsBodyweight) {
        p.sets = p.sets.map((x, i) => (i <= si ? { ...x, load: rec.load, reps: repsMin(rec.reps) } : x));
        p.text = "Set 1 calibrated this exercise; the rest of today is coached from it.";
        e.plan = p; e.mode = "calibrating"; e.model = m;
      }
    }
  }
  // A technique after the last set (myo-reps, partials): stay on this
  // exercise so it can be logged before moving on.
  if (techniquePending(e)) { s.cur = exIdx; return s; }
  // Supersets alternate: after a set of one, go to the other if it has sets left.
  const partner = partnerOf(s, exIdx);
  if (partner != null && !isDone(s.exercises[partner])) s.cur = partner;
  else if (isDone(e)) s.cur = nextUndone(s, exIdx);
  return s;
}

const validNumbers = (list) => Array.isArray(list) && list.length > 0 && list.every((x) => Number(x.load) >= 0 && Number(x.reps) >= 1);

// Coach-given numbers for the sets you haven't done. If there's no strength
// model yet, the first set seeds one, and every set after adapts to what you
// actually log (same as a calibration set).
export function coachNumbers(e, numbers, { bodyweight = null, note = null } = {}) {
  const done = e.logged.map((l) => ({ index: l.index, load: l.load, reps: repsMin(l.reps), rir: l.rir }));
  const start = done.length;
  const baseRir = e.plan?.reason?.rir ?? 2;
  const sets = [
    ...done.map((d) => ({ ...d, last: false })),
    ...numbers.map((n, j) => ({ index: start + j, load: Number(n.load), reps: Math.round(Number(n.reps)), rir: n.rir != null ? Number(n.rir) : baseRir, last: false })),
  ];
  sets[sets.length - 1].last = true;
  const first = sets[start];
  let { model, models, mode } = e;
  if (!model && !models && e.ex) {
    const k = defaultK(e.ex.kClass);
    const eff = toEffective(e.ex, first.load, bodyweight ?? 0);
    model = eff > 0 ? newModel(e.ex.id, { kClass: e.ex.kClass, k, e1rm: eff * (1 + (first.reps + first.rir) / k), sd: 0.15 }) : null;
    mode = model ? "calibrating" : "manual";
  } else if (mode === "manual") mode = "calibrating";
  const plan = {
    load: first.load, effLoad: first.load, sets,
    reason: { ...(e.plan?.reason ?? {}), rir: first.rir, baseRir, aimReps: first.reps, load: first.load, changePct: null, e1rm: e.plan?.reason?.e1rm ?? null, outOfRange: false },
    text: note || "Your coach's numbers. Sets after this one adjust to how it actually goes.",
  };
  return { ...e, plan, model, models, mode, sets: sets.length, coachSet: true };
}

export function nextUndone(s, from) {
  const n = s.exercises.length;
  for (let k = 1; k <= n; k++) {
    const j = (from + k) % n;
    if (!isDone(s.exercises[j])) return j;
  }
  return from;
}

export const sessionDone = (s) => s.exercises.every(isDone);
export const anyLogged = (s) => s.exercises.some((e) => e.logged.length);

// What goes in the Notes column for an exercise: the lifter's note, and
// "Stopped after 2 of 3 sets" when they ended it early, so a short exercise
// reads as a decision rather than an unfinished workout.
export function exerciseNoteText(e) {
  const note = String(e.userNote ?? "").trim();
  const stop = e.stopped && e.logged.length ? `Stopped after ${e.logged.length} of ${e.stopped.of} sets` : "";
  const base = stop && note ? `${stop}: ${note}` : stop || note;
  const tech = techniqueText(e);
  return [tech, base].filter(Boolean).join(". ");
}

// The workout note, plus a line for any exercise stopped before its first
// set (it has no rows of its own to carry a note).
export function sessionNoteText(s) {
  const parts = [String(s.workoutNote ?? "").trim()];
  for (const e of s.exercises) {
    if (e.stopped && !e.logged.length) parts.push(`Skipped ${e.ex?.name ?? e.name}${e.userNote ? `: ${String(e.userNote).trim()}` : ""}`);
  }
  return parts.filter(Boolean).join(" · ");
}

// End an exercise with the sets done so far (or skip it if none), with an
// optional reason. It then counts as done, so the workout can finish clean.
export function stopExercise(session, exIdx, note = null) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e) return s;
  e.stopped = { of: e.stopped?.of ?? e.sets };
  if (note != null) e.userNote = String(note).trim();
  e.sets = e.logged.length;
  if (isDone(e) && s.cur === exIdx) s.cur = nextUndone(s, exIdx);
  return s;
}

// Undo a stop: the exercise gets its original set count back.
export function resumeExercise(session, exIdx) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e?.stopped) return s;
  e.sets = Math.max(e.stopped.of, e.logged.length + 1);
  delete e.stopped;
  s.cur = exIdx;
  return s;
}

// One more set than planned, right from the Train screen. The new set copies
// the last one (planned or done) and becomes the last set, so in rep-target
// mode it's the max-reps one. Works on a finished or stopped exercise too.
export function addSet(session, exIdx) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e) return s;
  if (e.stopped) { e.sets = e.logged.length; delete e.stopped; }
  const at = e.sets;
  if (e.plan?.sets) {
    const lastPlan = e.plan.sets[e.plan.sets.length - 1];
    const lastDone = e.logged[e.logged.length - 1];
    const src = lastDone && (!lastPlan || lastDone.index >= lastPlan.index)
      ? { load: lastDone.load, reps: repsMin(lastDone.reps), rir: lastDone.plannedRir ?? lastDone.rir ?? lastPlan?.rir ?? 2 }
      : lastPlan;
    const sets = e.plan.sets.filter((x) => x.index < at).map(({ last: _l, ...x }) => ({ ...x, last: false }));
    sets.push({ index: at, load: src?.load ?? null, reps: src?.reps ?? e.slot?.repRange?.[1] ?? 10, rir: src?.rir ?? 2, last: true, added: true });
    e.plan = { ...e.plan, sets };
  }
  e.sets = at + 1;
  e.slot = { ...e.slot, sets: e.sets };
  s.cur = exIdx;
  return s;
}

// Take a set out: a logged one (later sets move up a number) or, if it
// hasn't been done, one planned set off the end. Never below one set.
export function removeSet(session, exIdx, index = null) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e) return s;
  const logged = index != null && e.logged.some((l) => l.index === index);
  if (!logged && e.sets <= Math.max(1, e.logged.length)) return s;
  const drop = logged ? index : e.sets - 1;
  e.logged = e.logged.filter((l) => l.index !== drop).map((l) => (l.index > drop ? { ...l, index: l.index - 1 } : l));
  if (e.plan?.sets) {
    const sets = e.plan.sets.filter((x) => x.index !== drop).map((x) => (x.index > drop ? { ...x, index: x.index - 1 } : x));
    if (sets.length) sets.forEach((x, i) => { x.last = i === sets.length - 1; });
    e.plan = { ...e.plan, sets };
  }
  e.sets = Math.max(1, e.sets - 1, e.logged.length);
  if (e.stopped) e.sets = e.logged.length;
  e.slot = { ...e.slot, sets: e.sets };
  return s;
}

// ── Sets written in a note ─────────────────────────────────────────────────
// "Did like 3 sets of 110x8 at an eccentric tempo of 4. Then 1 set of 110x10.
// Then 1 set of 130x7" → 110×8 ×3, 110×10, 130×7, in the order written.
// Understands "N sets of LxR", "LxR for N sets", "LxR x N", "N x R at L",
// "R reps at L", and a bare "LxR" (one set). Words one–ten work as counts.
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, single: 1 };
const N = String.raw`(\d+(?:\.\d+)?)`;
const CNT = String.raw`(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|single)`;
const X = String.raw`\s*(?:lbs?|#)?\s*[x×*]\s*`;
const SIDE = String.raw`(?:\s*(?:lbs?|#))?(?:\s+(?:on\s+)?(?:each|per|a)\s+(?:side|arm|leg))?`;
const TIMES = String.raw`(?:\s+(?:${CNT.slice(1, -1)})\s+times)?`;
const SIDE_AFTER = /^\s*(?:lbs?|#)?\s*(?:on\s+)?(?:each|per|a)\s+(?:side|arm|leg)\b/i;
const PATTERNS = [
  // 3 sets of 110x8
  { re: new RegExp(String.raw`\b${CNT}\s+(?:more\s+)?(?:working\s+)?sets?\s+(?:of|at|@)\s+${N}${X}${N}\b`, "gi"), f: (m) => [m[1], m[2], m[3]] },
  // 110x8 for 3 sets / 110x8 x3 / 110x8 3 times
  { re: new RegExp(String.raw`\b${N}${X}${N}${SIDE}\s*(?:(?:for|,)\s*${CNT}\s+sets?|[x×]\s*(\d+)(?!\s*(?:lb|\d))|${CNT}\s+times)\b`, "gi"), f: (m) => [m[3] ?? m[4] ?? m[5], m[1], m[2]] },
  // 3x8 at 110
  { re: new RegExp(String.raw`\b(\d+)\s*[x×]\s*(\d+)\s*(?:at|@|with)\s*${N}`, "gi"), f: (m) => [m[1], m[3], m[2]] },
  // four sets for 10 reps at 115 (each side) (four times)
  { re: new RegExp(String.raw`\b${CNT}\s+(?:more\s+)?(?:working\s+)?sets?\s*(?:of|for|at|@|x|×|,)?\s*(\d+)\s+reps?\s+(?:at|@|with)\s+${N}${SIDE}${TIMES}`, "gi"), f: (m) => [m[1], m[3], m[2]] },
  // 10 reps at 115 (each side) four times / for 4 sets / x4
  { re: new RegExp(String.raw`\b(\d+)\s+reps?\s+(?:at|@|with)\s+${N}${SIDE}\s*(?:(?:for|,)\s*${CNT}\s+sets?|${CNT}\s+times|[x×]\s*(\d+)(?!\s*(?:lb|\d)))`, "gi"), f: (m) => [m[3] ?? m[4] ?? m[5], m[2], m[1]] },
  // 8 reps at 110
  { re: new RegExp(String.raw`\b(\d+)\s+reps?\s+(?:at|@|with)\s+${N}`, "gi"), f: (m) => [1, m[2], m[1]] },
  // 110x8
  { re: new RegExp(String.raw`\b${N}${X}${N}\b`, "gi"), f: (m) => [1, m[1], m[2]] },
];
const count = (c) => (c == null ? 1 : WORDS[String(c).toLowerCase()] ?? Number(c));

// "150x7 x6 x7", "150x7/6/7", "150x7, 6, 7": one weight, a rep per set.
// "110x8 x3" stays 3 sets of 8 unless the note says how many sets there were
// ("two sets 150x7 x6") and that count matches a list of reps instead.
const CHAIN = new RegExp(String.raw`\b${N}${X}(\d+)((?:\s*[x×/]\s*\d+(?!\s*(?:lbs?|#)|\s*(?:sets?|reps?|times)\b|\.\d|\d)|\s*,\s*\d+(?!\s*(?:lbs?|#)?\s*[x×]|\s*(?:sets?|reps?|times)\b|\.\d|\d))+)`, "gi");
const STATED = new RegExp(String.raw`\b${CNT}\s+(?:working\s+)?sets?\s*(?:of|:|,|-|—)?\s*$`, "i");
function repChains(src) {
  const out = [];
  for (const m of src.matchAll(CHAIN)) {
    const extras = [...m[3].matchAll(/([x×/,])\s*(\d+)/gi)];
    const stated = src.slice(Math.max(0, m.index - 30), m.index).match(STATED);
    const want = stated ? count(stated[1]) : null;
    const reps = [Number(m[2]), ...extras.map((x) => Number(x[2]))];
    const onlyX = extras.every((x) => /[x×]/i.test(x[1]));
    // A single "x3" after LxR is a set count, unless the stated set count says otherwise.
    if (onlyX && extras.length === 1 && (want == null || want === reps[1])) continue;
    if (want != null && want !== reps.length) continue;
    const L = Number(m[1]);
    if (!(L >= 0 && L <= 1500) || reps.some((r) => !(r >= 1 && r <= 60))) continue;
    const b = m.index + m[0].length;
    const perSide = SIDE_AFTER.test(src.slice(b));
    out.push({ a: m.index, b, sets: reps.map((r, i) => ({ at: m.index + i / 100, n: 1, load: L, reps: r, ...(perSide ? { perSide: true } : {}) })) });
  }
  return out;
}

export function parseNoteSets(text) {
  const src = String(text ?? "");
  const taken = [];
  const found = [];
  for (const c of repChains(src)) { taken.push([c.a, c.b]); found.push(...c.sets); }
  for (const { re, f } of PATTERNS) {
    for (const m of src.matchAll(re)) {
      const a = m.index, b = m.index + m[0].length;
      if (taken.some(([x, y]) => a < y && b > x)) continue;
      const [c, load, reps] = f(m);
      const n = count(c), L = Number(load), R = Number(reps);
      if (!(n >= 1 && n <= 12 && L >= 0 && L <= 1500 && Number.isInteger(R) && R >= 1 && R <= 60)) continue;
      taken.push([a, b]);
      const perSide = /\b(?:each|per|a)\s+(?:side|arm|leg)\b/i.test(m[0]) || SIDE_AFTER.test(src.slice(b));
      found.push({ at: a, n, load: L, reps: R, ...(perSide ? { perSide: true } : {}) });
    }
  }
  return found.sort((x, y) => x.at - y.at).flatMap((x) => Array.from({ length: x.n }, () => ({ load: x.load, reps: x.reps, ...(x.perSide ? { perSide: true } : {}) })));
}

// "Instead of this did a seated decline press for 4 sets…" / "did leg press
// instead" → "seated decline press": the note says the sets were a
// different exercise, so they shouldn't land on this one.
const SWAPS = [
  /\binstead\s+of\s+(?:this|that|it|these|those)\b[\s,]*(?:i\s+)?(?:did|do|went\s+with|used|switched\s+to|swapped\s+(?:to|for|in))\s+(.+)/i,
  /\b(?:did|went\s+with|used|switched\s+to|swapped\s+(?:to|for|in))\s+(.+?)\s+instead\b/i,
  /\b(?:switched|swapped)\s+(?:this\s+|it\s+)?(?:to|for)\s+(.+)/i,
];
export function parseNoteSwap(text) {
  const src = String(text ?? "");
  for (const re of SWAPS) {
    const m = src.match(re);
    if (!m) continue;
    const name = m[1]
      .split(/[.,;!?\n]|\s+(?:for|with|at|@|and|then|but|because|since|instead|x)\s+|\s+\d/i)[0]
      .replace(/^(?:a|an|the|some)\s+/i, "").trim();
    const words = name.split(/\s+/).filter(Boolean);
    if (!/[a-z]{3}/i.test(name) || words.length > 6 || /^(?:sets?|reps?|it|this|that)$/i.test(name)) continue;
    return name;
  }
  return null;
}

// Sets in the note that aren't what's logged yet (null if nothing to do).
export function noteSetsPending(e) {
  const sets = parseNoteSets(e?.userNote);
  if (!sets.length) return null;
  const same = sets.length === e.logged.length && sets.every((x, i) => Number(e.logged[i].load) === x.load && repsMin(e.logged[i].reps) === x.reps);
  return same ? null : sets;
}

// Log the sets from the note as this exercise's sets, replacing any logged
// ones; the exercise counts as done with exactly that many sets.
export function logFromNote(session, exIdx, sets) {
  const s = structuredClone(session);
  const e = s.exercises[exIdx];
  if (!e || !sets?.length) return s;
  const uni = !!e.ex?.unilateral;
  e.logged = sets.map((x, i) => {
    const p = e.plan?.sets?.[i] ?? null;
    return {
      index: i, load: x.load, reps: uni ? { L: x.reps, R: x.reps } : x.reps,
      // Fewer reps than planned at the planned weight means you ran out;
      // otherwise the plan's effort.
      rir: p && x.reps < p.reps && x.load === Number(p.load) ? 0 : p?.rir ?? e.plan?.reason?.rir ?? 2,
      plannedLoad: p?.load ?? null, plannedReps: p?.reps ?? null, plannedRir: p?.rir ?? null, fromNote: true,
    };
  });
  delete e.stopped;
  e.sets = sets.length;
  e.slot = { ...e.slot, sets: e.sets };
  if (e.plan?.sets) e.plan = { ...e.plan, sets: e.plan.sets.slice(0, e.sets) };
  if (!s.startedAt) s.startedAt = Date.now();
  if (s.cur === exIdx) s.cur = nextUndone(s, exIdx);
  return s;
}

export function setExerciseNote(session, exIdx, note) {
  const s = structuredClone(session);
  if (s.exercises[exIdx]) s.exercises[exIdx].userNote = String(note ?? "").trim();
  return s;
}

// Sheet rows: v2 columns A–J (unchanged) + v3 columns K–P, + Q workout note.
// Notes (G) carries the exercise note on each of its sets.
export function toRows(s) {
  const rows = [];
  const sNote = sessionNoteText(s);
  for (const e of s.exercises) {
    const note = exerciseNoteText(e);
    for (const l of e.logged) {
      const uni = typeof l.reps === "object";
      const weight = uni ? `L:${l.load}/R:${l.load}` : l.load;
      const reps = uni ? `L:${l.reps.L}/R:${l.reps.R}` : l.reps;
      const rpe = l.rir == null ? "" : String(Math.max(0, 10 - l.rir));
      rows.push([s.date, s.dayKey, e.name, l.index + 1, weight, reps, note, s.sessionKey, rpe, "1",
        e.ex?.id ?? "", l.plannedLoad ?? "", l.plannedReps ?? "", l.plannedRir ?? "", "", ENGINE_VERSION, sNote]);
    }
  }
  return rows;
}

// Earlier workouts that included this exercise, newest first, for the
// "Last time" sheet. Rows match on the saved exercise id, else on the name
// (resolved through the catalog so old v2 spellings still count). `resolve`
// is injected so this stays free of catalog imports in tests.
export function pastSessionsFor(rows, { id = null, name = "" } = {}, { excludeKey = null, limit = 3, resolve = null } = {}) {
  const want = String(name ?? "").trim().toLowerCase();
  const cache = new Map();
  const matches = (r) => {
    if (id && r.exerciseId) return r.exerciseId === id;
    const n = String(r.exercise ?? "").trim();
    if (n.toLowerCase() === want) return true;
    if (!id || !resolve) return false;
    if (!cache.has(n)) cache.set(n, resolve(n));
    return cache.get(n) === id;
  };
  const by = new Map();
  for (const r of rows ?? []) {
    if (!r?.date || !matches(r)) continue;
    const key = r.sessionKey || `${r.date}_${r.day}`;
    if (key === excludeKey) continue;
    if (!by.has(key)) by.set(key, { key, date: String(r.date).slice(0, 10), day: String(r.day ?? ""), name: String(r.exercise ?? ""), sets: [], note: "", sessionNote: "" });
    const s = by.get(key);
    const rpe = r.rpe === "" || r.rpe == null ? null : Number(r.rpe);
    s.sets.push({ set: Number(r.set) || s.sets.length + 1, weight: String(r.weight ?? ""), reps: String(r.reps ?? ""), rir: rpe == null || Number.isNaN(rpe) ? null : Math.max(0, 10 - rpe) });
    if (!s.note && String(r.notes ?? "").trim()) s.note = String(r.notes).trim();
    if (!s.sessionNote && String(r.sessionNote ?? "").trim()) s.sessionNote = String(r.sessionNote).trim();
  }
  const out = [...by.values()];
  out.forEach((s) => s.sets.sort((a, b) => a.set - b.set));
  out.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
  return out.slice(0, limit);
}

// Neighbouring loads for the edit stepper.
export function stepLoad(ex, load, dir, gymProfile = null) {
  if (!ex) return Math.max(0, Number(load || 0) + dir * 5);
  const lad = ladderFor(ex, gymProfile);
  const v = Number(load || 0);
  if (dir > 0) return lad.find((x) => x > v + 1e-9) ?? v;
  return [...lad].reverse().find((x) => x < v - 1e-9) ?? v;
}

export { loadFor };

// ── Coach proposals (applied only after the lifter taps Apply) ─────────────
export function describeChange(s, c, index) {
  // Names are captured when the proposal arrives (c.fromName / c.toName);
  // after it's applied the session has moved on, so looking them up again
  // would describe the new state ("swap X for X").
  const name = (i) => s.exercises[i]?.ex?.name ?? s.exercises[i]?.name ?? `exercise ${i + 1}`;
  const from = c.fromName ?? name(c.exerciseIndex);
  const scope = c.scope === "permanent" ? "from now on" : c.scope === "trial" ? `trial for ${c.trialSessions ?? 3} sessions` : "today only";
  const nums = (list) => (list ?? []).map((x) => `${x.load}×${x.reps}`).join(", ");
  switch (c.type) {
    case "switch_exercise": {
      const to = c.toName ?? c.newExercise?.name ?? index.byId.get(c.toExerciseId)?.name ?? c.toExerciseId;
      return `Swap ${from} for ${to} (${scope})${c.numbers?.length ? `: ${nums(c.numbers)}` : ""}`;
    }
    case "add_exercise": {
      const to = c.toName ?? c.newExercise?.name ?? index.byId.get(c.toExerciseId)?.name ?? c.toExerciseId;
      const n = c.numbers?.length || c.sets || 3;
      const where = c.toPosition != null && c.toPosition < s.exercises.length ? `, before ${c.beforeName ?? name(c.toPosition)}` : "";
      return `Add ${to}: ${c.numbers?.length ? nums(c.numbers) : `${n} sets`}${where} (${c.scope === "permanent" ? "today and in your program" : "today only"})`;
    }
    case "skip_exercise": return `Skip ${from}`;
    case "set_count": return `${from}: ${c.sets} sets (${scope})`;
    case "rep_range": return `${from}: ${c.repRange?.[0]}–${c.repRange?.[1]} reps (${scope})`;
    case "set_numbers": return `${from}: ${nums(c.numbers)}`;
    case "move_exercise": return `Move ${from} to position ${c.toPosition + 1}`;
    case "change_day": return `Switch today's workout to ${c.dayKey}`;
    default: return "Unknown change";
  }
}

export function validateChange(s, c, index, program) {
  const e = s.exercises[c.exerciseIndex];
  if (c.type === "change_day") return program.days.some((d) => d.key === c.dayKey) ? null : "That day isn't in your program.";
  if (c.type === "add_exercise") {
    if (!c.newExercise && !index.byId.has(c.toExerciseId)) return "That exercise isn't in the catalog.";
    if (c.numbers && !validNumbers(c.numbers)) return "Those sets need a weight and reps each.";
    if (c.repRange && !(Array.isArray(c.repRange) && c.repRange[0] >= 1 && c.repRange[1] >= c.repRange[0])) return "Invalid rep range.";
    return null;
  }
  if (!e) return "That exercise isn't in today's workout.";
  if (c.type === "switch_exercise") {
    if (!c.newExercise && !index.byId.has(c.toExerciseId)) return "That exercise isn't in the catalog.";
  }
  if (c.type === "set_count" && !(c.sets >= 1)) return "Invalid set count.";
  if (c.type === "rep_range" && !(Array.isArray(c.repRange) && c.repRange[0] >= 1 && c.repRange[1] >= c.repRange[0])) return "Invalid rep range.";
  if ((c.type === "set_numbers" || c.numbers) && !validNumbers(c.numbers)) return "Those sets need a weight and reps each.";
  if (c.type === "set_numbers" && !e.ex) return "That exercise isn't coached, so log it directly.";
  return null;
}

// Apply a list of changes to today's session (not the program).
export function applyChanges(session, changes, { index, models, ctx = null }) {
  let s = structuredClone(session);
  const wk = s.weekInfo;
  const replan = (e, slot) => {
    const ex = index.byId.get(slot.exerciseId);
    if (ctx && ex) {
      const p = planOne({ slot, ex, models, date: s.date, weekInfo: wk, bodyweight: s.bodyweight, policy: s.policy, gymProfile: s.gymProfile, ctx: { ...ctx, block: ctx.block ?? s.block }, nSets: slot.sets });
      return { ...e, slot: { ...slot, sets: p.sets }, ex, name: slot.name, ...p, model: p.model, models: p.models };
    }
    const p = planExercise({ slot, ex, models, date: s.date, weekInfo: wk, bodyweight: s.bodyweight, policy: s.policy, gymProfile: s.gymProfile });
    return { ...e, slot, ex, name: slot.name, ...p, model: p.model, models: p.models, sets: p.plan?.sets.length ?? slot.sets };
  };
  // Removals last so indices stay valid while applying the others.
  const ordered = [...changes].sort((a, b) => (a.type === "skip_exercise") - (b.type === "skip_exercise") || (b.exerciseIndex ?? 0) - (a.exerciseIndex ?? 0));
  for (const c of ordered) {
    const e = s.exercises[c.exerciseIndex];
    if (c.type === "switch_exercise" && e) {
      const ex = index.byId.get(c.toExerciseId);
      if (!ex) continue;
      // Sets already done stay with the old exercise; the new one gets the rest.
      const split = e.logged.length > 0;
      const { trial: _old, ...base } = e.slot;
      const slot = {
        ...base, name: ex.name, exerciseId: ex.id, repRange: ex.defaultRepRange, unilateral: !!ex.unilateral, programWeight: null,
        sets: split ? Math.max(1, e.sets - e.logged.length) : e.slot.sets, ...(c.trial ? { trial: c.trial } : {}),
      };
      let fresh = { ...replan(e, slot), logged: [], switchedFrom: e.ex?.name ?? e.name };
      if (validNumbers(c.numbers)) fresh = coachNumbers(fresh, c.numbers, { bodyweight: s.bodyweight, note: c.note });
      if (split) { e.sets = e.logged.length; s.exercises.splice(c.exerciseIndex + 1, 0, fresh); }
      else s.exercises[c.exerciseIndex] = fresh;
    } else if (c.type === "set_count" && e) {
      const n = Math.max(c.sets, e.logged.length);
      if (!e.ex) { e.sets = n; continue; }
      const fresh = replan(e, { ...e.slot, sets: n });
      s.exercises[c.exerciseIndex] = { ...fresh, logged: e.logged, sets: Math.max(n, e.logged.length) };
    } else if (c.type === "rep_range" && e?.ex) {
      const fresh = replan(e, { ...e.slot, repRange: c.repRange });
      s.exercises[c.exerciseIndex] = e.logged.length ? { ...e, slot: { ...e.slot, repRange: c.repRange } } : { ...fresh, logged: [] };
    } else if (c.type === "set_numbers" && e?.ex && validNumbers(c.numbers)) {
      s.exercises[c.exerciseIndex] = coachNumbers(e, c.numbers, { bodyweight: s.bodyweight, note: c.note });
    } else if (c.type === "skip_exercise" && e) {
      if (e.logged.length) e.sets = e.logged.length;
      else s.exercises.splice(c.exerciseIndex, 1);
    }
  }
  // Additions after everything that refers to today's positions.
  for (const c of changes.filter((x) => x.type === "add_exercise")) {
    const ex = index.byId.get(c.toExerciseId);
    if (!ex) continue;
    const n = validNumbers(c.numbers) ? c.numbers.length : Math.max(1, Math.min(8, Number(c.sets) || 3));
    const slot = {
      name: ex.name, exerciseId: ex.id, sets: n, repRange: Array.isArray(c.repRange) ? c.repRange : ex.defaultRepRange,
      unilateral: !!ex.unilateral, programWeight: null,
    };
    // slotIndex -1 = not in the program, so a later "permanent" change to it
    // can't rewrite some other slot. A permanent add gets its real index.
    let fresh = { ...replan({ logged: [] }, slot), logged: [], slotIndex: c.slotIndex ?? -1, added: true };
    if (validNumbers(c.numbers)) fresh = coachNumbers(fresh, c.numbers, { bodyweight: s.bodyweight, note: c.note });
    const at = c.toPosition != null ? Math.max(0, Math.min(Number(c.toPosition), s.exercises.length)) : s.exercises.length;
    s.exercises.splice(at, 0, fresh);
  }
  for (const c of changes.filter((x) => x.type === "move_exercise")) {
    const [moved] = s.exercises.splice(c.exerciseIndex, 1);
    if (moved) s.exercises.splice(Math.max(0, Math.min(c.toPosition, s.exercises.length)), 0, moved);
  }
  s.exercises = s.exercises.map((e, i) => ({ ...e, i }));
  const firstOpen = s.exercises.findIndex((e) => !isDone(e));
  s.cur = firstOpen >= 0 ? firstOpen : 0;
  return s;
}
