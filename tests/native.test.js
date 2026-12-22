import { test } from "node:test";
import assert from "node:assert/strict";
import { isNative, nativeCall } from "../ui/native.js";
import { readFileSync } from "node:fs";

test("native bridge: silent in a browser, passes messages in the app", async () => {
  assert.equal(isNative(), false);
  assert.equal(await nativeCall("haptic"), null);
  const sent = [];
  globalThis.window = { webkit: { messageHandlers: { ironlog: { postMessage: async (m) => { sent.push(m); if (m.type === "bad") throw new Error("x"); return "ok"; } } } } };
  assert.equal(await nativeCall("rest", { endAt: 5, next: "a" }), "ok");
  assert.equal(await nativeCall("bad"), null);
  assert.deepEqual(sent[0], { type: "rest", endAt: 5, next: "a" });
  delete globalThis.window;
});

test("every message the page sends has a handler in the app", () => {
  const swift = readFileSync(new URL("../ios/Sources/WebViewController.swift", import.meta.url), "utf8");
  for (const f of ["app", "dom", "rest", "tabs"]) for (const m of readFileSync(new URL(`../ui/${f}.js`, import.meta.url), "utf8").matchAll(/nativeCall\("(\w+)"/g)) assert.ok(swift.includes(`case "${m[1]}"`), m[1]);
});
