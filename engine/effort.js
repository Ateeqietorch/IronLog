// What a set says about effort when you don't rate it. Pure.
//
// The app never writes an RPE for you. It saves how the set was done instead
// (SetType: "max" = as many reps as you could, "short" = fewer reps than
// asked at a weight no heavier than asked), and effort is read from that.
export const readEffort = (setType, kClass) =>
  (setType === "max" ? (kClass === "isolation" ? 0 : 1) : setType === "short" ? 0 : null);

const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// A heavier weight for fewer reps is a different set, not a failed one.
export function setTypeOf({ max = false, load, reps, plannedLoad, plannedReps }) {
  if (max) return "max";
  const l = num(load), pl = num(plannedLoad), pr = num(plannedReps);
  if (pr == null || !(Number(reps) < pr)) return "";
  return l != null && pl != null && l > pl ? "" : "short";
}

// Versions before 4.1 saved RPE 10 on sets done heavier than planned for
// fewer reps. That wasn't a rating, so it isn't read as one.
export function falseFailure({ rpe, load, reps, plannedLoad, plannedReps, lastSet }) {
  const l = num(load), pl = num(plannedLoad), pr = num(plannedReps);
  return Number(rpe) === 10 && !lastSet && l != null && pl != null && pr != null && l > pl && Number(reps) < pr;
}
