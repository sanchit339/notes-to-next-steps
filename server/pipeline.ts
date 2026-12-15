import crypto from "node:crypto";
import { getDb } from "./db";
import { fetchOnce, FETCH_TIMEOUT_MS } from "./fetchUrl";
import { extractWithLlm, llmConfigured, LLM_TIMEOUT_MS, StepError } from "./llm";
import { countWords, parseRules, scoreCandidate, type Candidate, type Scored } from "./parser";
import { LIMITS, type Drill, type RunEvent, type StepId, type Task } from "../shared/types";

export interface RunRequest {
  text: string;
  url: string;
  drill: Drill;
  workspace: string;
  ownHost?: string;
}

export interface RunResult {
  runId: string;
  status: "done" | "failed";
  events: RunEvent[];
  tasks: Task[];
}

class Fatal extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Keep stored step data small enough for a DB row and a browser panel. */
function clip(v: unknown): unknown {
  if (v === undefined) return undefined;
  const s = JSON.stringify(v);
  if (s.length <= 5000) return v;
  return { truncated: true, preview: s.slice(0, 5000) };
}

const wordsLabel = (n: number) => n.toLocaleString("en-US") + (n === 1 ? " word" : " words");

export async function runPipeline(req: RunRequest, live: (ev: RunEvent) => void): Promise<RunResult> {
  const runId = crypto.randomUUID();
  const t0 = performance.now();
  const events: RunEvent[] = [];
  let seq = 0;
  const now = () => r1(performance.now() - t0);
  const emit = (e: Omit<RunEvent, "seq" | "at">) => {
    const ev: RunEvent = { seq: seq++, at: now(), ...e, input: clip(e.input), output: clip(e.output) };
    events.push(ev);
    try { live(ev); } catch { /* client went away: the run still finishes and is stored */ }
    return ev;
  };

  const text = (req.text || "").replace(/\r\n/g, "\n");
  const url = (req.url || "").trim();
  const source = text.trim() && url ? "paste+url" : url ? "url" : "paste";
  let mode: "llm" | "rules" | "rules-fallback" | null = null;
  let saved: Task[] = [];
  let status: "done" | "failed" = "done";
  let errorCode: string | null = null;
  let errorMessage: string | null = null;

  const begin = (step: StepId, detail: string, input?: unknown) => {
    emit({ step, kind: "start", detail, input });
    return performance.now();
  };
  const finish = (step: StepId, s: number, detail: string, output?: unknown) =>
    emit({ step, kind: "ok", detail, durationMs: r1(performance.now() - s), output });
  const failStep = (step: StepId, s: number, detail: string, fatal: boolean, output?: unknown, attempt?: number) =>
    emit({ step, kind: "fail", detail, fatal, attempt, durationMs: fatal ? r1(performance.now() - s) : undefined, output });

  try {
    // 1. RECEIVE - the raw input is written to the database before anything else can go wrong.
    {
      const s = begin("receive", "Page sent " + (text.length + url.length).toLocaleString("en-US") + " characters", {
        chars: text.length, url: url || null, drill: req.drill, workspace: req.workspace,
      });
      const db = await getDb();
      await db.run(
        "INSERT INTO runs (id, workspace, created_at, status, source, input, url, task_count) VALUES (?,?,?,?,?,?,?,0)",
        [runId, req.workspace, Date.now(), "running", source, text.slice(0, 60000), url ? url.slice(0, 2000) : null],
      );
      finish("receive", s, "Stored raw input (" + text.length.toLocaleString("en-US") + " chars" + (url ? " + link" : "") + ") as run " + runId.slice(0, 8), { runId, savedChars: Math.min(text.length, 60000), database: db.kind });
    }

    // 2. VALIDATE
    let words = 0;
    {
      const s = begin("validate", "Checking size, content and link", { chars: text.length, url: url || null });
      const body = text.trim();
      const letters = (body.match(/\p{L}/gu) || []).length;
      const nonSpace = body.replace(/\s/g, "").length;
      words = countWords(body);
      const bad = (code: string, message: string, detail: string) => {
        failStep("validate", s, detail, true, { code, hint: message });
        throw new Fatal(code, message);
      };
      if (!body && !url) bad("empty", "There is nothing to read. Paste some notes or a public link, then press Run.", "Input is empty");
      if (text.length > LIMITS.maxChars) bad("too_long", "That is " + text.length.toLocaleString("en-US") + " characters. The limit is " + LIMITS.maxChars.toLocaleString("en-US") + ". Split the notes into parts and run them one at a time. Your text is kept in the box.", "Input too large: " + text.length.toLocaleString("en-US") + " > " + LIMITS.maxChars.toLocaleString("en-US") + " chars");
      if (body && !url && (words < LIMITS.minWords || letters / Math.max(nonSpace, 1) < 0.4)) bad("garbage", "That does not look like readable notes (" + Math.round((100 * letters) / Math.max(nonSpace, 1)) + "% letters, " + words + " words). Try plain sentences or a bullet list.", "Not readable notes: " + Math.round((100 * letters) / Math.max(nonSpace, 1)) + "% letters, " + words + " words");
      if (url) {
        try {
          const u = new URL(url);
          if (!/^https?:$/.test(u.protocol) || url.length > 2000) throw new Error();
        } catch {
          bad("bad_url", "That link is not a valid http(s) URL. Check it, or clear the link and run with pasted notes.", "Link is not a valid http(s) URL");
        }
      }
      finish("validate", s, "Input OK: " + text.length.toLocaleString("en-US") + " chars, " + wordsLabel(words) + (url ? ", link looks valid" : ""), { letters, nonSpace, words });
    }

    // 3. FETCH URL (optional)
    let fetchedText = "";
    if (!url) {
      emit({ step: "fetch", kind: "skip", detail: "No link given, skipped", durationMs: 0 });
    } else {
      const s = begin("fetch", "GET " + url.slice(0, 120), { url, timeoutMs: FETCH_TIMEOUT_MS, maxAttempts: 3 });
      let lastErr: StepError | null = null;
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const got = await fetchOnce(url, req.ownHost);
          fetchedText = got.text;
          finish("fetch", s, "Fetched " + (got.bytes / 1024).toFixed(1) + " KB (" + got.contentType + ", HTTP " + got.status + ")" + (attempt > 1 ? " on attempt " + attempt : ""), { status: got.status, bytes: got.bytes, attempts: attempt, preview: got.text.slice(0, 300) });
          lastErr = null;
          break;
        } catch (e: any) {
          lastErr = e instanceof StepError ? e : new StepError("url_error", e?.message || "fetch failed");
          if (lastErr.retryable && attempt < maxAttempts) {
            const wait = 300 * attempt;
            emit({ step: "fetch", kind: "retry", attempt, detail: "Attempt " + attempt + " failed: " + lastErr.message + ". Retrying in " + wait + " ms", output: { code: lastErr.code } });
            await sleep(wait);
          } else {
            failStep("fetch", s, "Attempt " + attempt + " failed: " + lastErr.message + (lastErr.retryable ? " (out of retries)" : " (not retryable)"), !text.trim(), { code: lastErr.code, hint: "Paste the notes themselves, or try another link." }, attempt);
            break;
          }
        }
      }
      if (lastErr) {
        if (!text.trim()) throw new Fatal("fetch_failed", "Could not read the link: " + lastErr.message + ". Paste the notes instead, or try another link. Your input is kept.");
        emit({ step: "fetch", kind: "fallback", detail: "Carrying on with the pasted notes only" });
        finish("fetch", s, "Recovered: link skipped, using pasted notes", { usedLink: false, code: lastErr.code });
      }
    }

    // 4. NORMALIZE
    let clean = "";
    {
      const s = begin("normalize", "Cleaning text", { pastedChars: text.length, fetchedChars: fetchedText.length });
      clean = [text.trim(), fetchedText].filter(Boolean).join("\n\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      let note = "";
      if (clean.length > LIMITS.maxChars) { clean = clean.slice(0, LIMITS.maxChars); note = " (trimmed to " + LIMITS.maxChars.toLocaleString("en-US") + " chars)"; }
      const w = countWords(clean);
      const lines = clean.split("\n").filter((l) => l.trim()).length;
      if (w < LIMITS.minWords) {
        failStep("normalize", s, "No readable text found (" + w + " words)", true, { hint: "Paste the notes instead." });
        throw new Fatal("no_text", "The link had no readable text. Paste the notes instead. Your input is kept.");
      }
      finish("normalize", s, "Read " + wordsLabel(w) + " in " + lines + " lines" + note, { words: w, lines, chars: clean.length });
      words = w;
    }

    // 5. EXTRACT
    let candidates: Candidate[] = [];
    {
      const useLlm = llmConfigured() || req.drill !== "none";
      const s = begin("extract", useLlm ? "Asking the LLM to find tasks" : "Running the rule parser (no OPENAI_API_KEY set)", { words, engine: useLlm ? "llm" : "rules", drill: req.drill });
      let done = false;
      if (useLlm) {
        const maxAttempts = 2;
        let lastErr: StepError | null = null;
        for (let attempt = 1; attempt <= maxAttempts && !done; attempt++) {
          try {
            if (req.drill === "llm_outage") {
              await sleep(60);
              throw new StepError("llm_http_503", "LLM returned HTTP 503 (failure drill: simulated outage)");
            }
            if (req.drill === "llm_timeout") {
              const ms = 1500;
              await Promise.race([new Promise(() => {}), sleep(ms).then(() => { throw new StepError("llm_timeout", "LLM did not answer within " + ms + " ms (failure drill: simulated hang)"); })]);
            }
            const r = await extractWithLlm(clean);
            candidates = r.candidates;
            mode = "llm";
            done = true;
            finish("extract", s, "LLM found " + candidates.length + " tasks (" + r.model + (r.promptTokens != null ? ", " + r.promptTokens + " in / " + r.completionTokens + " out tokens" : "") + ")" + (attempt > 1 ? " on attempt " + attempt : ""), { engine: "llm", model: r.model, promptTokens: r.promptTokens, completionTokens: r.completionTokens, titles: candidates.map((c) => c.title) });
          } catch (e: any) {
            lastErr = e instanceof StepError ? e : new StepError("llm_error", e?.message || "LLM failed");
            if (lastErr.retryable && attempt < maxAttempts) {
              emit({ step: "extract", kind: "retry", attempt, detail: "Attempt " + attempt + " failed: " + lastErr.message + ". Retrying in 400 ms", output: { code: lastErr.code } });
              await sleep(400);
            } else {
              failStep("extract", s, "Attempt " + attempt + " failed: " + lastErr.message + (lastErr.retryable ? " (out of retries)" : ""), false, { code: lastErr.code }, attempt);
              break;
            }
          }
        }
        if (!done) {
          emit({ step: "extract", kind: "fallback", detail: "Switched to the rule-based parser (no outside service needed)" });
          candidates = parseRules(clean);
          mode = "rules-fallback";
          finish("extract", s, "Recovered: rule parser found " + candidates.length + " tasks after the LLM failed", { engine: "rules", fallback: true, reason: lastErr?.code, titles: candidates.map((c) => c.title) });
        }
      } else {
        candidates = parseRules(clean);
        mode = "rules";
        finish("extract", s, "Rule parser found " + candidates.length + " tasks in " + wordsLabel(words), { engine: "rules", titles: candidates.map((c) => c.title) });
      }
      if (candidates.length === 0) {
        failStep("extract", s, "No action items found in the text", true, { hint: "Try bullets or sentences such as 'Call Priya tomorrow' or 'We need to send the invoice by Friday'." });
        throw new Fatal("no_tasks", "I could not find any action items. Try bullets or sentences like 'Call Priya tomorrow' or 'Send the invoice by Friday'. Your notes are kept.");
      }
    }

    // 6. PRIORITIZE
    let scored: Scored[] = [];
    {
      const s = begin("prioritize", "Scoring " + candidates.length + " tasks", { count: candidates.length });
      scored = candidates.map(scoreCandidate).sort((a, b) => b.score - a.score);
      const c = [1, 2, 3].map((p) => scored.filter((t) => t.priority === p).length);
      finish("prioritize", s, "Ranked " + scored.length + " tasks: " + c[0] + " high, " + c[1] + " medium, " + c[2] + " low", { ranked: scored.map((t) => ({ title: t.title, score: t.score, priority: t.priority, due: t.due_hint })) });
    }

    // 7. SAVE
    {
      const s = begin("save", "Writing to the database", { tasks: scored.length });
      const db = await getDb();
      const write = async () => {
        const existing = await db.all<{ norm_title: string }>("SELECT norm_title FROM tasks WHERE workspace = ? AND done = 0", [req.workspace]);
        const have = new Set(existing.map((r) => r.norm_title));
        const fresh = scored.filter((t) => !have.has(t.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()));
        const created = Date.now();
        const rows: Task[] = fresh.map((t) => ({ id: crypto.randomUUID(), run_id: runId, title: t.title, priority: t.priority, score: t.score, due_hint: t.due_hint, tags: t.tags, done: false, created_at: created }));
        if (rows.length) {
          const ph = rows.map(() => "(?,?,?,?,?,?,?,?,?,0,?)").join(",");
          const params: (string | number | null)[] = [];
          for (const t of rows) params.push(t.id, req.workspace, runId, t.title, t.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), t.priority, t.score, t.due_hint, JSON.stringify(t.tags), t.created_at);
          await db.run("INSERT INTO tasks (id, workspace, run_id, title, norm_title, priority, score, due_hint, tags, done, created_at) VALUES " + ph, params);
        }
        return { rows, dupes: scored.length - fresh.length };
      };
      let out: { rows: Task[]; dupes: number } | null = null;
      for (let attempt = 1; attempt <= 2 && !out; attempt++) {
        try { out = await write(); } catch (e: any) {
          if (attempt === 1) emit({ step: "save", kind: "retry", attempt, detail: "Database write failed (" + (e?.message || "error").slice(0, 80) + "). Retrying once", output: { code: "db_error" } });
          else { failStep("save", s, "Database write failed twice: " + (e?.message || "error").slice(0, 100), true, { code: "db_error" }, attempt); throw new Fatal("db_error", "The database did not accept the write. Try again in a moment. Your notes are kept."); }
        }
      }
      saved = out!.rows;
      finish("save", s, "Saved " + saved.length + " task" + (saved.length === 1 ? "" : "s") + (out!.dupes ? ", skipped " + out!.dupes + " already on your list" : ""), { saved: saved.length, duplicatesSkipped: out!.dupes, database: db.kind });
    }

    // 8. RESPOND
    {
      const s = begin("respond", "Building the response", { tasks: saved.length });
      const bytes = JSON.stringify(saved).length;
      finish("respond", s, "Returned " + saved.length + " tasks to the page (" + (bytes / 1024).toFixed(1) + " KB)", { tasks: saved.length, bytes });
    }
  } catch (e: any) {
    status = "failed";
    if (e instanceof Fatal) {
      errorCode = e.code;
      errorMessage = e.message;
    } else {
      errorCode = "internal";
      errorMessage = "Something went wrong on the server: " + (e?.message || "unknown error").slice(0, 160) + ". Your input is kept; try again.";
      emit({ step: "run", kind: "fail", fatal: true, detail: errorMessage });
    }
  }

  const total = now();
  if (status === "done") emit({ step: "run", kind: "run_done", detail: "Run finished in " + total + " ms", durationMs: total, output: { tasks: saved.length, mode } });
  else emit({ step: "run", kind: "run_failed", detail: errorMessage || "Run failed", durationMs: total, output: { code: errorCode } });

  // Persist the run summary and every event (one batch, after the timed work).
  try {
    const db = await getDb();
    await db.run("UPDATE runs SET status=?, mode=?, total_ms=?, task_count=?, error_code=?, error_message=? WHERE id=?", [status, mode, total, saved.length, errorCode, errorMessage, runId]);
    const ph = events.map(() => "(?,?,?,?,?,?,?,?,?,?,?)").join(",");
    const params: (string | number | null)[] = [];
    for (const ev of events) params.push(runId, ev.seq, ev.step, ev.kind, ev.at, ev.durationMs ?? null, ev.attempt ?? null, ev.fatal === undefined ? null : ev.fatal ? 1 : 0, ev.detail, ev.input === undefined ? null : JSON.stringify(ev.input), ev.output === undefined ? null : JSON.stringify(ev.output));
    await db.run("INSERT INTO run_events (run_id, seq, step, kind, at_ms, duration_ms, attempt, fatal, detail, data_in, data_out) VALUES " + ph, params);
  } catch { /* nothing more we can do; the page already has the events */ }

  return { runId, status, events, tasks: saved };
}
