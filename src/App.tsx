import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Database, GitBranch, History as HistoryIcon, Link2, ListChecks, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BackgroundBeams } from "@/components/ui/background-beams";
import { Spotlight } from "@/components/ui/spotlight";
import { TextGenerateEffect } from "@/components/ui/text-generate-effect";
import { Composer, type DrillChip } from "@/components/Composer";
import { HowItWorks, type ReplayState } from "@/components/HowItWorks";
import { Inspector } from "@/components/Inspector";
import { TaskList } from "@/components/TaskList";
import { History } from "@/components/History";
import { api, resolveWorkspace, streamRun, workspaceLink, type AppState } from "@/lib/api";
import { reduceEvents } from "@/lib/runView";
import { BAD_INPUTS, SAMPLES } from "@/lib/samples";
import { fmtMs } from "@/components/Diagram";
import type { Drill, RunEvent, RunSummary, StepId, Task } from "../shared/types";

const ls = (k: string) => localStorage.getItem(k) ?? "";
const isCover = new URLSearchParams(location.search).has("cover");

/** How long the replay lingers on each event. The recorded timings shown on screen are never changed. */
function dwell(ev: RunEvent, next: RunEvent | undefined, evs: RunEvent[]): number {
  if (!next) return 0;
  if (ev.kind === "start") {
    const end = evs.find((e) => e.step === ev.step && (e.kind === "ok" || e.kind === "skip") && e.seq > ev.seq);
    return 450 + Math.min(1100, (end?.durationMs ?? 0) * 4);
  }
  if (ev.kind === "retry" || ev.kind === "fail" || ev.kind === "fallback") return 1000;
  if (ev.kind === "skip") return 350;
  return 250;
}

export default function App() {
  const [text, setText] = useState(() => ls("nns:text"));
  const [url, setUrl] = useState(() => ls("nns:url"));
  const [drill, setDrill] = useState<Drill>("none");
  const [workspace, setWorkspace] = useState(() => resolveWorkspace());
  const [tasks, setTasks] = useState<Task[]>([]);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [info, setInfo] = useState<{ database: string; llm: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<RunEvent[]>([]);
  const [shownRun, setShownRun] = useState<{ id: string | null; label: string; realMs?: number } | null>(null);
  const [replaying, setReplaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [pick, setPick] = useState<StepId | null>(null);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const timers = useRef<number[]>([]);
  const lastEvents = useRef<{ id: string; events: RunEvent[] } | null>(null);
  const draftTimer = useRef<number | undefined>(undefined);
  const draftDirty = useRef(false);

  const refresh = useCallback(async (opts?: { showLatest?: boolean }) => {
    try {
      const s: AppState = await api.state();
      setTasks(s.tasks); setRuns(s.runs); setInfo({ database: s.database, llm: s.llm }); setLoadError(null);
      if (!ls("nns:text") && s.draft.text && !draftDirty.current) { setText(s.draft.text); localStorage.setItem("nns:text", s.draft.text); toast.info("Restored your draft from the server"); }
      if (!ls("nns:url") && s.draft.url && !draftDirty.current) { setUrl(s.draft.url); localStorage.setItem("nns:url", s.draft.url); }
      if (opts?.showLatest && s.runs[0]) {
        const d = await api.run(s.runs[0].id);
        lastEvents.current = { id: d.id, events: d.events };
        setShown(d.events); setShownRun({ id: d.id, label: "run " + d.id.slice(0, 8), realMs: d.total_ms ?? undefined });
      }
    } catch (e: any) {
      setLoadError(e?.message || "Could not reach the server");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh({ showLatest: true }); }, [workspace]);

  // Keep the address bar in sync so the link can be copied and opened on another device.
  useEffect(() => {
    const u = new URL(location.href);
    if (u.searchParams.get("workspace") !== workspace) { u.searchParams.set("workspace", workspace); history.replaceState(null, "", u); }
  }, [workspace]);

  // Keep the draft: localStorage right away, the server shortly after.
  const edit = (t: string, u: string) => {
    draftDirty.current = true;
    localStorage.setItem("nns:text", t); localStorage.setItem("nns:url", u);
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => { api.saveDraft(t, u).catch(() => {}); }, 700);
  };
  const onText = (t: string) => { setText(t); edit(t, url); };
  const onUrl = (u: string) => { setUrl(u); edit(text, u); };

  const stopReplay = useCallback(() => { timers.current.forEach(window.clearTimeout); timers.current = []; setReplaying(false); }, []);
  useEffect(() => stopReplay, [stopReplay]);

  const play = useCallback((events: RunEvent[], label: string, id: string | null, realMs: number | undefined, sp: number) => {
    timers.current.forEach(window.clearTimeout); timers.current = [];
    setReplaying(true); setShown([]); setShownRun({ id, label, realMs });
    let t = 250;
    events.forEach((ev, i) => {
      timers.current.push(window.setTimeout(() => setShown(events.slice(0, i + 1)), t));
      t += dwell(ev, events[i + 1], events) / sp;
    });
    timers.current.push(window.setTimeout(() => setReplaying(false), t + 100));
  }, []);

  const replayRun = async (id: string | null) => {
    try {
      let events: RunEvent[]; let rid: string; let ms: number | undefined;
      if (!id && lastEvents.current) { events = lastEvents.current.events; rid = lastEvents.current.id; ms = events.find((e) => e.kind === "run_done" || e.kind === "run_failed")?.durationMs; }
      else {
        const target = id || runs[0]?.id; if (!target) return;
        const d = await api.run(target); events = d.events; rid = d.id; ms = d.total_ms ?? undefined;
        lastEvents.current = { id: rid, events };
      }
      play(events, "run " + rid.slice(0, 8), rid, ms, speed);
      if (id) document.getElementById("how-it-works")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e: any) { toast.error("Could not load that run: " + e.message); }
  };

  const run = async () => {
    stopReplay();
    setError(null); setRunning(true); setShown([]); setShownRun({ id: null, label: "live run" });
    const evs: RunEvent[] = [];
    let result: { runId: string; status: "done" | "failed"; tasks: Task[] } | null = null;
    try {
      await streamRun({ text, url, drill }, {
        onEvent: (ev) => { evs.push(ev); setShown([...evs]); },
        onResult: (r) => { result = r; },
      });
      const end = evs.find((e) => e.kind === "run_done" || e.kind === "run_failed");
      const view = reduceEvents(evs);
      if (result) { lastEvents.current = { id: (result as any).runId, events: evs }; setShownRun({ id: (result as any).runId, label: "run " + (result as any).runId.slice(0, 8), realMs: end?.durationMs }); }
      if (end?.kind === "run_failed") { setError(end.detail); toast.error("The run stopped: " + (end.detail.split(".")[0] || "see the diagram")); }
      else {
        const rec = Object.values(view.steps).some((s) => s.status === "recovered");
        const n = (result as any)?.tasks?.length ?? 0;
        setNewIds(new Set(((result as any)?.tasks || []).map((t: Task) => t.id)));
        toast[rec ? "warning" : "success"](rec ? "Recovered from a failure. Saved " + n + " tasks in " + fmtMs(end?.durationMs) : "Saved " + n + " tasks in " + fmtMs(end?.durationMs), { description: "Press Replay last run to watch it step by step." });
      }
      await refresh();
    } catch (e: any) {
      setError(e?.message || "Something went wrong");
      toast.error(e?.message || "Something went wrong");
    } finally { setRunning(false); }
  };

  const toggleTask = async (t: Task) => {
    setTasks((x) => x.map((y) => (y.id === t.id ? { ...y, done: !y.done } : y)));
    try { await api.setDone(t.id, !t.done); } catch (e: any) { toast.error("Could not update the task"); refresh(); }
  };
  const deleteTask = async (t: Task) => {
    setTasks((x) => x.filter((y) => y.id !== t.id));
    try { await api.remove(t.id); } catch { toast.error("Could not delete the task"); refresh(); }
  };

  const origin = location.origin;
  const drills: DrillChip[] = useMemo(() => [
    { id: "garbage", label: "Garbage text", apply: () => { setDrill("none"); onText(BAD_INPUTS.garbage); onUrl(""); } },
    { id: "long", label: "Too long (21k chars)", apply: () => { setDrill("none"); onText(BAD_INPUTS.tooLong); onUrl(""); } },
    { id: "empty", label: "Empty", apply: () => { setDrill("none"); onText(""); onUrl(""); } },
    { id: "404", label: "Link that 404s", apply: () => { setDrill("none"); onUrl(origin + "/api/demo/missing"); } },
    { id: "slow", label: "Link that hangs", apply: () => { setDrill("none"); onUrl(origin + "/api/demo/slow"); } },
    { id: "flaky", label: "Flaky link (retry works)", apply: () => { setDrill("none"); onUrl(origin + "/api/demo/flaky?k=" + Math.random().toString(36).slice(2, 8)); } },
    { id: "okurl", label: "Link that works", apply: () => { setDrill("none"); onUrl(origin + "/api/demo/notes"); } },
    { id: "llm503", label: "LLM outage", apply: () => { setDrill("llm_outage"); if (!text.trim()) onText(SAMPLES[0].text); } },
    { id: "llmto", label: "LLM timeout", apply: () => { setDrill("llm_timeout"); if (!text.trim()) onText(SAMPLES[0].text); } },
    { id: "off", label: "Reset drills", apply: () => { setDrill("none"); onUrl(""); } },
  ], [text, origin]);

  const switchWorkspace = (w: string) => {
    const clean = w.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 32) || "demo";
    localStorage.setItem("nns:workspace", clean); setWorkspace(clean);
    const u = new URL(location.href); u.searchParams.set("workspace", clean); history.replaceState(null, "", u);
  };

  const replay: ReplayState = { playing: replaying, speed, runLabel: shownRun?.label ?? null, realMs: shownRun?.realMs, progress: 0 };
  const how = (
    <HowItWorks events={shown} replay={replay} llmOn={!!info?.llm} canReplay={!running && (!!lastEvents.current || runs.length > 0)} cover={isCover}
      onReplay={() => replayRun(null)} onStop={stopReplay} onSpeed={setSpeed} onPick={setPick} />
  );

  if (isCover) {
    return (
      <div className="relative flex min-h-dvh items-center overflow-hidden bg-background px-8 py-6">
        <BackgroundBeams className="opacity-60" />
        <div className="relative z-10 mx-auto w-full max-w-[1120px]">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div><div className="text-4xl font-bold tracking-tight">Notes to Next Steps</div><div className="mt-1 text-sm text-muted-foreground">Messy notes in, prioritized tasks out. Below: the live “How it works” diagram after one real run.</div></div>
            <Badge variant="outline" className="shrink-0 border-emerald-400/40 text-emerald-200">{shownRun?.label ?? ""}{shownRun?.realMs != null ? " · " + fmtMs(shownRun.realMs) : ""}</Badge>
          </div>
          {how}
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh">
      <Toaster position="top-center" richColors />
      <header className="relative isolate overflow-hidden border-b border-white/10">
        <BackgroundBeams className="opacity-50" />
        <Spotlight className="-top-40 left-0 md:-top-20 md:left-60" fill="#38bdf8" />
        <div className="relative z-10 mx-auto max-w-[1400px] px-4 pb-8 pt-10 sm:pt-14">
          <div className="mb-3 flex flex-wrap gap-2">
            <Badge variant="outline" className="border-sky-400/40 text-sky-200"><ListChecks className="size-3" />Real server + database</Badge>
            <Badge variant="outline" className="border-white/20 text-muted-foreground"><Database className="size-3" />{info ? info.database : "connecting…"}</Badge>
            <Badge variant="outline" className="border-white/20 text-muted-foreground"><GitBranch className="size-3" />{info?.llm ? "LLM on, rules as fallback" : "Rule parser (LLM optional)"}</Badge>
          </div>
          <h1 className="bg-gradient-to-b from-white to-white/60 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-6xl">Notes to Next Steps</h1>
          <TextGenerateEffect words="Paste messy notes. Get a saved, prioritized task list. Watch every step of the run on a live diagram." className="mt-3 max-w-2xl text-base font-normal text-muted-foreground sm:text-lg" duration={0.35} />
        </div>
      </header>

      <main className="mx-auto grid max-w-[1400px] gap-5 px-4 py-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        {loadError && (
          <div role="alert" className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100 lg:col-span-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <div><b>The database is not reachable.</b> {loadError} You can still type: your draft is saved in this browser.</div>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-5">
          <Composer text={text} url={url} drill={drill} running={running} error={error} onText={onText} onUrl={onUrl} onDrill={setDrill} onRun={run} drills={drills}
            onClear={() => { onText(""); onUrl(""); setError(null); }} />
          <div className="hidden lg:block"><TasksCard {...{ tasks, runs, loading, toggleTask, deleteTask, newIds, replayRun, shownRun, workspace, switchWorkspace }} /></div>
        </div>
        <div id="how-it-works" className="flex min-w-0 scroll-mt-4 flex-col gap-5">
          {how}
          <div className="lg:hidden"><TasksCard {...{ tasks, runs, loading, toggleTask, deleteTask, newIds, replayRun, shownRun, workspace, switchWorkspace }} /></div>
        </div>
      </main>
      <Inspector view={reduceEvents(shown)} stepId={pick} onClose={() => setPick(null)} />
      <footer className="mx-auto max-w-[1400px] px-4 pb-10 text-xs text-muted-foreground">Built for the Handshake “Build an App that Shows Its Work” mission. Don’t paste private information: notes are stored in a shared database under your workspace ID.</footer>
    </div>
  );
}

function TasksCard(p: { tasks: Task[]; runs: RunSummary[]; loading: boolean; toggleTask: (t: Task) => void; deleteTask: (t: Task) => void; newIds: Set<string>; replayRun: (id: string | null) => void; shownRun: { id: string | null } | null; workspace: string; switchWorkspace: (w: string) => void }) {
  const [ws, setWs] = useState(p.workspace);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setWs(p.workspace); }, [p.workspace]);
  const copyLink = async () => {
    const link = workspaceLink(p.workspace);
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2000); toast.success("Workspace link copied", { description: "Open it on your phone to see the same tasks and runs." }); }
    catch { window.prompt("Copy this link to open the same workspace on another device:", link); }
  };
  return (
    <Card className="border-white/10 bg-card/60 backdrop-blur">
      <CardContent className="pt-4">
        <Tabs defaultValue="tasks">
          <TabsList className="mb-3 w-full">
            <TabsTrigger value="tasks"><ListChecks className="size-3.5" />Tasks</TabsTrigger>
            <TabsTrigger value="history"><HistoryIcon className="size-3.5" />Run history{p.runs.length ? " (" + p.runs.length + ")" : ""}</TabsTrigger>
          </TabsList>
          <TabsContent value="tasks">
            <TaskList tasks={p.tasks} onToggle={p.toggleTask} onDelete={p.deleteTask} newIds={p.newIds} />
          </TabsContent>
          <TabsContent value="history">
            <History runs={p.runs} onReplay={(id) => p.replayRun(id)} activeId={p.shownRun?.id ?? null} />
          </TabsContent>
        </Tabs>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs text-muted-foreground">
          <label htmlFor="ws">Workspace</label>
          <input id="ws" value={ws} onChange={(e) => setWs(e.target.value)} onBlur={() => ws !== p.workspace && p.switchWorkspace(ws)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-7 w-32 rounded-md border border-white/15 bg-black/20 px-2 font-mono text-foreground" maxLength={32} />
          <Button type="button" variant="outline" size="sm" className="h-7 gap-1 border-white/15 px-2 text-xs" onClick={copyLink} aria-label="Copy workspace link">
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}<Link2 className="size-3" />{copied ? "Copied" : "Copy workspace link"}
          </Button>
          <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">This browser has its own workspace. Open the link on your phone to see the same saved tasks and runs. Anyone with the link can open it, so don’t paste private notes.</span>
        </div>
      </CardContent>
    </Card>
  );
}
