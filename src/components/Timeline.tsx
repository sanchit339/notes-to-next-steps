import { STEPS, type StepId } from "../../shared/types";
import type { RunView } from "@/lib/runView";
import { cn } from "@/lib/utils";
import { fmtMs, StatusIcon } from "./Diagram";

export function Timeline({ view, onPick }: { view: RunView; onPick: (id: StepId) => void }) {
  const max = Math.max(1, ...STEPS.map((s) => view.steps[s.id].durationMs ?? 0));
  return (
    <ol className="flex flex-col gap-1">
      {STEPS.map((def, i) => {
        const s = view.steps[def.id];
        const sub = s.events.filter((e) => ["retry", "fail", "fallback"].includes(e.kind));
        const pct = s.durationMs ? Math.max(3, Math.round((s.durationMs / max) * 100)) : 0;
        return (
          <li key={def.id}>
            <button onClick={() => onPick(def.id)} className={cn("w-full rounded-xl border border-transparent px-2.5 py-2 text-left transition hover:border-white/10 hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-sky-400", s.status === "running" && "border-sky-400/30 bg-sky-400/5")}>
              <div className="flex items-center gap-2 text-sm">
                <span className="grid size-5 shrink-0 place-items-center rounded-md bg-white/10 text-[11px] tabular-nums">{i + 1}</span>
                <span className={cn("font-medium", s.status === "idle" && "text-muted-foreground")}>{def.label}</span>
                <StatusIcon s={s.status} />
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">{s.status === "skipped" ? "skipped" : fmtMs(s.durationMs)}</span>
              </div>
              {s.status !== "idle" && (
                <div className="ml-7 mt-1 text-xs text-muted-foreground">
                  <div className={cn(s.status === "failed" && "text-red-300", s.status === "recovered" && "text-amber-200")}>{s.detail}</div>
                  {pct > 0 && <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10"><div className={cn("h-full rounded-full", s.status === "recovered" ? "bg-amber-400" : s.status === "failed" ? "bg-red-400" : "bg-emerald-400")} style={{ width: pct + "%" }} /></div>}
                  {sub.length > 0 && (
                    <ul className="mt-1.5 flex flex-col gap-1">
                      {sub.map((e) => (
                        <li key={e.seq} className={cn("rounded-md border px-2 py-1", e.kind === "fallback" ? "border-amber-400/30 bg-amber-400/5 text-amber-100" : e.kind === "fail" ? "border-red-400/30 bg-red-400/5 text-red-200" : "border-white/10 text-muted-foreground")}>
                          <span className="mr-1 font-semibold uppercase tracking-wide text-[10px]">{e.kind === "fallback" ? "recovery" : e.kind === "fail" ? "broke" : "retry"}</span>{e.detail}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
