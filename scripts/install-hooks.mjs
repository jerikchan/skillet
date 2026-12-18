import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const shouldInstallHooks = () => {
  if (!existsSync(resolve(REPO_ROOT, ".git"))) {
    return false;
  }

  if (process.env.CI === "true") {
    return false;
  }

  if (process.env.LEFTHOOK === "0") {
    return false;
  }

  return true;
};

const main = () => {
  if (!shouldInstallHooks()) {
    return;
  }

  const result = spawnSync("pnpm", ["exec", "lefthook", "install"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: process.env,
  });

  if (result.error) {
    process.stderr.write(
      `Failed to install git hooks via lefthook: ${result.error.message}\n`
    );
    process.exitCode = 1;
    return;
  }

  if (result.signal) {
    process.stderr.write(
      `Lefthook hook installation terminated by signal ${result.signal}\n`
    );
    process.exitCode = 1;
    return;
  }

  if ((result.status ?? 1) !== 0) {
    process.exitCode = result.status ?? 1;
  }
};

main();
