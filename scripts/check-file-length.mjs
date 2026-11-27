// Fails when a source file grows past 500 lines (CODING_STANDARDS.md, "Files by concern").
// Run from anywhere:  node scripts/check-file-length.mjs [--update]
//
// Files already past the limit are listed in file-length-baseline.json with
// their line count. They may shrink, never grow: a listed file over its
// count, or an unlisted file over the limit, fails the check.
// --update rewrites the baseline from the current tree. Use it after a
// split (to lower a count) or when the review accepts a longer file; the
// baseline diff shows that choice in the PR.

import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const limit = 500;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "scripts", "file-length-baseline.json");
const scanned = ["crates", "app/src"];
const extensions = /\.(rs|ts|html|css)$/;
const skippedDirs = new Set(["node_modules", "target", "gen"]);

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skippedDirs.has(entry.name)) yield* files(path);
    } else if (extensions.test(entry.name)) {
      yield path;
    }
  }
}

function lineCount(text) {
  const lines = text.split(/\r?\n/);
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

const long = {};
for (const dir of scanned) {
  for await (const path of files(join(root, dir))) {
    const count = lineCount(await readFile(path, "utf8"));
    if (count > limit) long[relative(root, path).replaceAll("\\", "/")] = count;
  }
}
const sorted = Object.fromEntries(
  Object.entries(long).sort(([a], [b]) => a.localeCompare(b)),
);

if (process.argv.includes("--update")) {
  await writeFile(baselinePath, JSON.stringify(sorted, null, 2) + "\n");
  console.log(
    `Baseline updated: ${Object.keys(sorted).length} files over ${limit} lines.`,
  );
  process.exit(0);
}

const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
const failures = [];
const shrunk = [];
for (const [path, count] of Object.entries(sorted)) {
  const allowed = baseline[path];
  if (allowed === undefined)
    failures.push(`${path}: ${count} lines, past the ${limit}-line limit`);
  else if (count > allowed)
    failures.push(`${path}: ${count} lines, up from ${allowed}`);
  else if (count < allowed) shrunk.push(path);
}
for (const path of Object.keys(baseline)) {
  if (!(path in sorted)) shrunk.push(path);
}

if (shrunk.length) {
  console.log(
    `Shorter than the baseline (lower it with --update): ${shrunk.join(", ")}`,
  );
}
if (failures.length) {
  console.error(
    "Files past their line limit. Split the file by concern, or, if the review",
  );
  console.error(
    "accepts the length, run `node scripts/check-file-length.mjs --update`:",
  );
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log("File lengths OK.");
