import pg from "pg";

export function database() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  return new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3_000, statement_timeout: 5_000 });
}
