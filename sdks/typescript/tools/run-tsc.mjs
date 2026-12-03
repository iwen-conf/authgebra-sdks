#!/usr/bin/env node
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, "..");

const candidates = [
  resolve(pkgRoot, "node_modules/.bin/tsc"),
  resolve(pkgRoot, "../../fronted/web/node_modules/.bin/tsc"),
  resolve(pkgRoot, "../../../banyan-site/node_modules/.bin/tsc"),
  "tsc",
];

let chosen = "tsc";
for (const candidate of candidates) {
  if (candidate === "tsc" || existsSync(candidate)) {
    chosen = candidate;
    break;
  }
}

const result = spawnSync(chosen, process.argv.slice(2), {
  cwd: pkgRoot,
  stdio: "inherit",
});

if (result.error) {
  console.error(`Failed to execute TypeScript compiler (${chosen}): ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
