import { execFileSync } from "node:child_process";
import { lstatSync, utimesSync } from "node:fs";
import path from "node:path";

const dryRun = process.argv.includes("--dry-run");
const start = Date.now();

const repoRoot = execFileSync(
  "git",
  ["-c", "core.quotepath=false", "rev-parse", "--show-toplevel"],
  { encoding: "utf8" },
).trim();

const logOutput = execFileSync(
  "git",
  ["-c", "core.quotepath=false", "log", "--format=COMMIT:%ct", "--name-only"],
  {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  },
);

const mtimes = new Map();
let currentTs = null;

for (const rawLine of logOutput.split(/\r?\n/)) {
  if (!rawLine) continue;
  if (rawLine.startsWith("COMMIT:")) {
    const parsed = Number.parseInt(rawLine.slice(7), 10);
    currentTs = Number.isFinite(parsed) ? parsed : null;
  } else if (currentTs !== null && !mtimes.has(rawLine)) {
    mtimes.set(rawLine, currentTs);
  }
}

let restored = 0;
for (const [relPath, ts] of mtimes) {
  const fullPath = path.join(repoRoot, relPath);
  let stat;
  try {
    stat = lstatSync(fullPath);
  } catch {
    continue;
  }
  if (!stat.isFile()) continue;
  if (!dryRun) {
    utimesSync(fullPath, ts, ts);
  }
  restored += 1;
}

const elapsed = Date.now() - start;
const suffix = dryRun ? " (dry-run)" : "";
console.log(`Restored git mtime for ${restored} files in ${elapsed}ms${suffix}`);
