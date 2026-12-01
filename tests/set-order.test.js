import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../engine/progress.js";
import { CURATED } from "../engine/seed/curated.js";

const ab = CURATED.find((e) => e.pattern === "hip-abduction");
const mk = (date, reps, rir = 2, load = 80) => ({ date, sets: reps.map((r, i) => ({ index: i, setIndex: i, load, reps: r, rir })) });

test("80x10, 80x12, 80x15 last time: judged by the best set, not set 1", () => {
  const d = decide({ ex: ab, history: [mk("2026-11-25", [10, 12, 15])], repRange: [12, 20], rir: 2, sets: 3, date: "2026-11-30" });
  assert.notEqual(d.lever, "hold", d.text);
  assert.doesNotMatch(d.text, /Under the range/);
  assert.ok(d.sets[0].reps >= 15, d.text);
});

test("normal fading sets keep the usual one-rep progression", () => {
  const d = decide({ ex: ab, history: [mk("2026-11-25", [12, 11, 10])], repRange: [12, 20], rir: 2, sets: 3, date: "2026-11-30" });
  assert.deepEqual(d.sets.map((s) => s.reps), [13, 12, 11]);
});

test("at one weight, a later set never asks for more reps than an earlier one", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (const ex of CURATED.slice(0, 40)) for (let t = 0; t < 15; t++) {
    const lo = 6 + rnd(6), hi = lo + 4 + rnd(8);
    const reps = [0, 1, 2].map(() => Math.max(1, lo - 3 + rnd(hi - lo + 6)));
    const rir = rnd(4);
    const load = ex.defaultLoad ?? 100;
    for (const r of [1, 2, 3]) {
      const d = decide({ ex, history: [mk("2026-11-20", reps, rir, load)], repRange: [lo, hi], rir: r, sets: 3, date: "2026-11-30" });
      if (!d.sets) continue;
      for (let i = 1; i < d.sets.length; i++) {
        if (d.sets[i].load === d.sets[i - 1].load) assert.ok(d.sets[i].reps <= d.sets[i - 1].reps, `${ex.id} last ${reps}@${rir} → ${d.sets.map((s) => `${s.load}x${s.reps}`).join(" ")} (${d.lever})`);
      }
    }
  }
});
