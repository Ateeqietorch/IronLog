// Program types (PROGRAM-TYPES-SPEC.md §2). Pure.
//
// A block has a type. The type changes how sets, reps, effort, tempo and
// rest are set, and what counts as progress, but every type keeps sets near
// failure and keeps the block shape (build weeks, then a deload).
//
// Rotating types doesn't add growth by itself (linear vs undulating
// periodization: no difference). Volume stays the default; the others are
// for joints, staleness, stalls and more ways to measure progress.

// context: which logged sets are comparable. Sets done at a different tempo
// (or with a stretch pause) aren't compared with standard sets.
export const PROGRAM_TYPES = Object.freeze({
  volume: {
    id: "volume", name: "Volume", short: "More sets over the block",
    about: "The default. Sets per muscle start near your minimum and climb toward your maximum; reps and weight climb inside each exercise's range.",
    progress: "Weekly hard sets, then reps at a weight.",
    setsFactor: 1, ranges: null, rir: null, tempoMode: "standard", context: "standard",
    rest: null, technique: null,
  },
  tempo: {
    id: "tempo", name: "Tempo / Control", short: "Slower lowering, pauses, lighter weights",
    about: "About three-quarters of the sets, each rep on a set tempo (usually 3 s down with a pause in the stretch). Good when a joint is cranky or a lift feels unsure.",
    progress: "Reps and weight at the same tempo. Never compared with normal-tempo sets.",
    setsFactor: 0.75, ranges: { compound: [6, 12], isolation: [8, 15] }, rir: [2, 1], tempoMode: "block", context: "tempo",
    rest: null, technique: null,
  },
  metabolic: {
    id: "metabolic", name: "Metabolic / Density", short: "Higher reps, shorter rest, myo-reps",
    about: "Isolation work in the 15–30 range with 60–90 s rest, and myo-reps after the last set on machines and cables. Compounds stay 8–12 with normal rest.",
    progress: "More total reps, or the same reps with less rest.",
    setsFactor: 1, ranges: { compound: [8, 12], isolation: [15, 30] }, rir: [2, 0], tempoMode: "standard", context: "standard",
    rest: { isolation: 75 }, technique: "myo-reps",
  },
  stretch: {
    id: "stretch", name: "Stretch", short: "Pauses in the stretch, lengthened partials",
    about: "Normal sets and reps with a 1–2 s pause where the muscle is stretched, and long-length partials after the last set on machines and cables.",
    progress: "Reps at a weight, plus partial reps.",
    setsFactor: 1, ranges: null, rir: null, tempoMode: "stretch", context: "stretch",
    rest: null, technique: "lengthened-partials",
  },
  strength: {
    id: "strength", name: "Strength base", short: "Heavier compounds, fewer sets",
    about: "Compounds at 5–8 reps with longer rest, isolation at 10–15 and fewer sets. A break from chasing pump that builds the strength later blocks use.",
    progress: "Estimated 1-rep max on your main compounds.",
    setsFactor: 0.8, ranges: { compound: [5, 8], isolation: [10, 15] }, rir: [3, 2], tempoMode: "standard", context: "standard",
    rest: { compound: 210 }, technique: null,
  },
});

export const TYPE_IDS = Object.freeze(Object.keys(PROGRAM_TYPES));
export const DEFAULT_TYPE = "volume";

// Day modes: a heavy day and a tempo day in the same week (undulating),
// instead of a whole block of one type. A program day is in a mode when its
// name says so ("Push A — Strength", "Push B — Tempo"), so the mode travels
// with the day through the sheet, the log and every device with no new
// storage. Strength days progress the weight (aim low in the range so the
// load moves up often); tempo days progress reps at a fixed tempo and only
// add weight at the top of the range. Tempo-day sets are their own context,
// never compared with normal-tempo sets.
export const DAY_MODES = Object.freeze({
  "strength-day": {
    id: "strength-day", name: "Strength day", short: "Heavy, fewer reps, add weight",
    about: "Heavier sets in a lower rep range with longer rest. Once every set reaches the top of the range, the weight goes up.",
    progress: "Weight on the bar.",
    setsFactor: 1, ranges: { compound: [5, 8], isolation: [6, 10] }, rir: null, tempoMode: "standard", context: "standard",
    rest: { compound: 180, isolation: 120 }, technique: null, policy: "load-first",
  },
  "tempo-day": {
    id: "tempo-day", name: "Tempo day", short: "Lighter, set tempo, add reps",
    about: "Lighter weights on a set tempo (slow lowering, pause in the stretch). Reps climb each week at the same weight; the weight only goes up at the top of the range.",
    progress: "Reps at the same tempo and weight. Never compared with strength-day sets.",
    setsFactor: 1, ranges: { compound: [8, 12], isolation: [10, 15] }, rir: null, tempoMode: "block", context: "tempo",
    rest: { compound: 120, isolation: 90 }, technique: null, policy: "reps-first",
  },
});

// The mode a day name puts it in, or null. Matches "Strength"/"Heavy" and
// "Tempo" as words anywhere in the day's key or label.
export function dayModeOf(name) {
  const v = String(name ?? "");
  if (/\btempo\b/i.test(v)) return "tempo-day";
  if (/\b(strength|heavy)\b/i.test(v)) return "strength-day";
  return null;
}

export const typeOf = (id) => PROGRAM_TYPES[id] ?? DAY_MODES[id] ?? PROGRAM_TYPES[DEFAULT_TYPE];

// Starting factor when moving an estimate from one context to another: about
// 12% less weight on a slow tempo, 7% less with a stretch pause. The
// calibration test set corrects it on the first session.
export const CONTEXT_FACTOR = Object.freeze({ standard: 1, tempo: 0.88, stretch: 0.93 });
export const convertLoad = (load, from, to) => load * (CONTEXT_FACTOR[to] ?? 1) / (CONTEXT_FACTOR[from] ?? 1);

// Reps in reserve for week w (1-based) of an N-week block. Volume and Stretch
// keep the original schedules; the others run linearly from start to end.
export function rirSchedule(typeId, weeks, base) {
  const t = typeOf(typeId);
  if (!t.rir) return base;
  const [a, b] = t.rir;
  return Array.from({ length: weeks }, (_, i) => Math.round(weeks === 1 ? b : a + ((b - a) * i) / (weeks - 1) + 1e-9));
}

// Which type was in force on a date. timeline: [{ from, type }] oldest first.
export function typeOn(timeline, date) {
  let t = DEFAULT_TYPE;
  for (const x of timeline ?? []) if (x.from && x.from <= date) t = x.type;
  return t;
}
export const contextOn = (timeline, date) => typeOf(typeOn(timeline, date)).context;

// The rep range for a type, or null to keep the exercise's own.
// Rehab / joint-care patterns keep their own (higher) rep range on every
// day and block type: the left inner thigh is still healing.
export const REHAB_PATTERNS = Object.freeze(["hip-adduction", "hip-abduction"]);
export function typeRange(typeId, ex) {
  const r = typeOf(typeId).ranges;
  if (!r) return null;
  if (REHAB_PATTERNS.includes(ex?.pattern)) return null;
  return ex?.kClass === "isolation" ? r.isolation : r.compound;
}

// Rest target in seconds for a type, or null for the usual default.
export function typeRest(typeId, ex) {
  const r = typeOf(typeId).rest;
  if (!r || !ex) return null;
  return ex.kClass === "isolation" ? r.isolation ?? null : r.compound ?? null;
}

// The type's technique for this exercise's last set, if it suits it:
// myo-reps and partials on machines and cables (isolation only for myo-reps).
export function typeTechnique(typeId, ex, allowed = {}) {
  const tech = typeOf(typeId).technique;
  if (!tech || !ex || allowed[tech] === false) return null;
  const machine = ["cable", "machine-stack", "machine-plate", "smith"].includes(ex.equipment);
  if (!machine) return null;
  if (tech === "myo-reps" && ex.kClass !== "isolation") return null;
  return tech;
}

// What to run next, suggested in a deload week (§2, "the app proposes, you
// choose"). stalled: muscles that stalled or dropped this block; jointFlag:
// any joint flag or pain note in the block; history: types of recent blocks,
// newest last.
export function suggestNextType({ current = DEFAULT_TYPE, stalled = [], hitMax = false, jointFlag = false, history = [] } = {}) {
  if (jointFlag) return { type: "tempo", why: "A joint has been flagged, so a block of lighter, controlled reps." };
  if (stalled.length >= 2 || hitMax) {
    const type = current === "metabolic" ? "stretch" : "metabolic";
    return { type, why: hitMax ? "Sets reached your recoverable maximum, so a different stimulus instead of more sets." : `${stalled.length} muscles stalled this block, so a different stimulus instead of more of the same.` };
  }
  const recent = [...history, current].slice(-2);
  if (recent.length === 2 && recent.every((t) => t !== "strength")) return { type: "strength", why: "Two hypertrophy blocks in a row: an optional strength base block builds the loads the next ones use." };
  return { type: "volume", why: "Progress is coming, so another Volume block." };
}
