import { spawnSync } from "node:child_process";

const MS_PER_SECOND = 1000;

const VERIFY_STEPS = Object.freeze([
  Object.freeze({
    id: "install",
    label: "Frozen lockfile install",
    command: "pnpm",
    args: Object.freeze(["install", "--frozen-lockfile"]),
  }),
  Object.freeze({
    id: "check-types",
    label: "Type check",
    command: "pnpm",
    args: Object.freeze(["run", "check-types"]),
  }),
  Object.freeze({
    id: "check",
    label: "Ultracite check",
    command: "pnpm",
    args: Object.freeze(["run", "check"]),
  }),
  Object.freeze({
    id: "test",
    label: "Test suites",
    command: "pnpm",
    args: Object.freeze(["run", "test"]),
  }),
  Object.freeze({
    id: "build",
    label: "Production build",
    command: "pnpm",
    args: Object.freeze(["run", "build"]),
  }),
]);

const STEP_BY_ID = new Map(VERIFY_STEPS.map((step) => [step.id, step]));

const VALID_STEP_IDS = Object.freeze(VERIFY_STEPS.map((step) => step.id));

const formatDuration = (durationMs) =>
  `${(durationMs / MS_PER_SECOND).toFixed(2)}s`;

const resolveRequestedSteps = (cliArgs) => {
  if (cliArgs.length === 0) {
    return [...VERIFY_STEPS];
  }

  const resolved = [];

  for (const stepId of cliArgs) {
    const step = STEP_BY_ID.get(stepId);
    if (!step) {
      process.stderr.write(
        `Unknown verify step "${stepId}". Valid steps: ${VALID_STEP_IDS.join(", ")}\n`
      );
      return null;
    }
    resolved.push(step);
  }

  return resolved;
};

const runStep = (step) => {
  process.stdout.write(`\n==> Running ${step.label} (${step.id})\n`);

  const startedAt = performance.now();
  const result = spawnSync(step.command, [...step.args], {
    stdio: "inherit",
    env: process.env,
  });
  const durationMs = performance.now() - startedAt;

  if (result.error) {
    process.stderr.write(
      `Failed to launch step "${step.id}": ${result.error.message}\n`
    );
    return { step, exitCode: 1, durationMs };
  }

  if (result.signal) {
    process.stderr.write(
      `Step "${step.id}" terminated by signal ${result.signal}\n`
    );
    return { step, exitCode: 1, durationMs };
  }

  return { step, exitCode: result.status ?? 1, durationMs };
};

const writeSummary = (results, totalDurationMs) => {
  process.stdout.write("\n==> Verify summary\n");

  for (const entry of results) {
    const status = entry.exitCode === 0 ? "PASS" : "FAIL";
    process.stdout.write(
      `  [${status}] ${entry.step.id} (${entry.step.label}) - ${formatDuration(entry.durationMs)}\n`
    );
  }

  const failedEntry = results.find((entry) => entry.exitCode !== 0);
  const outcome = failedEntry ? `FAILED at "${failedEntry.step.id}"` : "PASSED";
  process.stdout.write(
    `Result: ${outcome} (${formatDuration(totalDurationMs)})\n`
  );
};

const main = () => {
  const steps = resolveRequestedSteps(process.argv.slice(2));
  if (!steps) {
    process.exitCode = 1;
    return;
  }

  const pipelineStartedAt = performance.now();
  const results = [];

  for (const step of steps) {
    const outcome = runStep(step);
    results.push(outcome);

    if (outcome.exitCode !== 0) {
      writeSummary(results, performance.now() - pipelineStartedAt);
      process.exitCode = outcome.exitCode;
      return;
    }
  }

  writeSummary(results, performance.now() - pipelineStartedAt);
};

main();
