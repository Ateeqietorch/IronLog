import { test } from "node:test";
import assert from "node:assert/strict";
import { holdLastTime } from "../engine/floor.js";
import { adjustPyramid } from "../ui/session.js";

const ex = { id: "preacher-curl", loadType: "plates", kClass: "isolation" };
const last = { date: "2026-12-14", sets: [{ load: 65, reps: 10 }, { load: 65, reps: 8 }, { load: 70, reps: 6 }] };
const pyr = (sets) => ({ lever: "pyramid", sets: sets.map(([load, reps], index) => ({ index, load, reps, rir: 2 })), text: `Pyramid: ${sets.map(([l, r]) => `${l}×${r}`).join(", ")}.`, reason: { pyramid: true } });
const block = { start: "2026-11-29", week: 4, of: 5 };
const nums = (d) => d.sets.map((s) => `${s.load}x${s.reps}`).join(" ");

test("never plans less than last time (Dec 20 preacher curl)", () => {
  const d = holdLastTime({ ex, decision: pyr([[60, 10], [65, 8], [65, 6]]), history: [last], date: "2026-12-20", block });
  assert.equal(nums(d), "65x10 65x8 70x7");
  assert.match(d.text, /65×10, 65×8, 70×7/);
});

test("a plan that already beats last time is left alone", () => {
  const dec = pyr([[65, 10], [70, 8], [75, 6]]);
  assert.equal(holdLastTime({ ex, decision: dec, history: [last], date: "2026-12-20", block }), dec);
});

for (const [name, opts, why] of [
  ["new block", { block: { start: "2026-12-15", week: 1, of: 5 } }, "new block"],
  ["deload", { block: { ...block, deload: true } }, "deload week"],
  ["sore", { block, extraRir: 1 }, "still sore"],
  ["long gap", { block, date: "2027-01-10" }, "27 days since last time"],
]) {
  test(`lighter is allowed with a reason: ${name}`, () => {
    const d = holdLastTime({ ex, decision: pyr([[60, 10], [65, 8], [65, 6]]), history: [last], date: "2026-12-20", ...opts });
    assert.equal(nums(d), "60x10 65x8 65x6");
    assert.equal(d.reason.lighter, why);
    assert.match(d.text, /on purpose/);
  });
}

test("fatigue: a later set is only held to sets done at that point or later", () => {
  const h = [{ date: "2026-12-14", sets: [{ load: 100, reps: 10 }, { load: 100, reps: 8 }, { load: 90, reps: 8 }] }];
  const d = holdLastTime({ ex: { ...ex, kClass: "upper-compound" }, decision: pyr([[100, 10], [100, 8], [90, 8]]), history: h, date: "2026-12-20", block });
  assert.equal(nums(d), "100x10 100x9 90x8");
});

test("beating a pyramid set by weight raises the rest", () => {
  const plan = { sets: [{ index: 0, load: 90, reps: 8, rir: 2 }, { index: 1, load: 95, reps: 6, rir: 2 }, { index: 2, load: 100, reps: 4, rir: 1 }], reason: { pyramid: true } };
  const out = adjustPyramid(plan, { index: 0, load: 100, reps: 8 }, plan.sets[0], { loadType: "plates", kClass: "upper-compound" });
  assert.ok(out.sets[1].load >= 100 && out.sets[2].load >= 100, JSON.stringify(out.sets));
});
