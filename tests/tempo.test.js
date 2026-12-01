import { test } from "node:test";
import assert from "node:assert/strict";
import { indexCatalog, PATTERNS } from "../engine/catalog.js";
import { CURATED } from "../engine/seed/curated.js";
import { FREE_EXERCISE_DB } from "../engine/seed/free-exercise-db.js";
import { tempoFor, tempoKey, MAX_REP_SECONDS } from "../engine/tempo.js";
import { TYPE_IDS } from "../engine/programs.js";

const index = indexCatalog(CURATED);
const ex = (id) => index.byId.get(id);
const byPattern = (p, eq) => CURATED.find((e) => e.pattern === p && (!eq || e.equipment === eq));

test("every exercise in every program type stays at or under 8 s a rep", () => {
  for (const e of [...CURATED, ...FREE_EXERCISE_DB]) for (const t of TYPE_IDS) {
    const r = tempoFor(e, t);
    assert.ok(r.total <= MAX_REP_SECONDS, `${e.id} ${t} ${r.code}`);
    assert.match(r.code, /^\d-\d-\d-\d$/);
    assert.ok(r.con <= 1, "never a deliberately slow lifting phase");
  }
});

test("every movement pattern has a tempo", () => {
  for (const p of PATTERNS) {
    const r = tempoFor({ id: "x", name: "x", pattern: p, equipment: "machine-stack", stability: "high", contributions: {} }, "tempo");
    assert.ok(r.code, p);
  }
});

test("calf raises pause 2 s at the bottom; laterals hold the top instead", () => {
  const calf = byPattern("calf-raise");
  assert.equal(tempoFor(calf, "volume").pause, 2);
  const lat = byPattern("lateral-raise", "dumbbell") ?? byPattern("lateral-raise");
  const t = tempoFor(lat, "tempo");
  assert.equal(t.pause, 0);
  assert.equal(t.top, 1);
});

test("variants: barbell bench vs machine press, preacher vs standing curl, overhead vs pushdown", () => {
  assert.equal(tempoKey(ex("barbell-bench-press")), "press-barbell");
  assert.equal(tempoKey({ pattern: "elbow-flexion", name: "Preacher curl" }), "curl-stretch");
  assert.equal(tempoKey({ pattern: "elbow-flexion", name: "Hammer curl" }), "curl-standing");
  assert.equal(tempoKey({ pattern: "elbow-extension", name: "Overhead cable triceps extension" }), "triceps-overhead");
  assert.equal(tempoKey({ pattern: "elbow-extension", name: "Triceps rope pushdown" }), "triceps-pushdown");
});

test("a joint flag removes the stretch pause on exercises that load it", () => {
  const add = byPattern("hip-adduction");
  assert.ok(tempoFor(add, "tempo").pause > 0);
  const flagged = tempoFor(add, "tempo", { constraints: [{ type: "joint_flag", target: "left-adductor", source: "coach" }] });
  assert.equal(flagged.pause, 0);
  assert.ok(flagged.changed.length);
  // An unrelated flag changes nothing.
  assert.ok(tempoFor(add, "tempo", { constraints: [{ type: "joint_flag", target: "left-elbow", source: "coach" }] }).pause > 0);
  // The built-in lower-back default doesn't touch tempo.
  const rdl = ex("romanian-deadlift");
  assert.equal(tempoFor(rdl, "tempo", { constraints: [{ type: "joint_flag", target: "lower-back", source: "default" }] }).pause, 1);
});

test("free weights never pause more than 1 s, machines can pause 2 s", () => {
  const dbFly = { id: "f", name: "Dumbbell fly", pattern: "fly", equipment: "dumbbell", stability: "low", contributions: { chest: 1 } };
  assert.equal(tempoFor(dbFly, "tempo").pause, 1);
  assert.equal(tempoFor(dbFly, "stretch").pause, 1);
  const cableFly = { ...dbFly, name: "Cable fly", equipment: "cable", stability: "medium" };
  assert.equal(tempoFor(cableFly, "tempo").pause, 2);
  assert.equal(tempoFor(cableFly, "stretch").pause, 2);
});

test("stretch blocks add a pause only where the muscle is stretched", () => {
  const legPress = byPattern("leg-press");
  assert.ok(tempoFor(legPress, "stretch").pause >= 1);
  const push = { id: "p", name: "Rope pushdown", pattern: "elbow-extension", equipment: "cable", stability: "medium", contributions: { triceps: 1 } };
  assert.equal(tempoFor(push, "stretch").pause, 0);
});

test("a catalog tempo beats the pattern default", () => {
  const e = { ...ex("barbell-bench-press"), tempo: { standard: "2-1-1-0", block: "4-1-1-0" } };
  assert.equal(tempoFor(e, "volume").code, "2-1-1-0");
  assert.equal(tempoFor(e, "tempo").code, "4-1-1-0");
});

test("plain-words explanation", () => {
  assert.equal(tempoFor(ex("barbell-bench-press"), "tempo").text, "3 s back to the stretch, 1 s pause there, press with intent.");
});

test("phase words fit the exercise's direction", () => {
  const curl = { id: "c", name: "Seated leg curl", pattern: "knee-flexion", equipment: "machine-stack", stability: "high", contributions: { hamstrings: 1 } };
  assert.equal(tempoFor(curl, "tempo").text, "3 s back to the stretch, 2 s pause there, curl with intent.");
  assert.equal(tempoFor(curl, "volume").text, "2 s to return, no pause, curl with intent.");
  const pd = { id: "p", name: "Lat pulldown", pattern: "vertical-pull", equipment: "cable", stability: "medium", contributions: { lats: 1 } };
  assert.doesNotMatch(tempoFor(pd, "tempo").text, /down|\bup\b/);
  const push = { id: "t", name: "Rope pushdown", pattern: "elbow-extension", equipment: "cable", stability: "medium", contributions: { triceps: 1 } };
  assert.equal(tempoFor(push, "volume").text, "2 s to return, no pause, push down with intent, hold 1 s squeezed.");
});

test("normal blocks add no stretch pause (weights are planned without one), except calf raises", () => {
  for (const e of CURATED) for (const t of ["volume", "metabolic", "strength"]) {
    const r = tempoFor(e, t);
    if (e.pattern === "calf-raise") assert.ok(r.pause >= 1);
    else assert.equal(r.pause, 0, `${e.id} ${t} ${r.code}`);
  }
});
