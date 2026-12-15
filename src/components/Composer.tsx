import { AlertCircle, FlaskConical, Link2, Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button as UiButton } from "@/components/ui/button";
import { Button as MovingButton } from "@/components/ui/moving-border";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SAMPLES } from "@/lib/samples";
import { LIMITS, type Drill } from "../../shared/types";
import { cn } from "@/lib/utils";

export interface DrillChip { id: string; label: string; apply: () => void }

export function Composer(p: {
  text: string; url: string; drill: Drill; running: boolean; error: string | null;
  onText: (t: string) => void; onUrl: (u: string) => void; onDrill: (d: Drill) => void; onRun: () => void; onClear: () => void; drills: DrillChip[];
}) {
  const words = (p.text.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
  const over = p.text.length > LIMITS.maxChars;
  return (
    <Card className="border-white/10 bg-card/60 backdrop-blur">
      <CardHeader>
        <CardTitle className="text-lg">Your notes</CardTitle>
        <CardDescription>Paste anything messy. Your text is kept in this browser and on the server, even if a run fails.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          <span className="self-center text-xs text-muted-foreground">Try a sample:</span>
          {SAMPLES.map((s) => (
            <UiButton key={s.id} size="xs" variant="outline" onClick={() => p.onText(s.text)}>{s.label}</UiButton>
          ))}
        </div>
        <Textarea value={p.text} onChange={(e) => p.onText(e.target.value)} placeholder={"- call the bank tomorrow\n- need to send the invoice by Friday\n- maybe look at a new laptop someday"} className="min-h-44 resize-y bg-black/20 font-mono text-[13px] leading-relaxed" aria-label="Messy notes" />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className={cn(over && "text-red-300")}>{words.toLocaleString("en-US")} words · {p.text.length.toLocaleString("en-US")} / {LIMITS.maxChars.toLocaleString("en-US")} chars</span>
          {p.text && <button onClick={p.onClear} className="inline-flex items-center gap-1 hover:text-foreground"><Trash2 className="size-3" />Clear</button>}
        </div>
        <div className="relative">
          <Link2 className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={p.url} onChange={(e) => p.onUrl(e.target.value)} placeholder="Optional: a public link with notes (https://...)" className="bg-black/20 pl-8" inputMode="url" aria-label="Optional public URL" />
        </div>
        <details className="group rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground"><FlaskConical className="size-3.5" />Failure drills: break it on purpose<Badge variant="outline" className="ml-auto h-4 text-[10px]">{p.drill === "none" ? "off" : p.drill.replace("_", " ")}</Badge></summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {p.drills.map((d) => <UiButton key={d.id} size="xs" variant="secondary" onClick={d.apply}>{d.label}</UiButton>)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">Each drill fills the form so the next run really hits that failure. LLM drills simulate the outage on the server; the timeouts and retries are real.</p>
        </details>
        {p.error && (
          <div role="alert" className="flex gap-2 rounded-xl border border-red-400/40 bg-red-400/10 p-3 text-sm text-red-100">
            <AlertCircle className="mt-0.5 size-4 shrink-0" /><div>{p.error}<div className="mt-1 text-xs text-red-200/80">Your notes are still in the box above.</div></div>
          </div>
        )}
        <div className="flex items-center gap-3">
          <MovingButton onClick={p.onRun} disabled={p.running} borderRadius="0.9rem" duration={3500} containerClassName="h-12 w-full sm:w-52" className="gap-2 border-white/10 bg-zinc-950 text-sm font-semibold text-white" borderClassName="bg-[radial-gradient(#38bdf8_40%,transparent_60%)]">
            {p.running ? <><Loader2 className="size-4 animate-spin" />Running…</> : <><Sparkles className="size-4" />Turn into tasks</>}
          </MovingButton>
          <span className="hidden text-xs text-muted-foreground sm:block">Takes tens of milliseconds. Use Replay to watch it.</span>
        </div>
      </CardContent>
    </Card>
  );
}
