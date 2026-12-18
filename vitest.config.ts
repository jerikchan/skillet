import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const rootDir = dirname(fileURLToPath(import.meta.url));

const workspaceAliases = [
  {
    find: /^@skillet\/api$/u,
    replacement: resolve(rootDir, "packages/api/src/index.ts"),
  },
  {
    find: /^@skillet\/api\/(?<subpath>.*)$/u,
    replacement: `${resolve(rootDir, "packages/api/src")}/$<subpath>`,
  },
  {
    find: /^@skillet\/auth$/u,
    replacement: resolve(rootDir, "packages/auth/src/index.ts"),
  },
  {
    find: /^@skillet\/auth\/(?<subpath>.*)$/u,
    replacement: `${resolve(rootDir, "packages/auth/src")}/$<subpath>`,
  },
  {
    find: /^@skillet\/db$/u,
    replacement: resolve(rootDir, "packages/db/src/index.ts"),
  },
  {
    find: /^@skillet\/db\/(?<subpath>.*)$/u,
    replacement: `${resolve(rootDir, "packages/db/src")}/$<subpath>`,
  },
];

export default defineConfig({
  resolve: {
    alias: workspaceAliases,
  },
  test: {
    passWithNoTests: false,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts", "packages/*/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
