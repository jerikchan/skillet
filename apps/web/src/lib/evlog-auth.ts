import type { BetterAuthInstance } from "evlog/better-auth";
import { createAuthMiddleware } from "evlog/better-auth";

import { useLogger as getLogger } from "@/lib/evlog";

import { auth } from "../services";

const identifyUser = createAuthMiddleware(auth as BetterAuthInstance, {
  exclude: ["/api/auth/**"],
  maskEmail: true,
});

export async function identifyEvlogUser(request: Request) {
  await identifyUser(
    getLogger(),
    request.headers,
    new URL(request.url).pathname
  );
}
