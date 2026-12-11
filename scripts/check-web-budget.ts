// Checks the gzipped size of the built web bundle against the delivery
// budgets: 180 KB for JavaScript and 15 KB for CSS.
//
// Usage: bun scripts/check-web-budget.ts  (after building src/web/dist)

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const JS_BUDGET = 180 * 1024;
const CSS_BUDGET = 15 * 1024;

const root = join(import.meta.dir, "..");
const webOutDir = join(root, "src", "web", "dist", "_web");

interface Row {
  file: string;
  raw: number;
  gzip: number;
}

const entries = await readdir(webOutDir, { withFileTypes: true }).catch(() => {
  console.error(`[budget] no build output at ${webOutDir}; run the web build first`);
  process.exit(1);
});

const files = entries
  .filter((entry) => entry.isFile() && /\.(?:js|css)$/.test(entry.name))
  .map((entry) => entry.name)
  .sort();

if (files.length === 0) {
  console.error(`[budget] no JS or CSS files found in ${webOutDir}`);
  process.exit(1);
}

const rows: Row[] = [];
for (const file of files) {
  const raw = await readFile(join(webOutDir, file));
  rows.push({ file, raw: raw.byteLength, gzip: gzipSync(raw).byteLength });
}

const sum = (items: Row[], key: "raw" | "gzip") =>
  items.reduce((total, item) => total + item[key], 0);

const jsRows = rows.filter((row) => row.file.endsWith(".js"));
const cssRows = rows.filter((row) => row.file.endsWith(".css"));
const jsGzip = sum(jsRows, "gzip");
const cssGzip = sum(cssRows, "gzip");

const format = (bytes: number) => `${bytes.toLocaleString("en-US")} B`;
const width = (header: string, values: string[]) =>
  Math.max(header.length, ...values.map((value) => value.length));

const rawWidth = width(
  "RAW",
  rows.map((row) => format(row.raw)),
);
const gzipWidth = width(
  "GZIP",
  rows.map((row) => format(row.gzip)),
);
const fileWidth = width(
  "FILE",
  rows.map((row) => row.file),
);

console.log(
  `${"FILE".padEnd(fileWidth)}  ${"RAW".padStart(rawWidth)}  ${"GZIP".padStart(gzipWidth)}`,
);
for (const row of rows) {
  console.log(
    `${row.file.padEnd(fileWidth)}  ${format(row.raw).padStart(rawWidth)}  ${format(row.gzip).padStart(gzipWidth)}`,
  );
}

console.log("");
console.log(
  `${"JS".padEnd(fileWidth)}  ${format(sum(jsRows, "raw")).padStart(rawWidth)}  ${format(jsGzip).padStart(gzipWidth)}`,
);
console.log(
  `${"CSS".padEnd(fileWidth)}  ${format(sum(cssRows, "raw")).padStart(rawWidth)}  ${format(cssGzip).padStart(gzipWidth)}`,
);

const failures: string[] = [];
if (jsGzip > JS_BUDGET)
  failures.push(`JS gzip ${format(jsGzip)} exceeds the ${format(JS_BUDGET)} budget`);
if (cssGzip > CSS_BUDGET) {
  failures.push(`CSS gzip ${format(cssGzip)} exceeds the ${format(CSS_BUDGET)} budget`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`[budget] FAIL: ${failure}`);
  process.exit(1);
}

console.log(
  `[budget] OK: JS ${format(jsGzip)} / ${format(JS_BUDGET)}, CSS ${format(cssGzip)} / ${format(CSS_BUDGET)}`,
);
