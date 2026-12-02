// db.ts
//
// Prisma client singleton for the worker process. Uses the worker's OWN generated
// client (worker/generated/prisma, built from worker/prisma/schema.prisma — see that
// file's header comment for why this is a separate generated client rather than an
// import of app/generated/prisma). Both this client and the web app's client point
// at the exact same physical SQLite file via DATABASE_URL (worker/.env resolves to
// ../app/dev.db relative to this file's working directory).
import "dotenv/config";
import { PrismaClient } from "../generated/prisma/index.js";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const dbUrl = process.env.DATABASE_URL ?? "file:../app/dev.db";
const adapter = new PrismaBetterSqlite3({ url: dbUrl });

export const prisma = new PrismaClient({
  adapter,
  log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
});
