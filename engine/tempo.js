// Tempo per exercise (PROGRAM-TYPES-SPEC.md §4). Pure.
//
// Notation: lower – pause in the stretch – lift – pause at the top, seconds.
// "1" for the lift means controlled, with intent to move it fast. Every
// tempo totals 8 s or less: slower than that grows less (Schoenfeld 2015),
// and a slow lifting phase costs strength (Amdi & King 2025). No study ranks
// tempos per exercise, so these come from mechanics: pause where the muscle
// is stretched and the exercise is stable enough to do it safely; hold the
// top where the muscle is hardest-worked there; remove bounce.
import { typeOf } from "./programs.js";

export const MAX_REP_SECONDS = 8;

const P = (code) => code.split("-").map(Number);

// [standard, tempo block, stretch-pause ok, why]
const TABLE = {
  "press-barbell": ["2-0-1-0", "3-1-1-0", true, "Light touch, a 1 s pause on the chest removes the bounce. Free bar, so the pause stays at 1 s."],
  "press-stable": ["2-1-1-0", "3-1-1-0", true, "Pecs are loaded at the stretch and this is stable enough to pause there."],
  "fly-stable": ["2-1-1-0", "3-2-1-0", true, "Stretch-loaded and stable: the longest pause."],
  "fly-dumbbell": ["2-1-1-0", "3-1-1-0", true, "Shoulders take stress at the bottom with free weights, so the pause stays at 1 s."],
  "vertical-press": ["2-0-1-0", "3-1-1-0", true, "Pause just above the shoulders, not resting on them."],
  "lateral-raise": ["2-0-1-0", "3-0-1-1", false, "Side delts work hardest at the top: hold there. There's no tension at the bottom to pause in."],
  "lateral-raise-behind": ["2-1-1-0", "3-1-1-1", true, "From behind the body the cable loads the delt at the bottom too."],
  "rear-delt": ["2-0-1-1", "3-0-1-1", false, "Rear delts are hardest in the squeezed position."],
  "horizontal-row": ["2-1-1-0", "3-1-1-1", true, "Pause with arms long and shoulder blades spread; a brief squeeze in the tempo block."],
  "vertical-pull": ["2-1-1-0", "3-2-1-0", true, "Lats are stretched at the top. A full hang is safe on a pulldown or machine."],
  pullover: ["2-1-1-0", "3-2-1-0", true, "Stretch-loaded by design."],
  "curl-stretch": ["2-1-1-0", "3-2-1-0", true, "Biceps are loaded at length here, so pause at the bottom."],
  "curl-standing": ["2-0-1-0", "3-1-1-0", false, "Little tension at the bottom, so only a short pause."],
  "triceps-overhead": ["2-1-1-0", "3-2-1-0", true, "The long head is stretched overhead."],
  "triceps-pushdown": ["2-0-1-1", "3-0-1-1", false, "Triceps are hardest at lockout: hold there."],
  "squat-machine": ["2-1-1-0", "3-2-1-0", true, "Stable at the bottom with quads at length."],
  "squat-free": ["2-0-1-0", "3-0-1-0", false, "No pause in the hole with a free bar."],
  "leg-press": ["2-0-1-0", "3-1-1-0", true, "A 1 s pause removes the rebound off the sled. Stop before your hips tuck."],
  "hip-hinge": ["2-0-1-0", "3-1-1-0", true, "Pause just short of your stretch limit with your back neutral, never at the very end of range."],
  "knee-extension": ["2-0-1-1", "3-1-1-1", true, "A brief squeeze at the top works the vasti; lean back to stretch the rectus femoris."],
  "knee-flexion": ["2-1-1-0", "3-2-1-0", true, "Curls load the hamstrings at length: pause there."],
  "hip-extension": ["2-0-1-1", "3-0-1-2", false, "Glutes are hardest at lockout: hold the top."],
  "calf-raise": ["2-2-1-0", "3-2-1-1", true, "The 2 s pause at the bottom kills the Achilles bounce; without it calf raises are mostly tendon."],
  "hip-abduction": ["2-1-1-0", "3-1-1-0", true, "Controlled in and out with a short pause."],
  "hip-adduction": ["2-1-1-0", "3-1-1-0", true, "Short pause in the stretch."],
  shrug: ["1-0-1-1", "2-0-1-2", false, "Short range, so the top hold is the point."],
  trunk: ["2-0-1-0", "3-1-1-0", true, "Controlled, no swinging."],
};

const STABLE = new Set(["cable", "machine-stack", "machine-plate", "smith", "assisted"]);

// Which row of the table an exercise uses.
export function tempoKey(ex) {
  const name = String(ex?.name ?? "").toLowerCase();
  const eq = ex?.equipment;
  switch (ex?.pattern) {
    case "horizontal-press": case "incline-press": return eq === "barbell" ? "press-barbell" : "press-stable";
    case "fly": return eq === "dumbbell" ? "fly-dumbbell" : "fly-stable";
    case "lateral-raise": return eq === "cable" && /behind/.test(name) ? "lateral-raise-behind" : "lateral-raise";
    case "elbow-flexion": return /preacher|incline|bayesian|spider|scott|face.?away|behind/.test(name) ? "curl-stretch" : "curl-standing";
    case "elbow-extension": return /overhead|skull|french|lying|cross.?body|katana/.test(name) ? "triceps-overhead" : "triceps-pushdown";
    default: return TABLE[ex?.pattern] ? ex.pattern : "trunk";
  }
}

// Joints and muscles a flag covers, so "left-adductor" or "knee" catches the
// exercises that load them.
const JOINT_PATTERNS = {
  knee: ["squat-free", "squat-machine", "leg-press", "knee-extension", "knee-flexion"],
  shoulder: ["horizontal-press", "incline-press", "vertical-press", "fly", "lateral-raise", "pullover"],
  elbow: ["elbow-flexion", "elbow-extension"],
  "lower-back": ["hip-hinge", "squat-free"],
  hip: ["squat-free", "squat-machine", "leg-press", "hip-hinge", "hip-adduction", "hip-abduction"],
};
export function flagCovers(target, ex) {
  const t = String(target ?? "").toLowerCase();
  if (!t || !ex) return false;
  for (const [joint, pats] of Object.entries(JOINT_PATTERNS)) if (t.includes(joint) && pats.includes(ex.pattern)) return true;
  // A muscle name in the flag ("left-adductor", "hamstring")
  return Object.keys(ex.contributions ?? {}).some((m) => (ex.contributions[m] ?? 0) >= 1 && t.includes(m.replace(/s$/, "")));
}

// The flag names a muscle this exercise mainly trains (not just a joint it
// passes through).
export function flagHitsMuscle(target, ex) {
  const t = String(target ?? "").toLowerCase();
  return !!t && Object.entries(ex?.contributions ?? {}).some(([m, c]) => c >= 1 && t.includes(m.replace(/s$/, "")));
}

const parse = (code) => {
  const p = P(String(code ?? ""));
  return p.length === 4 && p.every((x) => Number.isFinite(x) && x >= 0) ? p : null;
};

// tempoFor(ex, typeId, { constraints, technique })
// Joint flags you or the coach added drop the stretch pause on exercises that
// load that joint. The app's built-in "protect the lower back" default only
// limits spine-loading stacks; it doesn't change tempo.
// → { code, ecc, pause, con, top, total, mode, why, text, changed: [reasons] }
export function tempoFor(ex, typeId = "volume", { constraints = [], technique = null } = {}) {
  if (!ex) return null;
  const mode = typeOf(typeId).tempoMode;
  const key = tempoKey(ex);
  const [std, blk, stretchOk, why0] = TABLE[key];
  const over = ex.tempo && typeof ex.tempo === "object" ? ex.tempo : null;
  let base = mode === "block" ? parse(over?.block) ?? P(blk) : parse(over?.standard) ?? P(std);
  let [ecc, pause, con, top] = base;
  const changed = [];
  let why = why0;
  // Normal blocks (Volume, Metabolic, Strength base) don't add a stretch
  // pause: your weights were set from sets done without one, a pause would
  // make them feel heavier and read as lost strength, and pausing doesn't
  // grow more at normal tempos. Calf raises keep theirs (the bounce is the
  // problem there, and it's how they were already coached). Pauses belong to
  // Tempo and Stretch blocks, where history is kept separate.
  if (mode === "standard" && key !== "calf-raise" && !parse(over?.standard) && pause > 0) {
    pause = 0;
    why = "Controlled on the way back, no bounce, no pause: the weights are planned for reps done this way. Stretch pauses are for Tempo and Stretch blocks, which track their own weights.";
  }
  if (mode === "stretch" && stretchOk) {
    const want = STABLE.has(ex.equipment) ? 2 : 1;
    if (pause < want) { pause = want; why = `Stretch block: ${want} s pause where the muscle is longest. ${why0}`; }
  }
  if (pause > 1 && ex.stability === "low") { pause = 1; changed.push("pause capped at 1 s on a free weight"); }
  const flags = constraints.filter((c) => c && !c.removed && c.type === "joint_flag" && c.source !== "default" && flagCovers(c.target, ex));
  if (flags.length && pause > 0) {
    pause = 0;
    changed.push(`no stretch pause while the ${String(flags[0].target).replace(/-/g, " ")} is flagged`);
  }
  if (ex.pattern === "hip-adduction" && flags.length) changed.push("short of a full stretch");
  // Never over 8 s a rep: trim the lowering first.
  while (ecc + pause + con + top > MAX_REP_SECONDS && ecc > 2) ecc--;
  const code = `${ecc}-${pause}-${con}-${top}`;
  const out = { code, ecc, pause, con, top, total: ecc + pause + con + top, mode, key, why, changed };
  out.text = tempoText(out) + (technique ? " Myo-rep and partial reps after the last set use a normal pace." : "");
  return out;
}

// The words for each phase. "Down" and "up" are wrong for half the
// exercises (a pulldown's work phase goes down, a leg curl's return goes
// forward), so each pattern names its own work phase and the rest are
// direction-free: return (to the stretch), pause, work, hold.
const VERBS = {
  "press-barbell": "press", "press-stable": "press", "fly-stable": "squeeze together", "fly-dumbbell": "squeeze together",
  "vertical-press": "press", "lateral-raise": "raise", "lateral-raise-behind": "raise", "rear-delt": "pull back",
  "horizontal-row": "row", "vertical-pull": "pull", pullover: "pull", "curl-stretch": "curl", "curl-standing": "curl",
  "triceps-overhead": "extend", "triceps-pushdown": "push down", "squat-machine": "stand up", "squat-free": "stand up",
  "leg-press": "press", "hip-hinge": "stand up", "knee-extension": "extend", "knee-flexion": "curl",
  "hip-extension": "drive up", "calf-raise": "rise", "hip-abduction": "push out", "hip-adduction": "squeeze in",
  shrug: "shrug", trunk: "crunch",
};
export const workVerb = (key) => VERBS[key] ?? "lift";

// "3 s back to the stretch, 1 s pause there, curl with intent."
export function tempoText({ ecc, pause, con, top, key }) {
  const verb = workVerb(key);
  const parts = [pause ? `${ecc} s back to the stretch` : `${ecc} s to return`];
  if (pause) parts.push(`${pause} s pause there`);
  else parts.push("no pause");
  parts.push(con <= 1 ? `${verb} with intent` : `${verb} over ${con} s`);
  if (top) parts.push(`hold ${top} s squeezed`);
  const s = parts.join(", ");
  return s[0].toUpperCase() + s.slice(1) + ".";
}
