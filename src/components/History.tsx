import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { STEPS, type RunDetail, type RunSummary } from "../../shared/types";
import { fmtMs } from "./Diagram";
import { cn } from "@/lib/utils";

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ENGINE: Record<string, string> = { llm: "LLM", rules: "Rules", "rules-fallback": "Rules (fallback)" };

export function History({ runs, onReplay, activeId }: { runs: RunSummary[]; onReplay: (id: string) => void; activeId: string | null }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [details, setDetails] = useState<Record<string, RunDetail>>({});
  useEffect(() => {
    for (const id of picked) if (!details[id]) api.run(id).then((d) => setDetails((x) => ({ ...x, [id]: d }))).catch(() => {});
  }, [picked]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));
  if (!runs.length) return <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-muted-foreground">Every run is stored with its events. They will show up here so you can replay them and compare timings.</div>;
  const [a, b] = picked.map((id) => details[id]);
  const dur = (d: RunDetail | undefined, step: string) => d?.events.find((e) => e.step === step && ["ok", "skip", "fail"].includes(e.kind) && e.durationMs != null)?.durationMs;
  const max = Math.max(1, ...(a && b ? STEPS.flatMap((s) => [dur(a, s.id) ?? 0, dur(b, s.id) ?? 0]) : [1]));
  return (
    <div className="flex flex-col gap-4">
      <div className="nns-scroll overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><span className="sr-only">Compare</span></TableHead>
              <TableHead>Run</TableHead>
              <TableHead className="text-right">Tasks</TableHead>
              <TableHead className="text-right">Time</TableHead>
              <TableHead className="w-20" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((r) => (
              <TableRow key={r.id} className={cn(activeId === r.id && "bg-white/[0.05]")}>
                <TableCell><Checkbox checked={picked.includes(r.id)} onCheckedChange={() => toggle(r.id)} aria-label="Select run to compare" /></TableCell>
                <TableCell className="max-w-[210px] whitespace-normal">
                  <div className="truncate text-xs text-muted-foreground">{when(r.created_at)} · {r.source}</div>
                  <div className="truncate text-sm">{r.preview || "(empty)"}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.status === "failed" ? <Badge variant="destructive" className="h-5 text-[10px]">{r.error_code || "failed"}</Badge> : r.mode ? <Badge variant="outline" className={cn("h-5 text-[10px]", r.mode === "rules-fallback" && "border-amber-400/50 text-amber-200")}>{ENGINE[r.mode]}</Badge> : null}
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.task_count}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtMs(r.total_ms ?? undefined)}</TableCell>
                <TableCell><Button size="sm" variant="secondary" onClick={() => onReplay(r.id)}><Play className="size-3" />Replay</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {picked.length === 2 && a && b ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="mb-2 flex flex-wrap gap-3 text-xs"><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-sky-400" />A: {fmtMs(a.total_ms ?? undefined)} · {a.preview.slice(0, 24)}</span><span className="flex items-center gap-1.5"><i className="size-2 rounded-full bg-fuchsia-400" />B: {fmtMs(b.total_ms ?? undefined)} · {b.preview.slice(0, 24)}</span></div>
          <div className="flex flex-col gap-2">
            {STEPS.map((s) => {
              const x = dur(a, s.id), y = dur(b, s.id);
              return (
                <div key={s.id} className="text-xs">
                  <div className="mb-0.5 flex justify-between text-muted-foreground"><span>{s.label}</span><span className="tabular-nums">{x == null ? "-" : fmtMs(x)} vs {y == null ? "-" : fmtMs(y)}</span></div>
                  <div className="h-1.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-sky-400" style={{ width: Math.max(1, ((x ?? 0) / max) * 100) + "%" }} /></div>
                  <div className="mt-0.5 h-1.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-fuchsia-400" style={{ width: Math.max(1, ((y ?? 0) / max) * 100) + "%" }} /></div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Tick two runs to compare their step timings side by side.</p>
      )}
    </div>
  );
}
