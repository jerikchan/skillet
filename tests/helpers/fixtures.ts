import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const helpersDir = dirname(fileURLToPath(import.meta.url));

export const FIXTURES_ROOT = resolve(helpersDir, "../fixtures");

export const resolveFixturePath = (...segments: string[]): string => {
  for (const segment of segments) {
    if (segment.includes("\0")) {
      throw new Error("Fixture path segment cannot contain null bytes");
    }
  }

  const candidate = resolve(FIXTURES_ROOT, ...segments);
  const rel = relative(FIXTURES_ROOT, candidate);

  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(
      `Fixture path "${segments.join("/")}" escapes fixtures root`
    );
  }

  return candidate;
};

export const readFixtureText = (...segments: string[]): Promise<string> => {
  const filePath = resolveFixturePath(...segments);
  return readFile(filePath, "utf8");
};

export const readFixtureBytes = async (
  ...segments: string[]
): Promise<Uint8Array> => {
  const filePath = resolveFixturePath(...segments);
  const buffer = await readFile(filePath);
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
};

export const withTempDir = async <T>(
  prefix: string,
  fn: (dirPath: string) => Promise<T>
): Promise<T> => {
  const dirPath = await mkdtemp(join(tmpdir(), prefix));
  try {
    return await fn(dirPath);
  } finally {
    await rm(dirPath, { recursive: true, force: true });
  }
};
