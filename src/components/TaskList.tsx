import { useState } from "react";
import { CalendarClock, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Task } from "../../shared/types";
import { cn } from "@/lib/utils";

const P = {
  1: { label: "High", cls: "border-red-400/40 bg-red-400/10 text-red-200" },
  2: { label: "Medium", cls: "border-amber-400/40 bg-amber-400/10 text-amber-200" },
  3: { label: "Low", cls: "border-slate-400/30 bg-slate-400/10 text-slate-300" },
} as const;

export function TaskList({ tasks, onToggle, onDelete, newIds }: { tasks: Task[]; onToggle: (t: Task) => void; onDelete: (t: Task) => void; newIds: Set<string> }) {
  const [showDone, setShowDone] = useState(false);
  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);
  const list = showDone ? tasks : open;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <span><b className="text-foreground">{open.length}</b> open{done.length ? ", " + done.length + " done" : ""}</span>
        <div className="flex items-center gap-2"><Switch id="showdone" checked={showDone} onCheckedChange={setShowDone} size="sm" /><Label htmlFor="showdone" className="text-xs">Show done</Label></div>
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-muted-foreground">No tasks yet. Paste some notes above, or pick a sample, then press Run.</div>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((t) => (
            <li key={t.id} className={cn("flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 transition", newIds.has(t.id) && "border-sky-400/40 bg-sky-400/[0.06]", t.done && "opacity-55")}>
              <Checkbox checked={t.done} onCheckedChange={() => onToggle(t)} className="mt-0.5" aria-label={"Mark done: " + t.title} />
              <div className="min-w-0 flex-1">
                <div className={cn("text-sm font-medium leading-snug break-words", t.done && "line-through")}>{t.title}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", P[t.priority].cls)}>P{t.priority} {P[t.priority].label}</span>
                  {t.due_hint && <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-sky-200"><CalendarClock className="size-3" />{t.due_hint}</span>}
                  {t.tags.map((g) => <Badge key={g} variant="outline" className="h-5 text-[11px] text-muted-foreground">{g}</Badge>)}
                  {newIds.has(t.id) && <Badge className="h-5 bg-sky-500/20 text-[11px] text-sky-200">new</Badge>}
                </div>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => onDelete(t)} aria-label={"Delete: " + t.title} className="text-muted-foreground hover:text-red-300"><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
