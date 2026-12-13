// Captures screenshots with the CONSUMING project's Playwright (resolved from its
// package.json, so the plugin ships no dependencies of its own).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const [baseUrl, defaultOut, ...args] = process.argv.slice(2);
const require = createRequire(path.join(process.cwd(), "package.json"));
let chromium;
try {
  ({ chromium } = require("@playwright/test"));
} catch {
  ({ chromium } = require("playwright"));
}

const paths = [];
const schemes = new Set();
const widths = new Set();
let fullPage = false;
let outDir = defaultOut;
let waitMs = 600;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--dark") schemes.add("dark");
  else if (a === "--light") schemes.add("light");
  else if (a === "--phone") widths.add("phone");
  else if (a === "--desktop") widths.add("desktop");
  else if (a === "--full") fullPage = true;
  else if (a === "--out") outDir = args[++i];
  else if (a === "--wait") waitMs = Number(args[++i]);
  else if (a.startsWith("/")) paths.push(a);
  else {
    console.error(`shot: unknown argument ${a} (paths must start with /)`);
    process.exit(2);
  }
}
if (paths.length === 0) {
  console.error("shot: give at least one path, e.g. shot.sh /book/acme --phone");
  process.exit(2);
}
if (schemes.size === 0) ["light", "dark"].forEach((s) => schemes.add(s));
if (widths.size === 0) ["desktop", "phone"].forEach((w) => widths.add(w));
const viewports = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
let problems = 0;
try {
  for (const scheme of schemes) {
    for (const width of widths) {
      const context = await browser.newContext({
        colorScheme: scheme,
        viewport: viewports[width],
        isMobile: width === "phone",
        hasTouch: width === "phone",
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      for (const p of paths) {
        const issues = [];
        page.removeAllListeners();
        page.on("console", (m) => m.type() === "error" && issues.push(`console: ${m.text().slice(0, 200)}`));
        page.on("pageerror", (e) => issues.push(`pageerror: ${e.message.slice(0, 200)}`));
        page.on("response", (r) => r.status() >= 500 && issues.push(`HTTP ${r.status()} ${r.url()}`));
        const response = await page.goto(baseUrl + p, { waitUntil: "networkidle" });
        await page.waitForTimeout(waitMs);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (overflow > 0) issues.push(`horizontal overflow: ${overflow}px`);
        const slug = p.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
        const file = path.join(outDir, `${slug}-${scheme}-${width}.png`);
        await page.screenshot({ path: file, fullPage });
        problems += issues.length;
        console.log(`${file}  (HTTP ${response?.status() ?? "?"})`);
        for (const issue of issues) console.log(`  ! ${issue}`);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
process.exit(problems ? 1 : 0);
