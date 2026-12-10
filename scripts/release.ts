// Bumps the backend version, commits it and creates the release tag.
//
// Usage: bun scripts/release.ts 1.2.3
// Then:  git push && git push origin v1.2.3
//
// Pushing the tag triggers .github/workflows/release.yml, which verifies the
// tree, builds the dashboard + Linux binary, pushes the GHCR image and creates
// the GitHub release with generated notes.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const raw = process.argv[2]?.trim();
const version = raw?.replace(/^v/, "");

if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Usage: bun scripts/release.ts <version>   e.g. 1.2.3");
  process.exit(1);
}

const tag = `v${version}`;
const root = join(import.meta.dir, "..");
const cargoPath = join(root, "backend", "Cargo.toml");

const cargo = await readFile(cargoPath, "utf8");
const next = cargo.replace(/^version = ".*"$/m, `version = "${version}"`);
if (next === cargo) {
  console.error(`Could not find a package version line in ${cargoPath}`);
  process.exit(1);
}
await writeFile(cargoPath, next);

// Refresh Cargo.lock for the workspace package.
const check = Bun.spawnSync(["cargo", "check", "--manifest-path", "backend/Cargo.toml"], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});
if (check.exitCode !== 0) {
  console.error("cargo check failed; Cargo.toml was updated but nothing was committed.");
  process.exit(check.exitCode ?? 1);
}

const git = (...args: string[]) => {
  const result = Bun.spawnSync(["git", ...args], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (result.exitCode !== 0) {
    process.exit(result.exitCode ?? 1);
  }
};

git("add", "backend/Cargo.toml", "backend/Cargo.lock");
git("commit", "-m", `chore(release): ${tag}`);
git("tag", "-a", tag, "-m", `Neko-Router ${tag}`);

console.log(`\nCreated ${tag}. Publish it with:\n  git push && git push origin ${tag}`);
