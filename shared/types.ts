export type NodeId = "page" | "server" | "db" | "outside";
export type StepId = "receive" | "validate" | "fetch" | "normalize" | "extract" | "prioritize" | "save" | "respond";

export interface StepDef {
  id: StepId;
  label: string;
  /** Nodes the data travels through for this step, in order. */
  nodes: NodeId[];
  blurb: string;
}

export const STEPS: StepDef[] = [
  { id: "receive", label: "Receive input", nodes: ["page", "server", "db"], blurb: "The page sends your notes. The server stores the raw input first so nothing is ever lost." },
  { id: "validate", label: "Validate", nodes: ["server"], blurb: "Rejects empty, garbage or oversized input with a clear message." },
  { id: "fetch", label: "Fetch URL", nodes: ["server", "outside"], blurb: "Optional. Reads a public web page with a timeout and retries." },
  { id: "normalize", label: "Clean text", nodes: ["server"], blurb: "Strips markup, joins pasted notes with fetched text and counts words." },
  { id: "extract", label: "Extract tasks", nodes: ["server", "outside"], blurb: "An LLM reads the notes when a key is set. On failure the rule parser takes over." },
  { id: "prioritize", label: "Prioritize", nodes: ["server"], blurb: "Scores each task on urgency words, due hints and tags." },
  { id: "save", label: "Save to DB", nodes: ["server", "db"], blurb: "Writes the tasks and the run summary in the database." },
  { id: "respond", label: "Respond", nodes: ["server", "page"], blurb: "Sends the finished task list back to the page." },
];

export type EventKind = "start" | "retry" | "fail" | "fallback" | "ok" | "skip" | "run_done" | "run_failed";

export interface RunEvent {
  seq: number;
  step: StepId | "run";
  kind: EventKind;
  /** Milliseconds since the run started, measured on the server when the event happened. */
  at: number;
  /** Measured duration of the step (only on ok / fail / skip events). */
  durationMs?: number;
  attempt?: number;
  detail: string;
  /** For fail events: false when the app recovered and carried on. */
  fatal?: boolean;
  /** What the step received / produced (clipped). */
  input?: unknown;
  output?: unknown;
}

export interface Task {
  id: string;
  run_id: string;
  title: string;
  priority: 1 | 2 | 3;
  score: number;
  due_hint: string | null;
  tags: string[];
  done: boolean;
  created_at: number;
}

export interface RunSummary {
  id: string;
  created_at: number;
  status: "running" | "done" | "failed";
  source: "paste" | "url" | "paste+url";
  mode: "llm" | "rules" | "rules-fallback" | null;
  total_ms: number | null;
  task_count: number;
  error_code: string | null;
  error_message: string | null;
  preview: string;
}

export interface RunDetail extends RunSummary {
  input: string;
  url: string | null;
  events: RunEvent[];
}

export type Drill = "none" | "llm_outage" | "llm_timeout";

export const LIMITS = { maxChars: 20000, minWords: 2 };
