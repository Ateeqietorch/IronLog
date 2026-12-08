// The training program. v2 kept it in this browser's localStorage
// ("il:exercises"); v3 reads the same data so nothing is lost, and falls back
// to the PPL+UL template from HYPERTROPHY-RESEARCH.md §5 on a fresh device.
import { resolveExercise } from "../engine/catalog.js";

export const TEMPLATE = {
  "Push": [
    ["incline-dumbbell-press", 3, 8, 12], ["machine-chest-press", 2, 8, 12], ["cable-lateral-raise", 3, 12, 20],
    ["overhead-cable-triceps-extension", 3, 10, 15], ["pec-deck", 2, 12, 15],
  ],
  "Pull": [
    ["lat-pulldown", 3, 8, 12], ["chest-supported-t-bar-row", 3, 8, 12], ["reverse-pec-deck", 2, 12, 20],
    ["incline-dumbbell-curl", 3, 10, 15], ["hammer-curl", 2, 10, 15],
  ],
  "Legs": [
    ["hack-squat", 3, 6, 10], ["romanian-deadlift", 3, 6, 10], ["seated-leg-curl", 3, 10, 15],
    ["leg-extension", 2, 10, 15], ["standing-calf-raise", 3, 10, 15],
  ],
  "Upper": [
    ["dumbbell-bench-press", 3, 8, 12], ["lat-pulldown", 3, 6, 12], ["seated-cable-row", 2, 10, 12],
    ["dumbbell-lateral-raise", 3, 12, 20], ["triceps-pushdown", 2, 10, 15],
  ],
  "Lower": [
    ["leg-press", 3, 8, 12], ["lying-leg-curl", 2, 10, 15], ["hip-thrust", 3, 8, 12],
    ["leg-extension", 2, 12, 15], ["seated-calf-raise", 2, 12, 20],
  ],
};

function readLocal(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}

// Returns { days: [{ key, label, exercises: [slot] }], source }.
// slot: { name, exerciseId, sets, repRange, unilateral, programWeight }
export function loadProgram(index, storage = { exercises: readLocal("il:exercises", null), dayLabels: readLocal("il:dayLabels", {}) }) {
  const ex = storage.exercises;
  if (ex && typeof ex === "object" && Object.keys(ex).length) {
    const days = Object.entries(ex).filter(([, list]) => Array.isArray(list) && list.length).map(([key, list]) => ({
      key,
      label: storage.dayLabels?.[key] || key.split("—")[1]?.trim() || key,
      exercises: list.map((e) => {
        const r = resolveExercise(e.name, index);
        const cat = r.match;
        const lo = Number(e.repMin) || cat?.defaultRepRange?.[0] || 8;
        const hi = Math.max(lo, Number(e.repMax) || cat?.defaultRepRange?.[1] || 12);
        return {
          name: e.name, exerciseId: cat?.id ?? null, sets: Math.max(1, Number(e.sets) || 3), repRange: [lo, hi],
          unilateral: cat ? cat.unilateral : !!e.unilateral, programWeight: Number(e.weight) || null,
        };
      }),
    }));
    if (days.length) return { days, source: "v2" };
  }
  return {
    source: "template",
    days: Object.entries(TEMPLATE).map(([key, list]) => ({
      key, label: key,
      exercises: list.map(([id, sets, lo, hi]) => {
        const cat = index.byId.get(id);
        return { name: cat?.name ?? id, exerciseId: id, sets, repRange: [lo, hi], unilateral: !!cat?.unilateral, programWeight: null };
      }),
    })),
  };
}

// Next day in rotation after the most recently logged one.
export function nextDay(program, rows) {
  const keys = program.days.map((d) => d.key);
  const recent = [...rows].sort((a, b) => b.date.localeCompare(a.date)).find((r) => keys.includes(String(r.day).replace(/ \(Override\)$/, "")));
  if (!recent) return program.days[0];
  const i = keys.indexOf(String(recent.day).replace(/ \(Override\)$/, ""));
  return program.days[(i + 1) % keys.length];
}

// Make a switch permanent: rewrite one slot of the program in the v2 storage
// format (so the classic view sees it too). Returns the new storage object;
// the caller saves it and reloads the program.
export function replaceSlot(program, storage, dayKey, slotIndex, to) {
  const exercises = storage?.exercises && Object.keys(storage.exercises).length
    ? structuredClone(storage.exercises)
    : Object.fromEntries(program.days.map((d) => [d.key, d.exercises.map((e) => ({
      name: e.name, sets: e.sets, repMin: e.repRange[0], repMax: e.repRange[1], weight: e.programWeight ?? "",
    }))]));
  const dayLabels = { ...(storage?.dayLabels ?? {}) };
  if (!(storage?.exercises && Object.keys(storage.exercises).length)) for (const d of program.days) dayLabels[d.key] = d.label;
  const list = exercises[dayKey];
  if (!list?.[slotIndex]) return null;
  const old = list[slotIndex];
  list[slotIndex] = { ...old, name: to.name, repMin: to.defaultRepRange[0], repMax: to.defaultRepRange[1], weight: "", ...(to.unilateral ? { unilateral: true } : { unilateral: false }) };
  return { exercises, dayLabels };
}

export function saveProgramStorage(storage) {
  try {
    localStorage.setItem("il:exercises", JSON.stringify(storage.exercises));
    localStorage.setItem("il:dayLabels", JSON.stringify(storage.dayLabels ?? {}));
  } catch { /* storage blocked */ }
}

export function readProgramStorage() {
  return { exercises: readLocal("il:exercises", null), dayLabels: readLocal("il:dayLabels", {}) };
}

// Change a slot's set count or rep range in the stored program (coach's
// permanent changes). patch: { sets?, repRange? }.
export function updateSlot(program, storage, dayKey, slotIndex, patch) {
  const exercises = storage?.exercises && Object.keys(storage.exercises).length
    ? structuredClone(storage.exercises)
    : Object.fromEntries(program.days.map((d) => [d.key, d.exercises.map((e) => ({
      name: e.name, sets: e.sets, repMin: e.repRange[0], repMax: e.repRange[1], weight: e.programWeight ?? "",
    }))]));
  const dayLabels = { ...(storage?.dayLabels ?? {}) };
  if (!(storage?.exercises && Object.keys(storage.exercises).length)) for (const d of program.days) dayLabels[d.key] = d.label;
  const list = exercises[dayKey];
  if (!list?.[slotIndex]) return null;
  const s = { ...list[slotIndex] };
  if (patch.sets >= 1) s.sets = patch.sets;
  if (Array.isArray(patch.repRange)) { s.repMin = patch.repRange[0]; s.repMax = patch.repRange[1]; }
  list[slotIndex] = s;
  return { exercises, dayLabels };
}

// Add an exercise to a day of the stored program (coach's permanent adds).
// `at` is the program position; past the end appends. Returns
// { storage, slotIndex } or null if the day isn't there.
export function insertSlot(program, storage, dayKey, at, ex, { sets = 3, repRange = null } = {}) {
  const exercises = storage?.exercises && Object.keys(storage.exercises).length
    ? structuredClone(storage.exercises)
    : Object.fromEntries(program.days.map((d) => [d.key, d.exercises.map((e) => ({
      name: e.name, sets: e.sets, repMin: e.repRange[0], repMax: e.repRange[1], weight: e.programWeight ?? "",
    }))]));
  const dayLabels = { ...(storage?.dayLabels ?? {}) };
  if (!(storage?.exercises && Object.keys(storage.exercises).length)) for (const d of program.days) dayLabels[d.key] = d.label;
  const list = exercises[dayKey];
  if (!list) return null;
  const rr = Array.isArray(repRange) ? repRange : ex.defaultRepRange;
  const slotIndex = Math.max(0, Math.min(Number.isFinite(at) ? at : list.length, list.length));
  list.splice(slotIndex, 0, { name: ex.name, sets: Math.max(1, Number(sets) || 3), repMin: rr[0], repMax: rr[1], weight: "", unilateral: !!ex.unilateral });
  return { storage: { exercises, dayLabels }, slotIndex };
}

// ── Program edits (the coach's edit_program tool, and anything else that
// changes a day that isn't today's workout) ──────────────────────────────
// Works on the stored program directly, so it doesn't need today's session:
// any day, any time, including after today's workout is saved.
// edits: [{ action, day, exercise?, toExercise?, position?, sets?, repRange? }]
//   action: replace | add | remove | move | set_sets | set_rep_range
//   day: a day key or label ("Legs", "Upper — A")
//   exercise: the slot to change, by name, catalog id, or 0-based position
//   toExercise: a catalog record (replace / add)
// Returns { storage, applied: [text], problems: [text] }. Nothing in
// `problems` is applied; the rest is.
export function storageFrom(program, storage) {
  const has = storage?.exercises && Object.keys(storage.exercises).length;
  const exercises = has ? structuredClone(storage.exercises) : Object.fromEntries(program.days.map((d) => [d.key, d.exercises.map((e) => ({
    name: e.name, sets: e.sets, repMin: e.repRange[0], repMax: e.repRange[1], weight: e.programWeight ?? "",
  }))]));
  const dayLabels = { ...(storage?.dayLabels ?? {}) };
  if (!has) for (const d of program.days) dayLabels[d.key] = d.label;
  return { exercises, dayLabels };
}

export function findDay(program, q) {
  const v = String(q ?? "").trim().toLowerCase();
  if (!v) return null;
  return program.days.find((d) => d.key.toLowerCase() === v)
    ?? program.days.find((d) => String(d.label).toLowerCase() === v)
    ?? program.days.find((d) => d.key.toLowerCase().includes(v) || String(d.label).toLowerCase().includes(v)) ?? null;
}

function findSlot(list, q, index) {
  if (q == null || q === "") return -1;
  if (Number.isInteger(q) || /^\d+$/.test(String(q))) { const i = Number(q); return i >= 0 && i < list.length ? i : -1; }
  const v = String(q).trim().toLowerCase();
  const target = index?.byId.get(String(q));
  const names = new Set([v, ...(target ? [target.name.toLowerCase(), ...(target.aliases ?? []).map((a) => a.toLowerCase())] : [])]);
  let i = list.findIndex((e) => names.has(String(e.name).toLowerCase()));
  if (i < 0 && index) i = list.findIndex((e) => { const r = resolveExercise(e.name, index).match; return r && (r.id === q || r.id === target?.id || r.name.toLowerCase() === v); });
  if (i < 0) i = list.findIndex((e) => String(e.name).toLowerCase().includes(v));
  return i;
}

export function editProgram(program, storage, edits, index) {
  const st = storageFrom(program, storage);
  const applied = [], problems = [];
  for (const ed of edits ?? []) {
    const day = findDay(program, ed.day);
    if (!day) { problems.push(`No day "${ed.day}" in the program (days: ${program.days.map((d) => d.label).join(", ")}).`); continue; }
    const list = st.exercises[day.key];
    if (!list) { problems.push(`Day ${day.label} isn't in the stored program.`); continue; }
    const label = day.label;
    const at = ed.action === "add" ? -1 : findSlot(list, ed.exercise, index);
    if (ed.action !== "add" && at < 0) { problems.push(`${label} has no "${ed.exercise}" (it has: ${list.map((e) => e.name).join(", ")}).`); continue; }
    const to = ed.toExercise;
    const rr = Array.isArray(ed.repRange) && ed.repRange[0] >= 1 && ed.repRange[1] >= ed.repRange[0] ? ed.repRange : null;
    switch (ed.action) {
      case "replace": {
        if (!to) { problems.push("Replace needs the new exercise."); break; }
        const old = list[at];
        const r = rr ?? to.defaultRepRange ?? [old.repMin, old.repMax];
        list[at] = { ...old, name: to.name, repMin: r[0], repMax: r[1], weight: "", unilateral: !!to.unilateral, ...(ed.sets >= 1 ? { sets: ed.sets } : {}) };
        applied.push(`${label}: ${old.name} → ${to.name}`);
        break;
      }
      case "add": {
        if (!to) { problems.push("Add needs an exercise."); break; }
        const r = rr ?? to.defaultRepRange ?? [8, 12];
        const pos = Number.isInteger(ed.position) ? Math.max(0, Math.min(ed.position, list.length)) : list.length;
        list.splice(pos, 0, { name: to.name, sets: Math.max(1, Number(ed.sets) || 3), repMin: r[0], repMax: r[1], weight: "", unilateral: !!to.unilateral });
        applied.push(`${label}: added ${to.name} (${Math.max(1, Number(ed.sets) || 3)} × ${r[0]}–${r[1]})`);
        break;
      }
      case "remove": {
        if (list.length <= 1) { problems.push(`${label} needs at least one exercise.`); break; }
        const [old] = list.splice(at, 1);
        applied.push(`${label}: removed ${old.name}`);
        break;
      }
      case "move": {
        const pos = Number(ed.position);
        if (!Number.isInteger(pos)) { problems.push("Move needs a position (0 = first)."); break; }
        const [it] = list.splice(at, 1);
        list.splice(Math.max(0, Math.min(pos, list.length)), 0, it);
        applied.push(`${label}: ${it.name} moved to #${Math.max(0, Math.min(pos, list.length - 1)) + 1}`);
        break;
      }
      case "set_sets": {
        if (!(ed.sets >= 1 && ed.sets <= 8)) { problems.push("Sets must be 1–8."); break; }
        list[at] = { ...list[at], sets: ed.sets };
        applied.push(`${label}: ${list[at].name} → ${ed.sets} sets`);
        break;
      }
      case "set_rep_range": {
        if (!rr) { problems.push("Rep range must be [low, high]."); break; }
        list[at] = { ...list[at], repMin: rr[0], repMax: rr[1] };
        applied.push(`${label}: ${list[at].name} → ${rr[0]}–${rr[1]} reps`);
        break;
      }
      default: problems.push(`Unknown action "${ed.action}".`);
    }
  }
  return { storage: st, applied, problems };
}
