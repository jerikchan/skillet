import type { Session } from "@skillet/auth";
import type { Database } from "@skillet/db";

export interface Context {
  db: Database;
  session: Session | null;
}
