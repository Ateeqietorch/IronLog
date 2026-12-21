import { test } from "node:test";
import assert from "node:assert/strict";
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const T = { Nutrition: {} }; // an older backend: no Program table
globalThis.fetch = async (_u, o) => {
  const b = JSON.parse(o.body);
  let d = { ok: true };
  if (!T[b.table]) d = { ok: false, msg: `unknown table: ${b.table}` };
  else if (b.action === "table_upsert") for (const r of b.records) T[b.table][r.key] = r.value;
  else d.records = Object.entries(T[b.table]).map(([key, value]) => ({ key, value }));
  return { json: async () => d };
};
const S = await import("../ui/store.js");
const { indexCatalog } = await import("../engine/catalog.js");
const { CURATED } = await import("../engine/seed/curated.js");
S.state.index = indexCatalog(CURATED);
const wipe = () => { for (const k in mem) delete mem[k]; };

test("a new browser's starter program is never backed up over yours", async () => {
  S.seedProgram(); await S.syncProgram();
  assert.equal(T.Nutrition.program, undefined);
});
test("your program is backed up on an older backend and restored on a new phone", async () => {
  wipe();
  S.persistProgram({ exercises: { Mine: [{ name: "Leg Extension", sets: 3, repMin: 8, repMax: 12 }] }, dayLabels: {} });
  await S.state.pendingSave;
  assert.deepEqual(Object.keys(T.Nutrition.program.exercises), ["Mine"]);
  wipe(); S.seedProgram(); await S.syncProgram();
  assert.deepEqual(S.state.program.days.map((d) => d.key), ["Mine"]);
  assert.deepEqual(Object.keys(T.Nutrition.program.exercises), ["Mine"]);
});
