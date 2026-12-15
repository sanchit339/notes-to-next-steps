import dns from "node:dns/promises";
import net from "node:net";
import { StepError } from "./llm";

export const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 4000);
const MAX_BYTES = 500_000;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Only the app's own /api/demo/* pages may live on a private/loopback address. */
function isOwnDemo(u: URL, ownHost: string | undefined) {
  return !!ownHost && u.pathname.startsWith("/api/demo/") && u.host.toLowerCase() === ownHost.toLowerCase();
}

async function guard(u: URL, ownHost: string | undefined) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new StepError("url_scheme", "Only http(s) links can be fetched", false);
  if (isOwnDemo(u, ownHost)) return;
  if (u.port && u.port !== "80" && u.port !== "443") throw new StepError("url_port", "Only the default web ports are allowed", false);
  if (net.isIP(u.hostname)) {
    if (isPrivateIp(u.hostname)) throw new StepError("url_private", "Private network addresses are blocked", false);
    return;
  }
  let addrs;
  try {
    addrs = await dns.lookup(u.hostname, { all: true });
  } catch {
    throw new StepError("url_dns", "Could not find that website (DNS lookup failed)");
  }
  if (addrs.some((a) => isPrivateIp(a.address))) throw new StepError("url_private", "Private network addresses are blocked", false);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n");
}

export interface Fetched { text: string; status: number; bytes: number; contentType: string; finalUrl: string }

/** One real HTTP attempt. Throws StepError with retryable=true for timeouts / network / 5xx / 429. */
export async function fetchOnce(rawUrl: string, ownHost: string | undefined, timeoutMs = FETCH_TIMEOUT_MS): Promise<Fetched> {
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new StepError("url_invalid", "That is not a valid URL", false); }
  const deadline = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop < 4; hop++) {
    await guard(url, ownHost);
    let res: Response;
    try {
      res = await fetch(url, { redirect: "manual", signal: deadline, headers: { "user-agent": "NotesToNextSteps/1.0 (+task extractor)", accept: "text/html,text/plain,text/markdown" } });
    } catch (e: any) {
      if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new StepError("url_timeout", "No answer from " + url.host + " within " + timeoutMs + " ms");
      throw new StepError("url_network", "Could not connect to " + url.host + " (" + (e?.cause?.code || e?.message || "network error") + ")");
    }
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok) throw new StepError("url_http_" + res.status, url.host + " answered HTTP " + res.status + (res.status === 404 ? " (page not found)" : ""), res.status >= 500 || res.status === 429);
    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (contentType && !/^text\//.test(contentType) && !/xhtml|markdown/.test(contentType)) throw new StepError("url_type", "That link is " + contentType + ", not a text or web page", false);
    let raw: string;
    try {
      const buf = new Uint8Array(await res.arrayBuffer());
      raw = new TextDecoder().decode(buf.length > MAX_BYTES ? buf.slice(0, MAX_BYTES) : buf);
      const text = /html/.test(contentType) || /^\s*<(!doctype|html)/i.test(raw) ? htmlToText(raw) : raw;
      return { text: text.trim(), status: res.status, bytes: buf.length, contentType: contentType || "text/plain", finalUrl: url.toString() };
    } catch (e: any) {
      if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new StepError("url_timeout", "Download from " + url.host + " timed out after " + timeoutMs + " ms");
      throw new StepError("url_read", "Could not read the page body");
    }
  }
  throw new StepError("url_redirects", "Too many redirects", false);
}
