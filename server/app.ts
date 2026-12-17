import express from "express";
import fs from "node:fs";
import path from "node:path";
import { databaseUrl, getDb } from "./db";
import { llmConfigured } from "./llm";
import { runPipeline } from "./pipeline";
import { seedWorkspace } from "./seed";
import type { Drill, RunDetail, RunEvent, RunSummary, Task } from "../shared/types";
import { LIMITS } from "../shared/types";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "400kb" }));

  // Vercel rewrites keep the original URL, but be tolerant if the function name leaks into the path.
  app.use((req, _res, next) => {
    if (req.url.startsWith("/api/index")) req.url = req.url.replace("/api/index", "/api") || "/api";
    next();
  });

  const workspace = (req: express.Request) => {
    const w = String(req.header("x-workspace") || "demo").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);
    return w || "demo";
  };

  // Small per-instance rate limit so a public link cannot be used to hammer the LLM key.
  const hits = new Map<string, number[]>();
  const limited = (ip: string) => {
    const t = Date.now();
    const arr = (hits.get(ip) || []).filter((x) => t - x < 10 * 60_000);
    arr.push(t);
    hits.set(ip, arr);
    return arr.length > 40;
  };

  app.get("/api/health", async (_req, res) => {
    try {
      const db = await getDb();
      res.json({ ok: true, database: db.kind, llm: llmConfigured(), maxChars: LIMITS.maxChars });
    } catch (e: any) {
      res.status(503).json({ ok: false, database: databaseUrl() ? "postgres" : "none", llm: llmConfigured(), error: e?.message || "database unavailable" });
    }
  });

  const originOf = (req: express.Request) => {
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    return proto + "://" + req.headers.host;
  };

  // Sample runs fetch the app's own demo pages. On Vercel the request host can be the
  // deployment URL, which sits behind Vercel's login, so use the public production domain.
  const seedHost = (req: express.Request) => process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host;
  const seedOrigin = (req: express.Request) => (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : originOf(req));

  const rowToTask = (r: any): Task => ({ id: r.id, run_id: r.run_id, title: r.title, priority: Number(r.priority) as 1 | 2 | 3, score: Number(r.score), due_hint: r.due_hint, tags: JSON.parse(r.tags || "[]"), done: !!Number(r.done), created_at: Number(r.created_at) });
  const rowToRun = (r: any): RunSummary => ({ id: r.id, created_at: Number(r.created_at), status: r.status, source: r.source, mode: r.mode, total_ms: r.total_ms == null ? null : Number(r.total_ms), task_count: Number(r.task_count), error_code: r.error_code, error_message: r.error_message, preview: String(r.input || r.url || "").replace(/\s+/g, " ").slice(0, 90) });

  app.get("/api/state", async (req, res) => {
    try {
      const db = await getDb();
      const ws = workspace(req);
      // ?seed=1 (sent by the page for personal workspaces): copy the sample runs in, once.
      if (req.query.seed === "1") await seedWorkspace(ws, seedOrigin(req), seedHost(req)).catch(() => 0);
      const [tasks, runs, draft] = await Promise.all([
        db.all("SELECT * FROM tasks WHERE workspace = ? ORDER BY done ASC, priority ASC, score DESC, created_at DESC LIMIT 300", [ws]),
        db.all("SELECT id, created_at, status, source, mode, total_ms, task_count, error_code, error_message, SUBSTR(COALESCE(NULLIF(input, ''), url, ''), 1, 120) AS input FROM runs WHERE workspace = ? ORDER BY created_at DESC LIMIT 40", [ws]),
        db.all<{ text: string; url: string }>("SELECT text, url FROM drafts WHERE workspace = ?", [ws]),
      ]);
      res.json({ tasks: tasks.map(rowToTask), runs: runs.map(rowToRun), draft: draft[0] || { text: "", url: "" }, database: db.kind, llm: llmConfigured() });
    } catch (e: any) {
      res.status(503).json({ error: e?.message || "database unavailable" });
    }
  });

  app.put("/api/draft", async (req, res) => {
    try {
      const db = await getDb();
      const text = String(req.body?.text ?? "").slice(0, 60000);
      const url = String(req.body?.url ?? "").slice(0, 2000);
      await db.run(
        "INSERT INTO drafts (workspace, text, url, updated_at) VALUES (?,?,?,?) ON CONFLICT (workspace) DO UPDATE SET text = excluded.text, url = excluded.url, updated_at = excluded.updated_at",
        [workspace(req), text, url, Date.now()],
      );
      res.json({ ok: true });
    } catch (e: any) {
      res.status(503).json({ error: e?.message || "database unavailable" });
    }
  });

  // One request = one run. The response is a live Server-Sent-Events stream (text/event-stream framing)
  // of the real step events, so it works inside a single serverless function invocation.
  app.post("/api/runs", async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    const url = typeof req.body?.url === "string" ? req.body.url : "";
    const drill: Drill = ["llm_outage", "llm_timeout"].includes(req.body?.drill) ? req.body.drill : "none";
    if (limited(req.ip || "x")) return void res.status(429).json({ error: "Too many runs from this address. Wait a few minutes and try again. Your input is kept in the box." });
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    const send = (event: string, data: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n");
    };
    const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(": keep-alive\n\n"); }, 10_000);
    try {
      const result = await runPipeline({ text, url, drill, workspace: workspace(req), ownHost: req.headers.host }, (ev: RunEvent) => send("step", ev));
      send("result", { runId: result.runId, status: result.status, tasks: result.tasks });
    } catch (e: any) {
      send("error", { message: "Could not start the run: " + (e?.message || "server error") + ". Your input is kept in the box." });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  app.get("/api/runs/:id", async (req, res) => {
    try {
      const db = await getDb();
      const rows = await db.all("SELECT * FROM runs WHERE id = ? AND workspace = ?", [req.params.id, workspace(req)]);
      if (!rows[0]) return void res.status(404).json({ error: "Run not found" });
      const evs = await db.all("SELECT * FROM run_events WHERE run_id = ? ORDER BY seq ASC", [req.params.id]);
      const events: RunEvent[] = evs.map((e: any) => ({
        seq: Number(e.seq), step: e.step, kind: e.kind, at: Number(e.at_ms), durationMs: e.duration_ms == null ? undefined : Number(e.duration_ms), attempt: e.attempt == null ? undefined : Number(e.attempt),
        fatal: e.fatal == null ? undefined : !!Number(e.fatal), detail: e.detail, input: e.data_in ? JSON.parse(e.data_in) : undefined, output: e.data_out ? JSON.parse(e.data_out) : undefined,
      }));
      const detail: RunDetail = { ...rowToRun(rows[0]), input: rows[0].input, url: rows[0].url, events };
      res.json(detail);
    } catch (e: any) {
      res.status(503).json({ error: e?.message || "database unavailable" });
    }
  });

  app.patch("/api/tasks/:id", async (req, res) => {
    try {
      const db = await getDb();
      await db.run("UPDATE tasks SET done = ? WHERE id = ? AND workspace = ?", [req.body?.done ? 1 : 0, req.params.id, workspace(req)]);
      res.json({ ok: true });
    } catch (e: any) { res.status(503).json({ error: e?.message }); }
  });

  app.delete("/api/tasks/:id", async (req, res) => {
    try {
      const db = await getDb();
      await db.run("DELETE FROM tasks WHERE id = ? AND workspace = ?", [req.params.id, workspace(req)]);
      res.json({ ok: true });
    } catch (e: any) { res.status(503).json({ error: e?.message }); }
  });

  // ---- Demo pages the app can fetch from itself, to try the URL step and its failure paths. ----
  const flaky = new Map<string, number>();
  const SAMPLE = [
    "Notes from the weekly sync",
    "- Priya will send the revised invoice by Friday",
    "- Need to book flights for the Pune offsite, urgent, before 20 Dec",
    "- Review the pull request for the login bug tomorrow",
    "- Maybe look into a new standing desk someday",
    "We talked about the roadmap and the budget.",
    "TODO: update the team wiki",
  ].join("\n");
  app.get("/api/demo/notes", (_req, res) => void res.type("text/plain").send(SAMPLE));
  app.get("/api/demo/launch", (_req, res) => void res.type("text/plain").send([
    "Launch checklist from the product doc",
    "- Meera must send the launch email to customers on launch day, urgent",
    "- Review the pricing page copy tomorrow",
    "- Set up the analytics dashboard for launch metrics by Friday",
    "- Update the FAQ with billing questions",
    "- Maybe record a launch video someday",
  ].join("\n")));
  app.get("/api/demo/missing", (_req, res) => void res.status(404).type("text/plain").send("Not found"));
  app.get("/api/demo/slow", (req, res) => {
    const t = setTimeout(() => res.type("text/plain").send("Too late"), 20_000);
    res.on("close", () => clearTimeout(t));
  });
  app.get("/api/demo/flaky", (req, res) => {
    const k = String(req.query.k || "x");
    const n = (flaky.get(k) || 0) + 1;
    flaky.set(k, n);
    if (flaky.size > 500) flaky.clear();
    if (n === 1) return void res.status(503).type("text/plain").send("Try again");
    res.type("text/plain").send(SAMPLE);
  });

  // ---- Static front-end for local / non-Vercel hosting (Vercel serves web-dist itself). ----
  const dist = path.resolve(process.cwd(), "web-dist");
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { maxAge: "1h", index: "index.html" }));
    app.get(/^\/(?!api\/).*/, (_req, res) => void res.sendFile(path.join(dist, "index.html")));
  }
  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found" }));
  return app;
}
