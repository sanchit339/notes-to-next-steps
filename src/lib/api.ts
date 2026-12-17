import type { Drill, RunDetail, RunEvent, RunSummary, Task } from "../../shared/types";

export interface AppState { tasks: Task[]; runs: RunSummary[]; draft: { text: string; url: string }; database: string; llm: boolean }

const cleanWs = (w: string) => w.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32);

export const newWorkspaceId = () => "w-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 10);

/**
 * Each browser gets its own workspace. ?workspace=<id> in the link wins (so the same
 * workspace can be opened on a phone), then the id saved in this browser; a first visit
 * gets a new random id. "demo" is only used when asked for explicitly.
 */
export function resolveWorkspace(): string {
  const fromUrl = cleanWs(new URLSearchParams(location.search).get("workspace") || "");
  if (fromUrl) { localStorage.setItem("nns:workspace", fromUrl); return fromUrl; }
  const saved = cleanWs(localStorage.getItem("nns:workspace") || "");
  if (saved) return saved;
  const id = newWorkspaceId();
  localStorage.setItem("nns:workspace", id);
  return id;
}

export const getWorkspace = () => cleanWs(localStorage.getItem("nns:workspace") || "") || "demo";

export const workspaceLink = (ws: string) => location.origin + location.pathname + "?workspace=" + encodeURIComponent(ws);

const headers = () => ({ "content-type": "application/json", "x-workspace": getWorkspace() });

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || "Request failed (HTTP " + res.status + ")");
  return body as T;
}

export const api = {
  state: () => fetch("/api/state" + (getWorkspace() === "demo" ? "" : "?seed=1"), { headers: headers() }).then((r) => json<AppState>(r)),
  saveDraft: (text: string, url: string) => fetch("/api/draft", { method: "PUT", headers: headers(), body: JSON.stringify({ text, url }) }).then((r) => json<{ ok: boolean }>(r)),
  run: (id: string) => fetch("/api/runs/" + id, { headers: headers() }).then((r) => json<RunDetail>(r)),
  setDone: (id: string, done: boolean) => fetch("/api/tasks/" + id, { method: "PATCH", headers: headers(), body: JSON.stringify({ done }) }).then((r) => json<{ ok: boolean }>(r)),
  remove: (id: string) => fetch("/api/tasks/" + id, { method: "DELETE", headers: headers() }).then((r) => json<{ ok: boolean }>(r)),
};

export interface StreamHandlers {
  onEvent: (ev: RunEvent) => void;
  onResult: (r: { runId: string; status: "done" | "failed"; tasks: Task[] }) => void;
}

/** Starts a run and reads the live event stream (Server-Sent-Events framing over a POST response). */
export async function streamRun(body: { text: string; url: string; drill: Drill }, h: StreamHandlers): Promise<void> {
  const res = await fetch("/api/runs", { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j?.error || "The server did not start the run (HTTP " + res.status + ")");
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let got = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(chunk)?.[1];
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      if (!ev || !data) continue;
      const parsed = JSON.parse(data);
      if (ev === "step") { got = true; h.onEvent(parsed); }
      else if (ev === "result") h.onResult(parsed);
      else if (ev === "error") throw new Error(parsed.message);
    }
  }
  if (!got) throw new Error("The connection closed before the run started. Your notes are still here; press Run again.");
}
