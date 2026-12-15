// One start command for any host: builds the front-end if needed, then runs the server.
import { existsSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";

if (!existsSync("web-dist/index.html")) {
  console.log("web-dist missing, running the build once...");
  const b = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: true });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const s = spawn("npx", ["tsx", "server/index.ts"], { stdio: "inherit", shell: true });
s.on("exit", (c) => process.exit(c ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => s.kill(sig));
