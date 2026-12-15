// Dev helper: drives the running app with headless Chrome and saves screenshots.
import { chromium } from "playwright";
const [,, base, out, mode] = process.argv;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
await page.screenshot({ path: out + "/initial-desktop.png", fullPage: true });
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true });
const mp = await m.newPage();
await mp.goto(base, { waitUntil: "networkidle" });
await mp.waitForTimeout(2500);
await mp.screenshot({ path: out + "/initial-mobile.png", fullPage: true });
await browser.close();
