import { STEPS, type NodeId, type RunEvent, type StepId } from "../../shared/types";

export type StepStatus = "idle" | "running" | "ok" | "recovered" | "failed" | "skipped";

export interface StepView {
  id: StepId;
  status: StepStatus;
  durationMs?: number;
  detail: string;
  retries: number;
  events: RunEvent[];
  input?: unknown;
  output?: unknown;
  /** extract: which engine produced the result */
  engine?: "llm" | "rules";
  fellBack?: boolean;
}

export type EdgeKey = "page-server" | "server-db" | "server-outside";
export interface EdgeView { status: "idle" | "active" | "done" | "fail" | "recovered"; dir: 1 | -1 }

export interface RunView {
  steps: Record<StepId, StepView>;
  edges: Record<EdgeKey, EdgeView>;
  activeStep: StepId | null;
  runStatus: "idle" | "running" | "done" | "failed";
  totalMs?: number;
  last?: RunEvent;
  /** Nodes that currently show a problem / a recovery */
  nodeFail: Partial<Record<NodeId, boolean>>;
  nodeRecovered: Partial<Record<NodeId, boolean>>;
  narration: { tone: "info" | "ok" | "warn" | "bad"; text: string } | null;
}

const edgeFor = (a: NodeId, b: NodeId): { key: EdgeKey; dir: 1 | -1 } | null => {
  const pair = [a, b].sort().join("-");
  const dir = (["page", "server"].includes(a) && a === "page") || (a === "server" && (b === "db" || b === "outside")) ? 1 : -1;
  if (pair === "page-server") return { key: "page-server", dir: a === "page" ? 1 : -1 };
  if (pair === "db-server") return { key: "server-db", dir: a === "server" ? 1 : -1 };
  if (pair === "outside-server") return { key: "server-outside", dir: a === "server" ? 1 : -1 };
  void dir;
  return null;
};

export function emptyView(): RunView {
  const steps = {} as Record<StepId, StepView>;
  for (const s of STEPS) steps[s.id] = { id: s.id, status: "idle", detail: "", retries: 0, events: [] };
  return {
    steps,
    edges: { "page-server": { status: "idle", dir: 1 }, "server-db": { status: "idle", dir: 1 }, "server-outside": { status: "idle", dir: 1 } },
    activeStep: null, runStatus: "idle", nodeFail: {}, nodeRecovered: {}, narration: null,
  };
}

function stepNodes(id: StepId, v: RunView): NodeId[] {
  const def = STEPS.find((s) => s.id === id)!;
  if (id === "extract" && (v.steps.extract.input as any)?.engine === "rules") return ["server"];
  return def.nodes;
}

/** Folds a list of events into what the diagram and the timeline show. Used for live runs and for replays. */
export function reduceEvents(events: RunEvent[]): RunView {
  const v = emptyView();
  if (events.length) v.runStatus = "running";
  for (const ev of events) {
    v.last = ev;
    if (ev.step === "run") {
      if (ev.kind === "run_done") { v.runStatus = "done"; v.totalMs = ev.durationMs; v.activeStep = null; v.narration = { tone: "ok", text: ev.detail + (((ev.output as any)?.mode === "rules-fallback") ? " (recovered with fallback)" : "") + "." }; }
      else if (ev.kind === "run_failed") { v.runStatus = "failed"; v.totalMs = ev.durationMs; v.activeStep = null; v.narration = { tone: "bad", text: ev.detail }; }
      else if (ev.kind === "fail") { v.runStatus = "failed"; v.narration = { tone: "bad", text: ev.detail }; }
      continue;
    }
    const st = v.steps[ev.step];
    st.events.push(ev);
    if (ev.kind === "start") { st.status = "running"; st.detail = ev.detail; st.input = ev.input; v.activeStep = ev.step; const o: any = ev.input; if (ev.step === "extract" && o?.engine) st.engine = o.engine; }
    else if (ev.kind === "retry") { st.retries++; st.detail = ev.detail; }
    else if (ev.kind === "fail") { st.detail = ev.detail; if (ev.fatal) st.status = "failed"; st.output = ev.output ?? st.output; }
    else if (ev.kind === "fallback") { st.detail = ev.detail; if (ev.step === "extract") { st.fellBack = true; st.engine = "rules"; } }
    else if (ev.kind === "skip") { st.status = "skipped"; st.detail = ev.detail; st.durationMs = ev.durationMs; }
    else if (ev.kind === "ok") {
      const hadFail = st.events.some((e) => e.kind === "fail" && e.fatal === false);
      st.status = hadFail ? "recovered" : "ok";
      st.durationMs = ev.durationMs; st.detail = ev.detail; st.output = ev.output;
    }
    if (ev.step === "extract" && ev.kind === "ok") { const o: any = ev.output; if (o?.engine) st.engine = o.engine; }

    // Edge + node states for the step this event belongs to.
    const nodes = stepNodes(ev.step, v);
    const edges: { key: EdgeKey; dir: 1 | -1 }[] = [];
    for (let i = 0; i < nodes.length - 1; i++) { const e = edgeFor(nodes[i], nodes[i + 1]); if (e) edges.push(e); }
    for (const e of edges) {
      const cur = v.edges[e.key];
      cur.dir = e.dir;
      if (ev.kind === "start" || ev.kind === "retry") cur.status = "active";
      else if (ev.kind === "fail") cur.status = ev.fatal ? "fail" : "fail";
      else if (ev.kind === "fallback") cur.status = "recovered";
      else if (ev.kind === "ok") cur.status = st.status === "recovered" ? "recovered" : "done";
      else if (ev.kind === "skip") { /* edge untouched */ }
    }
    if (ev.kind === "fail") { const far = nodes[nodes.length - 1]; if (ev.fatal) v.nodeFail[nodes.length > 1 ? far : nodes[0]] = true; else { v.nodeFail[far] = true; } }
    if (ev.kind === "fallback") { v.nodeRecovered.server = true; }
    if (ev.kind === "ok" && st.status === "recovered") { v.nodeFail = { ...v.nodeFail }; }

    const label = STEPS.find((s) => s.id === ev.step)!.label;
    const n = STEPS.findIndex((s) => s.id === ev.step) + 1;
    const tone = ev.kind === "fail" ? (ev.fatal ? "bad" : "warn") : ev.kind === "retry" || ev.kind === "fallback" ? "warn" : ev.kind === "ok" ? (st.status === "recovered" ? "warn" : "ok") : "info";
    v.narration = { tone, text: "Step " + n + " · " + label + ": " + ev.detail };
  }
  return v;
}
