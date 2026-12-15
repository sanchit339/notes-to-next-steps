// Deterministic, rule-based task extraction + prioritization. No network, no AI.
export interface Candidate {
  title: string;
  due_hint: string | null;
  tags: string[];
  urgent: boolean;
  low: boolean;
  marker: boolean;
}

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";
const DAYS = "mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun";

const DUE_PATTERNS: RegExp[] = [
  /\b(asap|urgent(?:ly)?|right away|immediately)\b/i,
  /\b(?:today|tonight|eod|end of (?:the )?day|this (?:morning|afternoon|evening))\b/i,
  /\btomorrow(?: (?:morning|afternoon|evening))?\b/i,
  new RegExp("\\b(?:by|before|on|this|next|due|till|until)\\s+(?:" + DAYS + ")[a-z]*\\b", "i"),
  /\b(?:next|this) (?:week|weekend|month)\b|\bend of (?:the )?(?:week|month)\b/i,
  new RegExp("\\b(?:by|before|on|due)\\s+(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:" + MONTHS + ")[a-z]*|(?:" + MONTHS + ")[a-z]*\\s+\\d{1,2}(?:st|nd|rd|th)?)\\b", "i"),
  /\bin (?:\d+|a|an|two|three|four|five) (?:hours?|days?|weeks?)\b/i,
];

const TAGS: [string, RegExp][] = [
  ["job", /\b(apply|application|resume|cv|interview|recruiter|job|offer|referral|linkedin|naukri|portfolio|hiring|hr)\b/i],
  ["meeting", /\b(meeting|call|sync|stand-?up|agenda|calendar|schedule|catch up|demo)\b/i],
  ["money", /\b(pay|invoice|bill|rent|tax|budget|refund|emi|salary|expense|reimburse|rs\.?|inr|usd)\b|[₹$]/i],
  ["email", /\b(email|e-mail|mail|reply|respond|message|dm|whatsapp|text)\b/i],
  ["code", /\b(code|bug|fix|deploy|pr|repo|commit|build|api|test|refactor|release|ticket|branch|merge|backend|frontend)\b/i],
  ["learn", /\b(learn|study|course|read|practice|tutorial|prepare|revise|watch|certification)\b/i],
  ["home", /\b(groceries|grocery|buy|clean|laundry|repair|order|pick up|cook|furniture|plumber)\b/i],
  ["health", /\b(doctor|gym|workout|medicine|dentist|health|checkup|walk|sleep)\b/i],
  ["admin", /\b(renew|form|passport|visa|document|submit|register|license|insurance|aadhaar|pan)\b/i],
];

const URGENT = /\b(urgent|asap|critical|blocker|important|top priority|high priority|deadline|must)\b|!!/i;
const LOW = /\b(maybe|someday|some day|if (?:i have |there'?s )?time|nice to have|eventually|at some point|low priority|when free|consider|would be nice)\b/i;
const ACTION = /\b(need to|needs to|have to|has to|must|should|remember to|don'?t forget|make sure|follow[- ]?up|remind me|reminder|let'?s|todo|to-do|action item|will)\b/i;
const VERBS = "call|email|mail|send|apply|update|fix|review|schedule|book|prepare|submit|finish|write|draft|ask|check|buy|pay|renew|clean|cancel|confirm|follow|reply|contact|ping|message|read|study|practice|build|deploy|create|add|remove|set up|setup|plan|organize|organise|order|pick up|collect|return|print|sign|upload|download|share|test|learn|fill|complete|arrange|research|find|look into|sort|migrate|refactor|document|revise|prep|schedule|register|call back|text|bring|take|get|make|do|ship|publish|post|talk to|speak to|meet";
const ANY_VERB = new RegExp("\\b(?:" + VERBS + ")\\b", "i");
const STARTS_WITH_VERB = new RegExp("^(?:" + VERBS + ")\\b", "i");
const LEAD_IN = /^(?:(?:i|we|you|he|she|they|[a-z]+)\s+)?(?:really\s+|also\s+|still\s+|just\s+)?(?:need to|needs to|have to|has to|must|should|will|gotta|remember to|don'?t forget to|don'?t forget|make sure to|make sure|let'?s|todo|to-do)\s+/i;
const LABEL = /^(?:todo|to-do|action(?: item)?s?|task|ai|follow[- ]?up|next(?: step)?s?|reminder)\s*[:\-–]\s*/i;
const BULLET = /^\s*(?:[-*•–—>]+|\d{1,2}[.)]|\[[ xX]?\]|\([a-z0-9]\)|[a-z][.)])\s+/;

export function countWords(s: string) {
  return (s.match(/[\p{L}\p{N}'’-]+/gu) || []).length;
}

function titleCase(s: string) {
  return s.replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function extractDue(s: string): { due: string | null; rest: string } {
  for (const re of DUE_PATTERNS) {
    const m = s.match(re);
    if (m) {
      let rest = s.replace(m[0], " ");
      rest = rest.replace(/\s+(?:by|before|on|due|till|until)\s*(?=[,.;:!?]|$)/i, " ");
      let due = titleCase(m[0].toLowerCase().trim());
      if (/^(asap|urgent|urgently|right away|immediately)$/i.test(m[0])) due = "ASAP";
      if (/^eod$/i.test(m[0])) due = "Today";
      return { due, rest };
    }
  }
  return { due: null, rest: s };
}

function splitSegments(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Break long prose lines into sentences; keep bullets whole.
    if (!BULLET.test(line) && trimmed.length > 90) {
      out.push(...trimmed.split(/(?<=[.!?])\s+(?=[A-Z@])|;\s+/));
    } else out.push(trimmed);
  }
  return out;
}

export function parseRules(text: string): Candidate[] {
  const found: Candidate[] = [];
  const seen = new Set<string>();
  for (const raw of splitSegments(text)) {
    let s = raw;
    const hadBullet = BULLET.test(s);
    const checkbox = /^\s*(?:[-*]\s*)?\[[ xX]?\]/.test(s);
    s = s.replace(BULLET, "");
    const hadLabel = LABEL.test(s);
    s = s.replace(LABEL, "").trim();
    if (!s) continue;
    const words = countWords(s);
    // Headings: short lines ending with a colon, or ALL-CAPS banners.
    if (/:\s*$/.test(s) && words <= 6) continue;
    if (!/[a-z]/.test(s) && /[A-Z]/.test(s) && !hadLabel) continue;
    const marker = hadLabel || checkbox;
    const actionable = marker || ACTION.test(s) || (LOW.test(s) && ANY_VERB.test(s)) || STARTS_WITH_VERB.test(s) || (hadBullet && STARTS_WITH_VERB.test(s.replace(LEAD_IN, "")));
    if (!actionable) continue;
    if (words < 2 && !marker) continue;

    const urgent = URGENT.test(s);
    const low = LOW.test(s);
    const { due, rest } = extractDue(s);
    let title = rest.replace(LEAD_IN, "").replace(/\s{2,}/g, " ").replace(/^[,;:\-–\s]+|[,;:\-–\s.!]+$/g, "").trim();
    // "Ask Priya to..." style mid-sentence leads: remove leading "also".
    title = title.replace(/^(?:also|then|and)\s+/i, "");
    if (title.length < 3) continue;
    if (title.length > 120) title = title.slice(0, 117).trimEnd() + "…";
    title = title.charAt(0).toUpperCase() + title.slice(1);
    const key = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    const tags = TAGS.filter(([, re]) => re.test(title) || re.test(s)).map(([t]) => t).slice(0, 3);
    found.push({ title, due_hint: due, tags: tags.length ? tags : ["general"], urgent, low, marker });
  }
  return found.slice(0, 40);
}

export interface Scored extends Candidate {
  score: number;
  priority: 1 | 2 | 3;
}

export function scoreCandidate(c: Candidate): Scored {
  let score = 40;
  if (c.urgent) score += 30;
  if (c.low) score -= 25;
  if (c.marker) score += 5;
  const d = (c.due_hint || "").toLowerCase();
  if (d) {
    if (/asap|today|tonight/.test(d)) score += 35;
    else if (/tomorrow/.test(d)) score += 28;
    else if (/in (\d+|a|an|two|three) (hour|day)/.test(d)) score += 24;
    else if (/this week|end of week|by (mon|tue|wed|thu|fri|sat|sun)|before (mon|tue|wed|thu|fri|sat|sun)|this (mon|tue|wed|thu|fri|sat|sun)/.test(d)) score += 20;
    else if (/weekend/.test(d)) score += 15;
    else if (/next week|next (mon|tue|wed|thu|fri|sat|sun)/.test(d)) score += 8;
    else score += 10;
  }
  if (c.tags.includes("money")) score += 8;
  if (c.tags.includes("job")) score += 6;
  score = Math.max(0, Math.min(100, score));
  const priority: 1 | 2 | 3 = score >= 70 ? 1 : score >= 45 ? 2 : 3;
  return { ...c, score, priority };
}
