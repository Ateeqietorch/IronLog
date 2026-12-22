// Writes app-files.json: every file the app needs with its SHA-256. The iPhone
// app compares it with its own copy to download only what changed.
// Run after any change: npm run manifest   (a test fails if it's out of date)
// `--copy <dir>` also copies those files, for bundling into the iPhone app.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
export function buildManifest() {
  const sw = readFileSync(join(root, "sw.js"), "utf8");
  const version = Number(sw.match(/ironlog-shell-v(\d+)/)[1]);
  const list = [...sw.slice(sw.indexOf("SHELL_FILES"), sw.indexOf("];")).matchAll(/"\.\/([^"]+)"/g)].map((m) => m[1]).sort();
  const files = Object.fromEntries(list.map((f) => [f, createHash("sha256").update(readFileSync(join(root, f))).digest("hex")]));
  return { version, files };
}
export const manifestText = () => JSON.stringify(buildManifest(), null, 1) + "\n";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, "app-files.json"), manifestText());
  const i = process.argv.indexOf("--copy");
  if (i > 0) for (const f of [...Object.keys(buildManifest().files), "app-files.json"]) {
    const to = join(process.argv[i + 1], f);
    mkdirSync(dirname(to), { recursive: true }); copyFileSync(join(root, f), to);
  }
}
