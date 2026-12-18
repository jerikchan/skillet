export interface TestServiceConfig {
  readonly betterAuthSecret: string;
  readonly databaseUrl: string;
  readonly e2eBaseUrl: string;
  readonly e2ePort: number;
  readonly s3AccessKey: string;
  readonly s3Endpoint: string;
  readonly s3SecretKey: string;
}

const DEFAULT_E2E_PORT = 3101;
const MIN_PORT = 1;
const MAX_PORT = 65_535;

export const DEFAULT_TEST_SERVICE_CONFIG: TestServiceConfig = Object.freeze({
  databaseUrl:
    "postgresql://skillet_test:skillet_test@127.0.0.1:15432/skillet_test",
  s3Endpoint: "http://127.0.0.1:19000",
  s3AccessKey: "skillet-test-access",
  s3SecretKey: "skillet-test-secret-key",
  e2ePort: DEFAULT_E2E_PORT,
  e2eBaseUrl: `http://127.0.0.1:${DEFAULT_E2E_PORT}`,
  betterAuthSecret: "skillet-e2e-test-secret-do-not-use-in-production-0000",
});

const parsePort = (rawPort: string | undefined): number => {
  if (!rawPort) {
    return DEFAULT_E2E_PORT;
  }
  const parsed = Number.parseInt(rawPort, 10);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_PORT ||
    parsed > MAX_PORT ||
    String(parsed) !== rawPort.trim()
  ) {
    throw new Error(`Invalid E2E_PORT value: "${rawPort}"`);
  }
  return parsed;
};

export const getTestServiceConfig = (
  env: NodeJS.ProcessEnv = process.env
): TestServiceConfig => {
  const e2ePort = parsePort(env.E2E_PORT);
  const e2eBaseUrl = env.E2E_BASE_URL ?? `http://127.0.0.1:${e2ePort}`;

  return {
    databaseUrl:
      env.TEST_DATABASE_URL ?? DEFAULT_TEST_SERVICE_CONFIG.databaseUrl,
    s3Endpoint: env.TEST_S3_ENDPOINT ?? DEFAULT_TEST_SERVICE_CONFIG.s3Endpoint,
    s3AccessKey:
      env.TEST_S3_ACCESS_KEY ?? DEFAULT_TEST_SERVICE_CONFIG.s3AccessKey,
    s3SecretKey:
      env.TEST_S3_SECRET_KEY ?? DEFAULT_TEST_SERVICE_CONFIG.s3SecretKey,
    e2ePort,
    e2eBaseUrl,
    betterAuthSecret:
      env.TEST_BETTER_AUTH_SECRET ??
      DEFAULT_TEST_SERVICE_CONFIG.betterAuthSecret,
  };
};
