// Bundles the Express app into api/index.js (CommonJS) so Vercel's Node runtime can load it.
// pg and better-sqlite3 stay external (Vercel installs pg; SQLite is only used locally).
import { build } from "esbuild";
await build({
  entryPoints: ["server/vercel-entry.ts"],
  outfile: "api/index.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["pg", "pg-native", "better-sqlite3"],
  footer: { js: "module.exports = module.exports.default || module.exports;" },
  logLevel: "info",
});
