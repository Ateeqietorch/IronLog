// A simulated lifter for regression tests: follows decide() week after week
// the way the app is used in rep-target mode, and records how far each plan
// was from what the lifter could really do.
//
// The lifter has a true one-rep strength that grows a little every week.
// Plain sets: hit the target if they can (saved unrated), else as many as
// they get (saved at 0 left). The last set (and any test set) goes as far as
// they can, saved at 0 left on isolation and 1 on compounds, unless the week
// is easy (3+ left planned), when it's a plain set.
import { decide } from "../../engine/progress.js";
import { defaultK } from "../../engine/model.js";

const SCHEDULE = [3, 2, 2, 1, 1]; // 5-week block, then a deload week (4 left)
const iso = (t) => new Date(t).toISOString().slice(0, 10);

export function simulateLifter({ ex, start = 225, gainPerWeek = 0.005, weeks = 18, trueK = null, sets = 3, repRange = ex.defaultRepRange }) {
  const K = trueK ?? defaultK(ex.kClass);
  const DECAY = 0.975;
  const capacity = (E, load, i) => Math.floor(K * ((E * DECAY ** i) / load - 1));
  let E = start;
  let t = Date.parse("2026-01-05T00:00:00Z");
  // Session 0: the lifter's own pick, a weight near the top of the range with ~2 left.
  const [lo, hi] = repRange;
  const step = ex.equipment === "barbell" ? 5 : ex.loadType === "dumbbell-pair" ? 5 : 5;
  const firstLoad = Math.round(E / (1 + (hi + 2) / K) / step) * step;
  const history = [{ date: iso(t), sets: Array.from({ length: sets }, (_, i) => ({ setIndex: i, load: firstLoad, reps: Math.max(1, capacity(E, firstLoad, i) - 2), rir: null })) }];
  const skipDates = new Set();
  const weeksOut = [];
  for (let w = 0; w < weeks; w++) {
    t += 7 * 864e5;
    E *= 1 + gainPerWeek;
    const pos = w % 6;
    const deload = pos === 5;
    const r = deload ? 4 : SCHEDULE[pos];
    const d = decide({ ex, history, repRange, rir: r, sets: deload ? Math.ceil(sets / 2) : sets, date: iso(t), deload, calibrate: pos === 0 && w > 0, skipDates });
    const amrapRir = ex.kClass === "isolation" ? 0 : 1;
    const done = d.sets.map((s, i) => {
      const cap = capacity(E, s.load, i);
      const amrap = (s.test || i === d.sets.length - 1) && (s.rir ?? 2) < 3;
      if (amrap) return { setIndex: i, load: s.load, reps: Math.max(1, cap - amrapRir), rir: amrapRir };
      if (cap >= s.reps) return { setIndex: i, load: s.load, reps: s.reps, rir: null };
      return { setIndex: i, load: s.load, reps: Math.max(1, cap), rir: 0 };
    });
    // Reps left the lifter really had at the planned numbers (negative = past failure).
    const realLeft = d.sets.map((s, i) => capacity(E, s.load, i) - s.reps);
    weeksOut.push({ week: w + 1, rir: r, deload, lever: d.lever, plan: d.sets.map((s) => ({ load: s.load, reps: s.reps, rir: s.rir, test: !!s.test })), realLeft, done });
    const date = iso(t);
    history.push({ date, sets: done });
    if (deload) skipDates.add(date);
  }
  return weeksOut;
}

export function describe(weeksOut) {
  return weeksOut.map((w) => `wk${w.week} ${w.rir} left ${w.lever.padEnd(10)} ${w.plan.map((s) => `${s.load}x${s.reps}${s.test ? "T" : ""}`).join(", ").padEnd(30)} real left ${w.realLeft.join(",")}`).join("\n");
}
