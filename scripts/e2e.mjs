// Dev helper: real end-to-end run through the UI with headless Chrome. Usage: node scripts/e2e.mjs <baseUrl> <outDir>
import { chromium } from "playwright";
const [,, base, out] = process.argv;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const desk = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await desk.newPage();
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
await page.goto(base, { waitUntil: "networkidle" });
const run = async (p) => { await p.getByRole("button", { name: /Turn into tasks/ }).click(); await p.getByRole("button", { name: /Turn into tasks/ }).waitFor({ timeout: 60000 }); await p.waitForTimeout(500); };

// Run 1: job-hunt sample
await page.getByRole("button", { name: "Job-hunt brain dump" }).click();
await run(page);
await page.screenshot({ path: out + "/desktop-run1-jobs.png", fullPage: true });

// Run 2: meeting notes + flaky link (fetch retry)
await page.getByRole("button", { name: "Meeting notes" }).click();
await page.locator("summary", { hasText: "Failure drills" }).click();
await page.getByRole("button", { name: "Flaky link (retry works)" }).click();
await run(page);
await page.screenshot({ path: out + "/desktop-run2-meeting-flaky-link.png", fullPage: true });

// Replay in progress
await page.getByRole("button", { name: "2x" }).click();
await page.getByRole("button", { name: /Replay last run/ }).click();
await page.waitForTimeout(2200);
await page.screenshot({ path: out + "/desktop-replay-midway.png", fullPage: true });
await page.getByRole("button", { name: "Stop" }).click().catch(() => {});

// Inspect a step
await page.locator("ol button", { hasText: "Fetch URL" }).first().click();
await page.waitForTimeout(600);
await page.screenshot({ path: out + "/desktop-step-inspector.png" });
await page.keyboard.press("Escape");

// Failure: LLM outage drill
await page.getByRole("button", { name: "Job-hunt brain dump" }).click();
await page.getByRole("button", { name: "Reset drills" }).click();
await page.getByRole("button", { name: "LLM outage" }).click();
await run(page);
await page.screenshot({ path: out + "/desktop-failure-llm-outage.png", fullPage: true });

// Failure: garbage input
await page.getByRole("button", { name: "Garbage text" }).click();
await run(page);
await page.screenshot({ path: out + "/desktop-failure-garbage.png", fullPage: true });

// History tab
await page.getByRole("tab", { name: /Run history/ }).click();
await page.waitForTimeout(500);
await page.screenshot({ path: out + "/desktop-history.png", fullPage: true });

// Cover: fresh workspace so the run is clean; a flaky link makes the fetch step retry for real
const cover = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1.5 });
await cover.addInitScript(() => localStorage.setItem("nns:workspace", "cover"));
const cp = await cover.newPage();
await cp.goto(base, { waitUntil: "networkidle" });
await cp.getByRole("button", { name: "Job-hunt brain dump" }).click();
await cp.locator("summary", { hasText: "Failure drills" }).click();
await cp.getByRole("button", { name: "Flaky link (retry works)" }).click();
await run(cp);
await cp.goto(base + "/?cover=1", { waitUntil: "networkidle" });
await cp.waitForTimeout(1500);
await cp.screenshot({ path: out + "/../cover.png" });

// Draft survives a wiped browser (restored from the server)
const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const fp = await fresh.newPage();
await fp.goto(base, { waitUntil: "networkidle" });
await fp.waitForTimeout(1200);
console.log("restored draft chars from server:", (await fp.getByLabel("Messy notes").inputValue()).length);

// Mobile
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mp = await mob.newPage();
await mp.goto(base, { waitUntil: "networkidle" });
await mp.waitForTimeout(800);
await mp.getByRole("button", { name: "To-do mess" }).click();
await run(mp);
await mp.waitForTimeout(5000);
await mp.screenshot({ path: out + "/mobile-run.png", fullPage: true });
await mp.locator("#how-it-works [data-slot=card]").first().screenshot({ path: out + "/mobile-diagram.png" });
console.log("done");
await browser.close();
