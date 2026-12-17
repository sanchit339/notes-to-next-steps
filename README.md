# Notes to Next Steps

Paste messy notes (meeting notes, a job-hunt brain dump, a to-do mess). The app turns them into a **saved, prioritized task list** with due hints and tags, and a live **"How it works" diagram** shows every step of the real run: what each step did, how long it took, and what happened when something broke.

Built for the Handshake Learn mission "Build an App that Shows Its Work".

![How it works diagram after a real run](docs/cover.png)

- **Live app:** https://notes-to-next-steps-seven.vercel.app
- **Stack:** React + Vite + TypeScript, shadcn/ui, Aceternity UI (Background Beams, Spotlight, Moving Border, Text Generate Effect) with motion; Node + Express in a Vercel serverless function; Postgres (Neon or Vercel Postgres) in production, SQLite file for local runs.

## What it does

1. You paste notes (and optionally a public link to notes).
2. The server runs an 8-step pipeline and streams one **real event** per step start and finish.
3. The page draws those events on a diagram (Page, Server, Database, Outside services) and a timeline.
4. Tasks are saved to the database, so they are still there after a refresh or on your phone.
5. Every run's events are stored. **Replay last run** plays them back slowly; **Run history** lets you replay older runs and compare timings of two runs.
6. Click any step to see the data it received and the data it passed on.

Tasks get a priority (P1 to P3), a due hint ("Tomorrow", "By Friday", "ASAP") and tags (job, money, code, meeting and so on). Tick tasks off, delete them, or run more notes: duplicates of open tasks are skipped.

## Architecture

```mermaid
flowchart LR
  P["Page (React)"] -- "POST /api/runs (notes, url)" --> S["Server (Express, one function per run)"]
  S -- "live step events (text/event-stream)" --> P
  S <--> D[("Database: Postgres in prod, SQLite locally")]
  S <--> O["Outside services: public web pages, optional LLM"]
```

```
 Page ──── POST /api/runs ───▶ Server ◀──▶ Database   (runs, run_events, tasks, drafts)
   ▲                             │
   └──── step events (SSE) ──────┤
                                 └◀──▶ Outside services (URL fetch, LLM)
```

- The page opens **one POST** and reads the response as a stream of Server-Sent-Events frames (`event: step`, `data: {...}`). That keeps the whole run inside a single serverless invocation, so it works on Vercel without WebSockets or a background worker.
- Event timings are measured on the server with `performance.now()` around the real work. **There are no artificial delays.** Events are written to the database in one batch after the timed work finishes, and a run row is created before anything else so the input can never be lost.
- Replay is purely client-side: it re-plays the stored events with pauses between them. The durations shown are the recorded ones.

## The 8 steps

| # | Step | Where | What it does (example detail string) |
|---|------|-------|------|
| 1 | Receive input | Page, Server, Database | Stores the raw input before anything else ("Stored raw input (446 chars + link) as run 8ec7a776") |
| 2 | Validate | Server | Empty, garbage or oversized input is rejected ("Input OK: 446 chars, 79 words") |
| 3 | Fetch URL (optional) | Server, Outside | GET with 4 s timeout, up to 3 attempts ("Fetched 0.3 KB (text/plain, HTTP 200) on attempt 2") |
| 4 | Clean text | Server | Strips markup, joins pasted and fetched text ("Read 138 words in 16 lines") |
| 5 | Extract tasks | Server, Outside | LLM when `OPENAI_API_KEY` is set, rule parser otherwise or on failure ("Rule parser found 12 tasks in 138 words") |
| 6 | Prioritize | Server | Scores urgency words, due hints and tags ("Ranked 12 tasks: 4 high, 6 medium, 2 low") |
| 7 | Save to DB | Server, Database | One insert, skips open duplicates ("Saved 12 tasks") |
| 8 | Respond | Server, Page | Sends the finished list ("Returned 12 tasks to the page (2.9 KB)") |

## Failure handling

| What goes wrong | What the app does | What the diagram shows |
|---|---|---|
| Empty input, garbage text (under 40% letters), more than 20,000 characters | Stops at Validate with a plain message that says what to do | Step 2 red, run stopped, error under the form |
| Pasted URL times out, returns 5xx or 429 | Retries up to 3 attempts with backoff (300 ms, 600 ms) | Retry lines under step 3, edge to Outside services pulses |
| URL gives 404, wrong content type, bad scheme, or a private address (blocked as SSRF protection) | No retry. If notes were also pasted, continues with them; otherwise stops with guidance | Step 3 "broke", then amber "Carrying on with the pasted notes only" |
| LLM times out (12 s), errors, or returns invalid JSON | 2 attempts, then falls back to the rule parser | Outside services red, Server amber "Rule parser (fallback)", engine badge shows "Rules (fallback)" |
| Database write fails | Retries once, then stops with a message | Step 7 red |
| Rate limit (40 runs per 10 min per address) | HTTP 429 with a message | Error under the form |

**Input is never lost:** the text is saved in `localStorage` on every keystroke, sent to the server as a draft shortly after, and the raw input of every run is stored before validation. A wiped browser gets the draft back from the server.

The "Failure drills" panel in the UI fills the form so the next run really hits a failure: garbage text, a 21k-character paste, a link that 404s, a link that hangs, a flaky link (503 then OK), and LLM outage / LLM timeout. The two LLM drills **simulate** the outage on the server (the outside service is faked, the timeouts, retries and fallback are real). The link drills fetch the app's own `/api/demo/*` pages over HTTP.

## Run it locally

Needs Node 22+.

```bash
npm install
npm start          # builds the front end once, then serves everything on http://localhost:3000
```

With no `DATABASE_URL` it stores data in `./data/notes.db` (SQLite). Set `DATABASE_URL` to use Postgres instead. Set `OPENAI_API_KEY` to turn on LLM extraction.

```bash
npm run dev        # Vite dev server + API with reload (Vite proxies /api to :3000)
npm run db:local   # optional: local Postgres on :5433 (PGlite) to test the Postgres path
npm run typecheck
npm run verify     # black-box checks against a running server (see "Verified" below)
```

## Deploy to Vercel

1. Import this repo in Vercel. `vercel.json` already sets the Vite build, output folder (`web-dist`), a 60 s limit for the function and the rewrite that sends `/api/*` to `api/index.js (bundled from server/vercel-entry.ts by npm run build)`.
2. Add a Postgres database: Vercel Marketplace, Neon (or any Postgres). Make sure `DATABASE_URL` is set for Production (and Preview if you want previews to work). Tables are created automatically on the first request.
3. Optional: add `OPENAI_API_KEY` (and `OPENAI_MODEL`) to turn on the LLM step.
4. Deploy, open the link in a private window and on your phone, run it once. Republish after your last change.

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes on Vercel | Postgres connection string. `POSTGRES_URL` is also accepted. Without it on Vercel the app shows a clear "database not reachable" banner. |
| `OPENAI_API_KEY` | No | Enables LLM extraction. Without it the rule parser is used. |
| `OPENAI_MODEL` / `OPENAI_BASE_URL` | No | Default `gpt-4o-mini` and the OpenAI URL. Any OpenAI-compatible API works. |
| `LLM_TIMEOUT_MS`, `FETCH_TIMEOUT_MS` | No | Defaults 12000 and 4000 per attempt. |
| `DATABASE_PATH`, `PG_POOL_MAX`, `PORT` | No | Local SQLite file, Postgres pool size, local port. |

Notes for Vercel: a SQLite file would not survive between invocations, which is why production uses Postgres. The run streams from the same function that does the work, so the function stays open for the length of the run (usually well under a second; up to about 13 s in the worst failure drill). Preview deployments sit behind Vercel's login by default, which also blocks the app's own "link" demo fetches there; use the production URL for the drills.

## API

| Route | |
|---|---|
| `POST /api/runs` | Starts a run, streams `event: step`, then `event: result` |
| `GET /api/runs/:id` | A stored run with all its events (used by replay and history) |
| `GET /api/state` | Tasks, recent runs, saved draft (`?seed=1` adds the sample runs to a new personal workspace, once) |
| `PUT /api/draft` | Saves the draft on the server |
| `PATCH/DELETE /api/tasks/:id` | Tick off or delete a task |
| `GET /api/health` | Database kind, LLM on/off |
| `GET /api/demo/{notes,launch,missing,slow,flaky}` | Pages the URL step can fetch, to try its failure paths |

Everything is scoped by an `x-workspace` header. Each browser gets its own random workspace ID (for example `w-3f9a1c2b7d`), saved in `localStorage` and shown in the address bar as `?workspace=<id>`. **Copy workspace link** copies that link, so the same tasks and runs open on a phone or another device. The old shared `demo` workspace is still reachable with `?workspace=demo` or by typing `demo` in the Workspace box. A workspace ID is **not** a password: anyone with the link sees the same notes. Don't paste private information.

**Sample runs:** the first time a personal workspace loads (`GET /api/state?seed=1`), the server copies three sample runs into it, once (tracked in `workspace_seeds`): a job-hunt brain dump (clean run), sprint planning notes that fetch a link, and incident triage notes whose link returns 404 and recovers with the pasted notes. They were recorded by the real pipeline, so their timings and step data are real, and they are dated earlier than your own runs. Run history and Compare therefore work on a first visit.

## Verified

Run locally on Node 24 with headless Chrome. The same black-box script (`scripts/verify.mjs`) passed against both the SQLite path and the Postgres path (the real `pg` driver talking to PGlite over the Postgres wire protocol).

- Two real runs with different input gave different details and timings ("Read 18 words in 3 lines" vs "Read 31 words in 6 lines", 32.5 ms vs 2.7 ms total on one machine).
- Events arrive while the run is in progress (first event at about 2 ms, last at the end of the run), including a 12.9 s run where the events trickle in over the whole time.
- Failures: empty, garbage, 21,120 characters, invalid URL, URL 404 (with and without pasted notes), flaky URL (retry succeeds after 300 ms), URL that hangs (3 timeouts of 4 s, then continues with pasted notes), private address blocked, LLM outage and LLM timeout (retry, then rule parser).
- LLM path against a local OpenAI-compatible test server (`scripts/fake-openai.mjs`): success ("LLM found 3 tasks (gpt-4o-mini, 412 in / 96 out tokens)"), HTTP 500, invalid JSON and a hang all behave as in the table above. No real OpenAI key was used.
- After killing and restarting the server the tasks, run history and stored run events were all still there, and an old run replayed.
- A wiped browser got its draft back from the server.

Also checked on the live Vercel deployment (Hobby plan, Neon Postgres): /api/health reports postgres, a full run through the page saved 7 tasks and they were still there after a reload, run history works, and the failure drills (404, flaky 503, SSRF block, hanging link, simulated LLM outage and timeout) all ended as designed with the rule parser fallback. Not tested: heavy traffic. The app runs on a permanent Neon Postgres database.

## Screenshots

| | |
|---|---|
| ![failure](docs/desktop-failure-llm-outage.png) | ![mobile](docs/mobile-diagram.png) |

## What I wrote myself vs the agent

_TODO (Sanchit): fill this in honestly. The first version of the code in this repo was generated by an AI agent (Grok Bot) working on Sanchit's behalf. Say here which parts you wrote or changed yourself, which parts you reviewed, and what you would do differently._

## Project layout

```
api/index.js (bundled from server/vercel-entry.ts by npm run build)        Vercel function entry (wraps the Express app)
server/             app.ts (routes, SSE), pipeline.ts (the 8 steps), parser.ts (rules), llm.ts, fetchUrl.ts, db.ts (Postgres or SQLite)
shared/types.ts     Step list and event types used by both sides
src/                React app: Diagram, Timeline, Inspector, History, TaskList, Composer
src/components/ui/  shadcn/ui and Aceternity UI components (copied as source)
scripts/            start.mjs, verify.mjs, e2e.mjs, fake-openai.mjs, local-postgres.mjs
```

MIT licensed.
