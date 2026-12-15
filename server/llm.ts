import type { Candidate } from "./parser";

export interface LlmResult {
  candidates: Candidate[];
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
}

export class StepError extends Error {
  retryable: boolean;
  code: string;
  constructor(code: string, message: string, retryable = true) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export const llmConfigured = () => !!process.env.OPENAI_API_KEY;
export const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 12000);

const SYSTEM = `You turn messy notes into a task list. Reply with JSON only:
{"tasks":[{"title":string,"due_hint":string|null,"tags":string[],"urgent":boolean}]}
Rules: titles are short imperative sentences (max 100 chars). Only include real action items, not discussion points. due_hint is the date/time phrase from the notes (e.g. "By Friday", "Tomorrow") or null; never invent dates. tags: up to 3 of job, meeting, money, email, code, learn, home, health, admin, general. urgent is true only if the notes stress urgency. Max 25 tasks.`;

/** Real call to an OpenAI-compatible chat completions endpoint. */
export async function extractWithLlm(text: string, timeoutMs = LLM_TIMEOUT_MS): Promise<LlmResult> {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  let res: Response;
  try {
    res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + process.env.OPENAI_API_KEY },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: text.slice(0, 12000) }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e: any) {
    if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new StepError("llm_timeout", "LLM did not answer within " + timeoutMs + " ms");
    throw new StepError("llm_network", "LLM request failed: " + (e?.cause?.code || e?.message || "network error"));
  }
  if (!res.ok) {
    const retryable = res.status >= 500 || res.status === 429;
    throw new StepError("llm_http_" + res.status, "LLM returned HTTP " + res.status, retryable);
  }
  let body: any;
  try {
    body = await res.json();
    const content = body.choices?.[0]?.message?.content;
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed.tasks)) throw new Error("no tasks array");
    const candidates: Candidate[] = parsed.tasks
      .filter((t: any) => t && typeof t.title === "string" && t.title.trim())
      .slice(0, 25)
      .map((t: any) => ({
        title: String(t.title).trim().slice(0, 120),
        due_hint: typeof t.due_hint === "string" && t.due_hint.trim() ? t.due_hint.trim().slice(0, 40) : null,
        tags: (Array.isArray(t.tags) ? t.tags : []).map((x: any) => String(x).toLowerCase().slice(0, 16)).slice(0, 3),
        urgent: !!t.urgent,
        low: false,
        marker: false,
      }));
    return { candidates: candidates.map((c) => ({ ...c, tags: c.tags.length ? c.tags : ["general"] })), model, promptTokens: body.usage?.prompt_tokens ?? null, completionTokens: body.usage?.completion_tokens ?? null };
  } catch (e: any) {
    throw new StepError("llm_bad_json", "LLM answer was not valid task JSON (" + (e?.message || "parse error") + ")");
  }
}
