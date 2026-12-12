// Program seeds: a program the app installs once on each device, keeping the
// one it replaces so it can be restored from the Plan tab.
//
// ppl-strength-tempo-1 (Dec 2026): Push/Pull/Legs twice a week. The first
// round is heavy (Strength days: progress the weight), the second is tempo
// (Tempo days: progress reps at a set tempo). The mode comes from the day's
// name; see DAY_MODES in engine/programs.js. Exercises are the ones Ateeq
// already does, split so the two days use different variations where it
// helps; leg days keep the left-adductor flag in mind (no single-leg work,
// abduction kept as rehab) and the lower-back flag (no barbell hinges).
const s = (name, sets, repMin, repMax) => ({ name, sets, repMin, repMax, weight: "", unilateral: false });

export const PROGRAM_SEED = Object.freeze({
  id: "ppl-strength-tempo-1",
  exercises: {
    "Push A — Strength": [
      s("Barbell Bench Press", 4, 5, 8), s("Barbell Overhead Press", 3, 5, 8), s("Incline Dumbbell Press", 3, 5, 8),
      s("Machine lateral raise", 3, 8, 12), s("Overhead Tricep Extension", 3, 8, 12),
    ],
    "Pull A — Strength": [
      s("Weighted Pull-Up / Lat Pulldown", 4, 5, 8), s("Chest-supported T-bar row", 3, 5, 8),
      s("Reverse pec deck", 2, 8, 12), s("EZ-bar preacher curl", 3, 8, 12), s("Hammer curl", 3, 8, 12),
    ],
    "Legs A — Strength": [
      s("Hack Squat", 3, 5, 8), s("Glute Bridge", 3, 5, 8), s("Lying Leg Curl", 3, 8, 12),
      s("Leg Extension", 2, 8, 12), s("Standing Calf Raise", 3, 8, 12),
    ],
    "Push B — Tempo": [
      s("Pin-loaded incline chest press", 3, 8, 12), s("Dumbbell shoulder press", 3, 8, 12), s("Pec deck", 3, 10, 15),
      s("Cable Lateral Raise", 3, 10, 15), s("Triceps rope pushdown", 3, 10, 15), s("Dumbbell overhead triceps extension", 2, 10, 15),
    ],
    "Pull B — Tempo": [
      s("Close-grip pulldown", 3, 8, 12), s("Seated Cable Row", 3, 8, 12), s("Reverse pec deck", 3, 10, 15),
      s("Bayesian cable curl", 3, 10, 15), s("Incline dumbbell curl", 3, 10, 15),
    ],
    "Legs B — Tempo": [
      s("Leg Press", 3, 8, 12), s("Seated leg curl", 3, 10, 15), s("Leg Extension", 3, 10, 15),
      s("Hip abduction machine", 3, 12, 20), s("Seated Calf Raise", 3, 10, 15),
    ],
  },
  dayLabels: {
    "Push A — Strength": "Push A — Strength", "Pull A — Strength": "Pull A — Strength", "Legs A — Strength": "Legs A — Strength",
    "Push B — Tempo": "Push B — Tempo", "Pull B — Tempo": "Pull B — Tempo", "Legs B — Tempo": "Legs B — Tempo",
  },
});

// One-time changes to the program in use (applied once, recorded in the
// program itself so every device and the sheet agree and a later edit of
// yours is never overwritten). Each replaces whole days.
//
// legs-machines-1 (Dec 11 2026): legs are machine-only while the left inner
// thigh heals and heavy compounds feel bad: extension, curl, glute bridge
// machine, calves, and the adductor last as light, pain-free rehab work.
export const PROGRAM_PATCHES = Object.freeze([
  {
    id: "legs-machines-1",
    days: {
      "Legs A — Strength": [
        s("Leg Extension", 3, 6, 10), s("Lying Leg Curl", 3, 6, 10), s("Glute bridge machine", 3, 6, 10),
        s("Standing Calf Raise", 3, 6, 10), s("Hip adduction machine", 2, 12, 20),
      ],
      "Legs B — Tempo": [
        s("Leg Extension", 3, 10, 15), s("Seated leg curl", 3, 10, 15), s("Glute bridge machine", 3, 10, 15),
        s("Standing Calf Raise", 3, 10, 15), s("Hip adduction machine", 2, 12, 20),
      ],
    },
  },
]);
