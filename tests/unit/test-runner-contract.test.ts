import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { withTempDir } from "../helpers/fixtures";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TEST_RUNNER_SCRIPT = join(REPO_ROOT, "scripts", "test.mjs");

describe("unified test runner contract", () => {
  it("exits non-zero with valid suite names when given an unknown suite", () => {
    const result = spawnSync(
      process.execPath,
      [TEST_RUNNER_SCRIPT, "nonexistent"],
      {
        cwd: REPO_ROOT,
        encoding: "utf8",
      }
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unknown test suite "nonexistent"');
    expect(result.stderr).toContain("unit");
    expect(result.stderr).toContain("integration");
    expect(result.stderr).toContain("e2e");
  });

  it("propagates a non-zero exit code when a Vitest suite fails", async () => {
    await withTempDir("skillet-vitest-fail-", async (dirPath) => {
      const tempConfigPath = join(dirPath, "vitest.config.mjs");
      const failingTestPath = join(dirPath, "intentional.test.mjs");

      await writeFile(
        tempConfigPath,
        [
          "export default {",
          "  test: {",
          '    include: ["intentional.test.mjs"],',
          '    environment: "node",',
          "  },",
          "};",
          "",
        ].join("\n"),
        "utf8"
      );

      await writeFile(
        failingTestPath,
        [
          'import { expect, it } from "vitest";',
          'it("intentional failure", () => {',
          "  expect(1).toBe(2);",
          "});",
          "",
        ].join("\n"),
        "utf8"
      );

      const result = spawnSync(
        "pnpm",
        [
          "exec",
          "vitest",
          "run",
          "--config",
          tempConfigPath,
          "--root",
          dirPath,
        ],
        {
          cwd: REPO_ROOT,
          encoding: "utf8",
        }
      );

      expect(result.error).toBeUndefined();
      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain(
        "intentional failure"
      );
    });
  });
});
