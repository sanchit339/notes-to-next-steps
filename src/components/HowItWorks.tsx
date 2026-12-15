import { useMemo } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Diagram, fmtMs } from "./Diagram";
import { Timeline } from "./Timeline";
import { reduceEvents } from "@/lib/runView";
import type { RunEvent, StepId } from "../../shared/types";
import { cn } from "@/lib/utils";

export interface ReplayState { playing: boolean; speed: number; runLabel: string | null; realMs?: number; progress: number }

export function HowItWorks({ events, replay, llmOn, canReplay, onReplay, onStop, onSpeed, onPick, cover }: {
  events: RunEvent[]; replay: ReplayState; llmOn: boolean; canReplay: boolean; onReplay: () => void; onStop: () => void; onSpeed: (s: number) => void; onPick: (id: StepId) => void; cover?: boolean;
}) {
  const view = useMemo(() => reduceEvents(events), [events]);
  const tone = view.narration?.tone;
  return (
    <Card className={cn("border-white/10 bg-card/60 backdrop-blur", cover && "border-0 bg-transparent")}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">How it works</CardTitle>
            <CardDescription>{cover ? "Every box below is filled in from the events of one real run." : "Live from the server's events. Click any step to see what it received and sent."}</CardDescription>
          </div>
          {!cover && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex overflow-hidden rounded-lg border border-white/10" role="group" aria-label="Replay speed">
                {[0.5, 1, 2].map((s) => (
                  <button key={s} onClick={() => onSpeed(s)} className={cn("px-2.5 py-1 text-xs tabular-nums transition", replay.speed === s ? "bg-white/15 font-semibold" : "text-muted-foreground hover:bg-white/5")} aria-pressed={replay.speed === s}>{s}x</button>
                ))}
              </div>
              {replay.playing ? (
                <Button size="sm" variant="secondary" onClick={onStop}><Pause className="size-3.5" /> Stop</Button>
              ) : (
                <Button size="sm" onClick={onReplay} disabled={!canReplay}>{events.length ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5" />} Replay last run</Button>
              )}
            </div>
          )}
        </div>
        {!cover && replay.runLabel && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline" className="border-sky-400/40 text-sky-200">{replay.playing ? "Replaying" : "Showing"} {replay.runLabel}</Badge>
            {replay.realMs != null && <span>Real run took <b className="tabular-nums text-foreground">{fmtMs(replay.realMs)}</b>. Replay only slows the playback; the timings shown are the recorded ones.</span>}
          </div>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Diagram view={view} onPick={onPick} llmOn={llmOn} />
        <div
          aria-live="polite"
          className={cn("min-h-11 rounded-xl border px-3 py-2 text-sm", !tone && "border-white/10 text-muted-foreground", tone === "info" && "border-sky-400/30 bg-sky-400/5", tone === "ok" && "border-emerald-400/30 bg-emerald-400/5 text-emerald-100", tone === "warn" && "border-amber-400/40 bg-amber-400/10 text-amber-100", tone === "bad" && "border-red-400/40 bg-red-400/10 text-red-100")}
        >
          {view.narration?.text ?? "Run something and each step lands here as the server finishes it."}
        </div>
        {!cover && <Timeline view={view} onPick={onPick} />}
      </CardContent>
    </Card>
  );
}
