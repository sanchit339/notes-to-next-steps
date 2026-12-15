// Black-box checks against a running server. Usage: node scripts/verify.mjs <baseUrl> [workspace]
const base = process.argv[2] || "http://localhost:3100";
const ws = process.argv[3] || "verify-" + Date.now().toString(36);
const H = { "content-type": "application/json", "x-workspace": ws };

async function run(body) {
  const t = performance.now();
  const res = await fetch(base + "/api/runs", { method: "POST", headers: H, body: JSON.stringify(body) });
  if (!res.ok) return { http: res.status, body: await res.text() };
  const events = []; let result = null; const arrivals = [];
  const dec = new TextDecoder(); let buf = "";
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(raw)?.[1]; const data = /^data: (.*)$/m.exec(raw)?.[1];
      if (ev === "step") { events.push(JSON.parse(data)); arrivals.push(Math.round(performance.now() - t)); }
      if (ev === "result") result = JSON.parse(data);
    }
  }
  return { events, result, arrivals, wall: Math.round(performance.now() - t) };
}
const steps = (r) => r.events.filter((e) => ["ok", "fail", "skip"].includes(e.kind) && e.step !== "run").map((e) => e.step + ":" + e.kind + (e.durationMs != null ? "(" + e.durationMs + "ms)" : ""));
const last = (r) => r.events.at(-1);
const row = (name, r) => {
  if (r.http) return console.log("-", name, "-> HTTP", r.http, r.body.slice(0, 120));
  const l = last(r);
  console.log("-", name, "\n    result:", l.kind, "|", l.detail.slice(0, 150), "\n    total:", l.durationMs, "ms | wall:", r.wall, "ms | events:", r.events.length, "| first event arrived at", r.arrivals[0], "ms, last at", r.arrivals.at(-1), "ms\n    steps:", steps(r).join(" "));
  const x = r.events.filter((e) => ["retry", "fallback"].includes(e.kind) || (e.kind === "fail" && e.fatal === false)).map((e) => e.kind + ": " + e.detail.slice(0, 110));
  if (x.length) console.log("    recovery:", x.join(" || "));
};

const A = "- call the bank tomorrow\n- need to send the invoice by Friday, urgent\nPay the rent today.";
const B = "Standup notes\n- Priya to review the pull request before Monday\n- Book the offsite venue next week\n- Remember to email the recruiter\n- Update the wiki\nWe discussed budgets.";
console.log("workspace:", ws, "\n== two real runs, different input");
const r1 = await run({ text: A, url: "" }); row("run A", r1);
const r2 = await run({ text: B, url: "" }); row("run B", r2);
console.log("   details differ:", r1.events.find((e) => e.step === "normalize" && e.kind === "ok").detail, "vs", r2.events.find((e) => e.step === "normalize" && e.kind === "ok").detail);

console.log("== failures");
row("empty input", await run({ text: "   ", url: "" }));
row("garbage input", await run({ text: "@@## $$ %% ^^ && ** (( ))", url: "" }));
row("oversized (21,000 chars)", await run({ text: "Call the plumber about the leak. ".repeat(640), url: "" }));
row("bad url, no text", await run({ text: "", url: "ftp://nope" }));
row("URL 404, no pasted text (fatal)", await run({ text: "", url: base + "/api/demo/missing" }));
row("URL 404, pasted text present (recovers)", await run({ text: B, url: base + "/api/demo/missing" }));
row("URL flaky (503 then ok: retry works)", await run({ text: "", url: base + "/api/demo/flaky?k=" + Math.random() }));
row("URL private address blocked (SSRF)", await run({ text: B, url: "http://127.0.0.1:22/" }));
row("URL hangs (timeout x3), pasted text present", await run({ text: B, url: base + "/api/demo/slow" }));
row("LLM outage drill", await run({ text: B, url: "", drill: "llm_outage" }));
row("LLM timeout drill", await run({ text: B, url: "", drill: "llm_timeout" }));
if (process.env.EXPECT_LLM) {
  console.log("== LLM path (fake OpenAI-compatible server)");
  row("LLM ok", await run({ text: B, url: "" }));
}
const st = await (await fetch(base + "/api/state", { headers: H })).json();
console.log("== state: tasks", st.tasks.length, "| runs", st.runs.length, "| db", st.database);
console.log("STATE_SNAPSHOT", JSON.stringify({ tasks: st.tasks.map((t) => t.title).sort(), runs: st.runs.map((r) => r.id).sort() }).length);
