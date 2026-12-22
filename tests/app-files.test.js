import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { buildManifest, manifestText } from "../scripts/build-manifest.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const text = (f) => readFileSync(join(root, f), "utf8");

test("app-files.json is current (npm run manifest)", () => {
  assert.equal(text("app-files.json"), manifestText());
});

test("every file the app loads is in the offline list", () => {
  const { files } = buildManifest(), seen = new Set(), todo = ["ui/app.js"];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    for (const m of text(f).matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)) todo.push(normalize(join(dirname(f), m[1])));
  }
  for (const m of text("index.html").matchAll(/(?:src|href)="([^"]+)"/g)) seen.add(m[1]);
  for (const f of ["assets/fonts/fonts.css", "assets/icons/icons.css"]) for (const m of text(f).matchAll(/url\(["']?([^"')]+)/g)) seen.add(normalize(join(dirname(f), m[1].split("?")[0])));
  assert.deepEqual([...seen].filter((f) => !files[f]), []);
});
