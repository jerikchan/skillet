import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VERIFY_RUNNER_SCRIPT = join(REPO_ROOT, "scripts", "verify.mjs");

describe("verify runner contract", () => {
  it("exits non-zero with valid step ids when given an unknown step", () => {
    const result = spawnSync(
      process.execPath,
      [VERIFY_RUNNER_SCRIPT, "unknown-step"],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
      }
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unknown verify step "unknown-step"');
    expect(result.stderr).toContain("install");
    expect(result.stderr).toContain("check-types");
    expect(result.stderr).toContain("check");
    expect(result.stderr).toContain("test");
    expect(result.stderr).toContain("build");
  });
});
