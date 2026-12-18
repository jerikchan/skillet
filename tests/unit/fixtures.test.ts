import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  FIXTURES_ROOT,
  readFixtureBytes,
  readFixtureText,
  resolveFixturePath,
  withTempDir,
} from "../helpers/fixtures";
import {
  DEFAULT_TEST_SERVICE_CONFIG,
  getTestServiceConfig,
} from "../helpers/test-env";

const pathExists = async (targetPath: string): Promise<boolean> => {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
};

describe("fixture helpers", () => {
  it("resolves and reads text and bytes for valid fixtures", async () => {
    const skillPath = resolveFixturePath("skills", "minimal-skill", "SKILL.md");
    expect(skillPath.startsWith(FIXTURES_ROOT)).toBe(true);

    const text = await readFixtureText("skills", "minimal-skill", "SKILL.md");
    expect(text).toContain("name: minimal-skill");
    expect(text).toContain(
      "description: Minimal skill fixture for automated tests."
    );

    const bytes = await readFixtureBytes("skills", "minimal-skill", "SKILL.md");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(bytes)).toBe(text);
  });

  it("rejects path traversal and null bytes outside the fixtures root", () => {
    expect(() => resolveFixturePath("..", "..", "package.json")).toThrow(
      "escapes fixtures root"
    );
    expect(() => resolveFixturePath("skills", "..", "..", "helpers")).toThrow(
      "escapes fixtures root"
    );
    expect(() => resolveFixturePath("/etc/passwd")).toThrow(
      "escapes fixtures root"
    );
    expect(() => resolveFixturePath("skills\0minimal")).toThrow("null bytes");
  });

  it("cleans up temporary directories on success", async () => {
    let createdDir = "";

    const result = await withTempDir("skillet-unit-ok-", async (dirPath) => {
      createdDir = dirPath;
      const markerPath = join(dirPath, "marker.txt");
      await writeFile(markerPath, "ok", "utf8");
      expect(await pathExists(markerPath)).toBe(true);
      return "done";
    });

    expect(result).toBe("done");
    expect(createdDir).not.toBe("");
    expect(await pathExists(createdDir)).toBe(false);
  });

  it("cleans up temporary directories when the callback throws", async () => {
    let createdDir = "";

    await expect(
      withTempDir("skillet-unit-err-", async (dirPath) => {
        createdDir = dirPath;
        await writeFile(join(dirPath, "marker.txt"), "fail", "utf8");
        throw new Error("expected callback failure");
      })
    ).rejects.toThrow("expected callback failure");

    expect(createdDir).not.toBe("");
    expect(await pathExists(createdDir)).toBe(false);
  });
});

describe("test service environment config", () => {
  it("returns isolated defaults matching docker-compose.test.yml", () => {
    const config = getTestServiceConfig({});

    expect(config).toEqual(DEFAULT_TEST_SERVICE_CONFIG);
    expect(config.databaseUrl).toBe(
      "postgresql://skillet_test:skillet_test@127.0.0.1:15432/skillet_test"
    );
    expect(config.s3Endpoint).toBe("http://127.0.0.1:19000");
    expect(config.s3AccessKey).toBe("skillet-test-access");
    expect(config.s3SecretKey).toBe("skillet-test-secret-key");
    expect(config.e2ePort).toBe(3101);
    expect(config.e2eBaseUrl).toBe("http://127.0.0.1:3101");
  });

  it("supports environment overrides and rejects invalid E2E_PORT", () => {
    const overridden = getTestServiceConfig({
      E2E_PORT: "4123",
      TEST_DATABASE_URL: "postgresql://custom:custom@127.0.0.1:15433/custom",
      TEST_S3_ENDPOINT: "http://127.0.0.1:19001",
    });

    expect(overridden.e2ePort).toBe(4123);
    expect(overridden.e2eBaseUrl).toBe("http://127.0.0.1:4123");
    expect(overridden.databaseUrl).toBe(
      "postgresql://custom:custom@127.0.0.1:15433/custom"
    );
    expect(overridden.s3Endpoint).toBe("http://127.0.0.1:19001");

    expect(() => getTestServiceConfig({ E2E_PORT: "not-a-port" })).toThrow(
      "Invalid E2E_PORT"
    );
    expect(() => getTestServiceConfig({ E2E_PORT: "70000" })).toThrow(
      "Invalid E2E_PORT"
    );
  });
});
