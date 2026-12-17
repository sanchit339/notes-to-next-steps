import { getDb } from "./db";
import { runPipeline } from "./pipeline";
import type { Drill } from "../shared/types";

/**
 * Sample runs copied into a brand-new personal workspace, so Run history and Compare
 * have something to show on a first visit. Each is first recorded once by the real
 * pipeline (timings, retries and payloads are measured, not invented), then copied.
 */
const HOUR = 3_600_000;
const SEEDS: { key: string; text: string; url: (origin: string) => string; drill: Drill; ageMs: number }[] = [
  {
    key: "jobs",
    ageMs: 26 * HOUR,
    drill: "none",
    url: () => "",
    text: [
      "Job hunt brain dump (this week)",
      "- apply to 3 Java / Spring Boot roles in Pune by Friday",
      "- update resume with the voice bot project, urgent",
      "- need to follow up with the recruiter tomorrow",
      "- practice Apache Camel routes before the interview on Monday",
      "- maybe write a blog post about it someday",
      "Remember to pay the electricity bill today.",
      "Email Priya about the referral before the weekend.",
      "We talked about salary expectations but nothing is decided.",
    ].join("\n"),
  },
  {
    key: "launch",
    ageMs: 5 * HOUR,
    drill: "none",
    url: (origin) => origin + "/api/demo/launch",
    text: [
      "Sprint planning, product launch",
      "- book the launch webinar slot by Wednesday",
      "- design needs to finish the pricing page before the launch",
      "We agreed the launch is the top priority this sprint.",
    ].join("\n"),
  },
  {
    key: "incident",
    ageMs: 40 * 60_000,
    drill: "none",
    url: (origin) => origin + "/api/demo/missing",
    text: [
      "Incident 4821 triage notes",
      "- need to roll back the checkout deploy asap",
      "- Arjun needs to check the payment gateway logs today",
      "- write the incident postmortem by Friday",
      "- add an alert on checkout error rate next sprint",
      "- maybe clean up the old dashboards someday",
      "Root cause still unknown. Timeline attached in the incident doc (link above).",
    ].join("\n"),
  },
];

// v2: v1 templates on Vercel fetched the login-protected deployment URL.
const templateWs = (key: string) => "seedtpl2-" + key;

async function ensureTemplate(key: string, origin: string, ownHost: string | undefined) {
  const db = await getDb();
  const ws = templateWs(key);
  const have = await db.all("SELECT id FROM runs WHERE workspace = ? AND status IN ('done','failed')", [ws]);
  if (have.length) return;
  const s = SEEDS.find((x) => x.key === key)!;
  await runPipeline({ text: s.text, url: s.url(origin), drill: s.drill, workspace: ws, ownHost }, () => {});
}

/** Copies the sample runs (and their tasks) into a workspace, once. Safe to call repeatedly and concurrently. */
export async function seedWorkspace(ws: string, origin: string, ownHost: string | undefined): Promise<number> {
  const db = await getDb();
  if (ws === "demo" || ws.startsWith("seedtpl")) return 0;
  const claimed = await db.run("INSERT INTO workspace_seeds (workspace, seeded_at) VALUES (?, ?) ON CONFLICT (workspace) DO NOTHING", [ws, Date.now()]);
  if (!claimed) return 0;
  // A workspace that already has data (e.g. someone typed its name before seeding existed) is left alone.
  const existing = await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM runs WHERE workspace = ?", [ws]);
  if (Number(existing[0]?.n) > 0) return 0;

  let copied = 0;
  for (const s of SEEDS) {
    try {
      await ensureTemplate(s.key, origin, ownHost);
      const runs = await db.all("SELECT * FROM runs WHERE workspace = ? AND status IN ('done','failed') ORDER BY created_at ASC LIMIT 1", [templateWs(s.key)]);
      const src = runs[0];
      if (!src) continue;
      const id = crypto.randomUUID();
      const at = Date.now() - s.ageMs;
      await db.run(
        "INSERT INTO runs (id, workspace, created_at, status, source, input, url, mode, total_ms, task_count, error_code, error_message) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        [id, ws, at, src.status, src.source, src.input, src.url, src.mode, src.total_ms, src.task_count, src.error_code, src.error_message],
      );
      const evs = await db.all("SELECT * FROM run_events WHERE run_id = ? ORDER BY seq ASC", [src.id]);
      if (evs.length) {
        const ph = evs.map(() => "(?,?,?,?,?,?,?,?,?,?,?)").join(",");
        const params: (string | number | null)[] = [];
        for (const e of evs) {
          // The receive step names the run it stored; point it at the copy.
          const detail = String(e.detail).replace(/as run [0-9a-f]{8}/, "as run " + id.slice(0, 8));
          let out = e.data_out;
          if (out) { try { const o = JSON.parse(out); if (o && o.runId === src.id) { o.runId = id; out = JSON.stringify(o); } } catch { /* keep */ } }
          let inp = e.data_in;
          if (inp) { try { const o = JSON.parse(inp); if (o && o.workspace) { o.workspace = ws; inp = JSON.stringify(o); } } catch { /* keep */ } }
          params.push(id, e.seq, e.step, e.kind, e.at_ms, e.duration_ms, e.attempt, e.fatal, detail, inp, out);
        }
        await db.run("INSERT INTO run_events (run_id, seq, step, kind, at_ms, duration_ms, attempt, fatal, detail, data_in, data_out) VALUES " + ph, params);
      }
      const tasks = await db.all("SELECT * FROM tasks WHERE run_id = ?", [src.id]);
      const have = new Set((await db.all<{ norm_title: string }>("SELECT norm_title FROM tasks WHERE workspace = ?", [ws])).map((r) => r.norm_title));
      for (const t of tasks) {
        if (have.has(t.norm_title)) continue;
        await db.run(
          "INSERT INTO tasks (id, workspace, run_id, title, norm_title, priority, score, due_hint, tags, done, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
          [crypto.randomUUID(), ws, id, t.title, t.norm_title, t.priority, t.score, t.due_hint, t.tags, 0, at],
        );
      }
      copied++;
    } catch { /* a missing sample must never block the visitor's own workspace */ }
  }
  return copied;
}
