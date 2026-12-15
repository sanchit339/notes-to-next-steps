// Dev/test helper: an in-memory Postgres (PGlite) that speaks the real Postgres wire protocol.
// Lets you run the exact production code path (the 'pg' driver) without installing Postgres.
//   node scripts/local-postgres.mjs        ->  DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
const db = await PGlite.create(process.env.PGLITE_DIR || undefined);
const server = new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1" });
await server.start();
console.log("local postgres (PGlite) listening on postgres://postgres:postgres@localhost:5433/postgres");
