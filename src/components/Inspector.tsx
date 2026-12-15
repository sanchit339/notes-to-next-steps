import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { STEPS, type StepId } from "../../shared/types";
import type { RunView } from "@/lib/runView";
import { fmtMs } from "./Diagram";

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      <pre className="nns-scroll max-h-64 overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 text-[11px] leading-relaxed">{value === undefined ? "Nothing recorded for this step yet." : JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

export function Inspector({ view, stepId, onClose }: { view: RunView; stepId: StepId | null; onClose: () => void }) {
  const def = STEPS.find((s) => s.id === stepId);
  const s = stepId ? view.steps[stepId] : null;
  return (
    <Sheet open={!!stepId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {def && s && (
          <>
            <SheetHeader>
              <SheetTitle>Step {STEPS.indexOf(def) + 1} · {def.label}</SheetTitle>
              <SheetDescription>{def.blurb}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-4 p-4 pt-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant={s.status === "failed" ? "destructive" : "secondary"}>{s.status}</Badge>
                {s.durationMs != null && <span className="tabular-nums text-muted-foreground">{fmtMs(s.durationMs)}</span>}
                {s.retries > 0 && <span className="text-amber-300">{s.retries} retr{s.retries === 1 ? "y" : "ies"}</span>}
              </div>
              {s.detail && <p className="text-sm">{s.detail}</p>}
              <Json title="Received" value={s.input} />
              <Json title="Sent on" value={s.output} />
              {s.events.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Events from the server</div>
                  <ul className="flex flex-col gap-1 text-xs">
                    {s.events.map((e) => (
                      <li key={e.seq} className="flex gap-2 rounded-md border border-white/10 px-2 py-1"><span className="w-14 shrink-0 tabular-nums text-muted-foreground">{fmtMs(e.at)}</span><span className="w-14 shrink-0 font-semibold">{e.kind}</span><span className="min-w-0 break-words text-muted-foreground">{e.detail}</span></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
