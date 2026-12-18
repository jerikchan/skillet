import { spawnSync } from "node:child_process";

const TEST_SUITES = Object.freeze({
  unit: Object.freeze({
    id: "unit",
    label: "Unit tests",
    command: "pnpm",
    args: Object.freeze(["exec", "vitest", "run", "--project", "unit"]),
  }),
  integration: Object.freeze({
    id: "integration",
    label: "Integration tests",
    command: "pnpm",
    args: Object.freeze(["exec", "vitest", "run", "--project", "integration"]),
  }),
  e2e: Object.freeze({
    id: "e2e",
    label: "End-to-end tests",
    command: "pnpm",
    args: Object.freeze(["exec", "playwright", "test"]),
  }),
});

const DEFAULT_SUITE_ORDER = Object.freeze(["unit", "integration", "e2e"]);

const VALID_SUITE_NAMES = Object.freeze(Object.keys(TEST_SUITES));

const resolveRequestedSuites = (cliArgs) => {
  const requestedNames = cliArgs.length > 0 ? cliArgs : DEFAULT_SUITE_ORDER;
  const resolved = [];

  for (const name of requestedNames) {
    if (!Object.hasOwn(TEST_SUITES, name)) {
      process.stderr.write(
        `Unknown test suite "${name}". Valid suites: ${VALID_SUITE_NAMES.join(", ")}\n`
      );
      return null;
    }
    resolved.push(TEST_SUITES[name]);
  }

  return resolved;
};

const runSuite = (suite) => {
  process.stdout.write(`\n==> Running ${suite.label} (${suite.id})\n`);

  const result = spawnSync(suite.command, [...suite.args], {
    stdio: "inherit",
    env: process.env,
  });

  if (result.error) {
    process.stderr.write(
      `Failed to launch suite "${suite.id}": ${result.error.message}\n`
    );
    return 1;
  }

  if (result.signal) {
    process.stderr.write(
      `Suite "${suite.id}" terminated by signal ${result.signal}\n`
    );
    return 1;
  }

  return result.status ?? 1;
};

const main = () => {
  const suites = resolveRequestedSuites(process.argv.slice(2));
  if (!suites) {
    process.exitCode = 1;
    return;
  }

  for (const suite of suites) {
    const exitCode = runSuite(suite);
    if (exitCode !== 0) {
      process.stderr.write(
        `Suite "${suite.id}" failed with exit code ${exitCode}.\n`
      );
      process.exitCode = exitCode;
      return;
    }
  }
};

main();
