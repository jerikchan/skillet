import { t } from "@skillet/api";
import type { Context } from "@skillet/api/context";
import { appRouter } from "@skillet/api/routers/index";
import type { Session } from "@skillet/auth";
import type { Database } from "@skillet/db";
import { describe, expect, it } from "vitest";

const createCaller = t.createCallerFactory(appRouter);

const createTestContext = (session: Session | null): Context => ({
  db: undefined as unknown as Database,
  session,
});

const createSessionFixture = (): Session => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const expiresAt = new Date("2026-01-02T00:00:00.000Z");

  return {
    session: {
      id: "sess_test_001",
      userId: "user_test_001",
      token: "test-session-token",
      createdAt: now,
      updatedAt: now,
      expiresAt,
      ipAddress: "127.0.0.1",
      userAgent: "vitest",
    },
    user: {
      id: "user_test_001",
      name: "Test Author",
      email: "author@example.test",
      emailVerified: true,
      image: null,
      createdAt: now,
      updatedAt: now,
    },
  };
};

describe("tRPC appRouter baseline", () => {
  it("returns OK from healthCheck without authentication", async () => {
    const caller = createCaller(createTestContext(null));

    await expect(caller.healthCheck()).resolves.toBe("OK");
  });

  it("rejects privateData with UNAUTHORIZED when session is null", async () => {
    const caller = createCaller(createTestContext(null));

    await expect(caller.privateData()).rejects.toMatchObject({
      name: "TRPCError",
      code: "UNAUTHORIZED",
    });
  });

  it("returns private data and user when authenticated", async () => {
    const session = createSessionFixture();
    const caller = createCaller(createTestContext(session));

    await expect(caller.privateData()).resolves.toEqual({
      message: "This is private",
      user: session.user,
    });
  });
});
