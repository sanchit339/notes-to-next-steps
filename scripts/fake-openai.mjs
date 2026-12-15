// Test double for an OpenAI-compatible API. Lets us exercise the LLM path and its failures locally.
// Switch behaviour with: curl -X POST localhost:3199/__mode/<ok|500|badjson|hang>
import http from "node:http";
let mode = "ok";
http.createServer((req, res) => {
  if (req.url.startsWith("/__mode/")) { mode = req.url.split("/").pop(); res.end("mode=" + mode); return; }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (mode === "hang") return; // never answer
    if (mode === "500") { res.statusCode = 500; res.end("{}"); return; }
    res.setHeader("content-type", "application/json");
    if (mode === "badjson") { res.end(JSON.stringify({ choices: [{ message: { content: "sure! here are your tasks" } }] })); return; }
    const tasks = [
      { title: "Send the revised invoice", due_hint: "By Friday", tags: ["money"], urgent: false },
      { title: "Fix the login bug", due_hint: "Before Monday", tags: ["code"], urgent: true },
      { title: "Book the demo room", due_hint: "Next week", tags: ["meeting"], urgent: false },
    ];
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ tasks }) } }], usage: { prompt_tokens: 412, completion_tokens: 96 } }));
  });
}).listen(3199, () => console.log("fake openai on 3199"));
