// Builds the React dashboard into `src/web/dist` so the Rust backend can
// serve it as static files (the Bun backend bundles it in memory instead).
//
// Usage: bun scripts/build-web.ts            (development bundle)
//        NODE_ENV=production bun scripts/build-web.ts

import { existsSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const webDir = join(root, "src", "web");
const outDir = join(webDir, "dist");
const isDev = process.env.NODE_ENV !== "production";

await rm(outDir, { recursive: true, force: true });
await mkdir(join(outDir, "_web"), { recursive: true });

const result = await Bun.build({
  entrypoints: [join(webDir, "main.tsx")],
  target: "browser",
  minify: !isDev,
  sourcemap: isDev ? "inline" : "none",
  define: {
    "process.env.NODE_ENV": JSON.stringify(isDev ? "development" : "production"),
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const output of result.outputs) {
  const bytes = new Uint8Array(await output.arrayBuffer());
  if (output.kind === "entry-point") {
    await writeFile(join(outDir, "_web", "main.js"), bytes);
  } else if (output.kind === "asset" && output.path.endsWith(".css")) {
    await writeFile(join(outDir, "_web", "main.css"), bytes);
  } else if (output.kind === "asset") {
    const name = output.path.split(/[\\/]/).pop()!;
    await writeFile(join(outDir, "_web", name), bytes);
  }
}

// Public assets are referenced both as `/favicon.ico` (root) and
// `/public/fonts/...` (nested), so copy them to both locations.
const publicDir = join(webDir, "public");
if (existsSync(publicDir)) {
  await cp(publicDir, join(outDir, "public"), { recursive: true });
  await cp(publicDir, outDir, { recursive: true });
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<link rel="icon" type="image/x-icon" href="/favicon.ico" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<meta name="theme-color" content="#0B0D12" />
<link
  rel="preload"
  href="/public/fonts/Geist-Variable.woff2"
  as="font"
  type="font/woff2"
  crossorigin
/>
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Neko-Router | High Performance AI Gateway</title>
<link rel="stylesheet" href="/public/fonts.css" />
<link rel="stylesheet" href="/_web/main.css" />
</head>
<body>
<div id="root"></div>
<script type="module" src="/_web/main.js"></script>
</body>
</html>`;

await writeFile(join(outDir, "index.html"), html);
console.log(`[web] dashboard built into ${outDir} (${isDev ? "development" : "production"})`);
