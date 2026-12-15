import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { AlertTriangle, Check, CircleDashed, Database, Globe, Loader2, Monitor, Server, SkipForward, X, Undo2 } from "lucide-react";
import { STEPS, type StepId } from "../../shared/types";
import type { EdgeView, RunView, StepStatus } from "@/lib/runView";
import { cn } from "@/lib/utils";

const stepNum = (id: StepId) => STEPS.findIndex((s) => s.id === id) + 1;
const stepLabel = (id: StepId) => STEPS.find((s) => s.id === id)!.label;

const TONE: Record<StepStatus, string> = {
  idle: "border-white/10 text-muted-foreground",
  running: "border-sky-400/60 bg-sky-400/10 text-sky-100",
  ok: "border-emerald-400/40 bg-emerald-400/[0.07] text-emerald-50",
  recovered: "border-amber-400/60 bg-amber-400/10 text-amber-50",
  failed: "border-red-400/60 bg-red-400/10 text-red-50",
  skipped: "border-white/10 border-dashed text-muted-foreground",
};

export function StatusIcon({ s, className }: { s: StepStatus; className?: string }) {
  const c = cn("size-3.5 shrink-0", className);
  if (s === "running") return <Loader2 className={cn(c, "animate-spin text-sky-300")} />;
  if (s === "ok") return <Check className={cn(c, "text-emerald-300")} />;
  if (s === "recovered") return <Undo2 className={cn(c, "text-amber-300")} />;
  if (s === "failed") return <X className={cn(c, "text-red-300")} />;
  if (s === "skipped") return <SkipForward className={cn(c, "text-muted-foreground")} />;
  return <CircleDashed className={cn(c, "text-muted-foreground/60")} />;
}

export const fmtMs = (n?: number) => (n == null ? "" : n < 10 ? n.toFixed(1) + " ms" : n < 1000 ? Math.round(n) + " ms" : (n / 1000).toFixed(2) + " s");

interface Row { id: StepId; label: string; status: StepStatus; ms?: number; detail?: string; note?: string }

function Edge({ e, vertical, className }: { e: EdgeView; vertical?: boolean; className?: string }) {
  const color = e.status === "done" ? "bg-emerald-400/70" : e.status === "active" ? "bg-sky-400/70" : e.status === "fail" ? "bg-red-400/80" : e.status === "recovered" ? "bg-amber-400/80" : "bg-white/15";
  const dot = e.status === "fail" ? "bg-red-400" : e.status === "recovered" ? "bg-amber-300" : "bg-sky-300";
  const fwd = e.dir === 1;
  return (
    <div className={cn("relative flex items-center justify-center", className)} aria-hidden>
      <div className={cn(vertical ? "h-full w-0.5" : "h-0.5 w-full", color, e.status === "fail" && "opacity-60", "rounded-full transition-colors duration-300", e.status === "recovered" && "[mask-image:repeating-linear-gradient(90deg,#000_0_6px,transparent_6px_10px)]")} />
      {e.status === "active" && (
        <motion.span
          className={cn("absolute size-3 rounded-full shadow-[0_0_14px_3px_rgba(56,189,248,0.7)]", dot, vertical ? "left-1/2 -translate-x-1/2" : "top-1/2 -translate-y-1/2")}
          animate={vertical ? { top: fwd ? ["0%", "100%"] : ["100%", "0%"] } : { left: fwd ? ["0%", "100%"] : ["100%", "0%"] }}
          transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }}
        />
      )}
      {(e.status === "fail" || e.status === "recovered") && (
        <span className={cn("absolute grid size-5 place-items-center rounded-full border text-[10px]", e.status === "fail" ? "border-red-400/60 bg-red-500/20 text-red-200" : "border-amber-400/60 bg-amber-500/20 text-amber-200")}>
          {e.status === "fail" ? <X className="size-3" /> : <Undo2 className="size-3" />}
        </span>
      )}
    </div>
  );
}

function NodeCard({ title, sub, icon, rows, state, onPick, className }: { title: string; sub: string; icon: React.ReactNode; rows: Row[]; state: "idle" | "active" | "fail" | "recovered"; onPick: (id: StepId) => void; className?: string }) {
  return (
    <motion.div
      layout
      className={cn(
        "relative flex min-w-0 flex-col gap-2 rounded-2xl border bg-card/70 p-2.5 backdrop-blur sm:p-3.5",
        state === "idle" && "border-white/10",
        state === "active" && "border-sky-400/60 shadow-[0_0_30px_-6px_rgba(56,189,248,0.5)]",
        state === "fail" && "border-red-400/70 shadow-[0_0_30px_-6px_rgba(248,113,113,0.5)]",
        state === "recovered" && "border-amber-400/70 shadow-[0_0_30px_-6px_rgba(251,191,36,0.45)]",
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span className={cn("grid size-8 place-items-center rounded-lg border bg-white/5", state === "fail" ? "border-red-400/40 text-red-300" : state === "recovered" ? "border-amber-400/40 text-amber-300" : state === "active" ? "border-sky-400/40 text-sky-300" : "border-white/10 text-foreground/80")}>{icon}</span>
        <div className="min-w-0 leading-tight">
          <div className="text-sm font-semibold">{title}</div>
          <div className="truncate text-[11px] text-muted-foreground">{sub}</div>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <button
            key={r.id + r.label}
            onClick={() => onPick(r.id)}
            className={cn("group w-full rounded-lg border px-2 py-1.5 text-left transition hover:brightness-125 focus-visible:outline-2 focus-visible:outline-sky-400", TONE[r.status])}
          >
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <span className="grid size-4 shrink-0 place-items-center rounded bg-white/10 text-[10px] tabular-nums">{stepNum(r.id)}</span>
              <span className="min-w-0 flex-1 leading-tight">{r.label}</span>
              {r.ms != null && r.status !== "running" && <span className="shrink-0 tabular-nums text-[11px] opacity-80">{fmtMs(r.ms)}</span>}
              <StatusIcon s={r.status} />
            </div>
            {(r.detail || r.note) && r.status !== "idle" && <div className="mt-1 line-clamp-3 text-[11px] leading-snug opacity-75 sm:line-clamp-2">{r.detail || r.note}</div>}
          </button>
        ))}
      </div>
    </motion.div>
  );
}

function useMobile() {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 767px)");
    const f = () => setM(q.matches);
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  return m;
}

export function Diagram({ view, onPick, llmOn }: { view: RunView; onPick: (id: StepId) => void; llmOn: boolean }) {
  const mobile = useMobile();
  const S = view.steps;
  const row = (id: StepId, label: string, extra?: Partial<Row>): Row => ({ id, label, status: S[id].status, ms: S[id].durationMs, detail: S[id].detail, ...extra });
  const ex = S.extract;
  const llmTried = ex.input && (ex.input as any).engine === "llm";
  const llmRow: Row = llmTried
    ? { id: "extract", label: "LLM call", status: ex.fellBack ? "failed" : ex.status, ms: ex.fellBack ? undefined : ex.durationMs, detail: ex.fellBack ? ex.events.filter((e) => e.kind === "fail" || e.kind === "retry").map((e) => e.detail).slice(-1)[0] : ex.detail }
    : { id: "extract", label: "LLM call", status: "idle", note: llmOn ? "Used when OPENAI_API_KEY is set" : "Off: no OPENAI_API_KEY" };
  const rulesActive = ex.engine === "rules" || ex.fellBack;
  const rulesRow: Row = rulesActive
    ? { id: "extract", label: ex.fellBack ? "Rule parser (fallback)" : "Rule parser", status: ex.status === "recovered" ? "recovered" : ex.status, ms: ex.durationMs, detail: ex.detail }
    : { id: "extract", label: "Rule parser (fallback)", status: "idle" };
  const nodeState = (n: "page" | "server" | "db" | "outside"): "idle" | "active" | "fail" | "recovered" => {
    if (view.nodeFail[n] && !(n === "server" && view.nodeRecovered.server)) return "fail";
    if (n === "server" && view.nodeRecovered.server) return "recovered";
    const a = view.activeStep;
    if (view.runStatus === "running" && a) {
      const def = STEPS.find((s) => s.id === a)!;
      const eng = a === "extract" && !(llmTried && !ex.fellBack) ? ["server"] : def.nodes;
      if (eng.includes(n)) return "active";
    }
    return "idle";
  };
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0 md:grid-cols-[1fr_44px_1.15fr_44px_1fr] md:grid-rows-[auto_40px_auto] md:gap-x-0">
      <NodeCard className="col-span-2 md:col-span-1 md:col-start-1 md:row-start-1" title="Page" sub="Your browser" icon={<Monitor className="size-4" />} state={nodeState("page")} onPick={onPick}
        rows={[row("receive", stepLabel("receive")), row("respond", stepLabel("respond"))]} />
      <Edge e={view.edges["page-server"]} className="col-span-2 h-8 md:col-span-1 md:col-start-2 md:row-start-1 md:h-auto" vertical={mobile} />
      <NodeCard className="col-span-2 md:col-span-1 md:col-start-3 md:row-start-1" title="Server" sub="Node + Express function" icon={<Server className="size-4" />} state={nodeState("server")} onPick={onPick}
        rows={[row("validate", "Validate"), row("normalize", "Clean text"), rulesRow, row("prioritize", "Prioritize")]} />
      <Edge e={view.edges["server-db"]} vertical className="h-8 md:col-start-3 md:row-start-2 md:h-auto" />
      <Edge e={view.edges["server-outside"]} className="h-8 md:col-start-4 md:row-start-1 md:h-auto" vertical={mobile} />
      <NodeCard className="md:col-start-3 md:row-start-3" title="Database" sub="Postgres / SQLite" icon={<Database className="size-4" />} state={nodeState("db")} onPick={onPick}
        rows={[row("save", "Save to DB")]} />
      <NodeCard className="md:col-start-5 md:row-start-1" title="Outside services" sub="Websites, LLM" icon={<Globe className="size-4" />} state={nodeState("outside")} onPick={onPick}
        rows={[row("fetch", "Fetch URL"), llmRow]} />
      <div className="col-span-2 mt-3 grid grid-cols-3 gap-2 md:col-span-1 md:col-start-5 md:row-start-3 md:mt-0 md:grid-cols-1 md:content-center">
        <Stat label="Total" value={view.totalMs != null ? fmtMs(view.totalMs) : view.runStatus === "running" ? "running…" : "-"} />
        <Stat label="Engine" value={ex.fellBack ? "Rules (fallback)" : ex.engine === "llm" ? "LLM" : ex.engine === "rules" ? "Rules" : "-"} warn={!!ex.fellBack} />
        <Stat label="Result" value={view.runStatus === "done" ? "Saved" : view.runStatus === "failed" ? "Stopped" : view.runStatus === "running" ? "…" : "-"} bad={view.runStatus === "failed"} />
      </div>
      <div className="hidden md:col-span-2 md:col-start-1 md:row-start-3 md:flex md:flex-col md:justify-center md:gap-1.5 md:pr-3 md:text-[11px] md:text-muted-foreground">
        <Legend color="bg-emerald-400" text="Step finished" />
        <Legend color="bg-amber-400" text="Broke, then recovered" />
        <Legend color="bg-red-400" text="Broke, run stopped" />
        <span className="mt-1 opacity-70">Click any step to see what it received and sent.</span>
      </div>
    </div>
  );
}

function Stat({ label, value, warn, bad }: { label: string; value: string; warn?: boolean; bad?: boolean }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("truncate text-sm font-semibold tabular-nums", warn && "text-amber-300", bad && "text-red-300")}>{value}</div>
    </div>
  );
}
function Legend({ color, text }: { color: string; text: string }) {
  return <span className="flex items-center gap-2"><span className={cn("size-2 rounded-full", color)} />{text}</span>;
}
export { AlertTriangle };
