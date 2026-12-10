// D:\ad sense\Tech\qa-temporal.mjs
// Read-only browser QA for the Temporal Workflow Payload Viewer.
// Requires: npx playwright install (first time only)
// Usage: node qa-temporal.mjs http://localhost:5173

import { chromium } from "@playwright/test";

const BASE = process.argv[2] || "http://localhost:5173";
const TOOL = `${BASE}/tools/temporal-workflow-payload-viewer/`;
const GUIDE = `${BASE}/guides/temporal-workflow-payloads-explained/`;

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const validDoc = JSON.stringify({
  payloads: [{ metadata: { encoding: b64("json/plain") }, data: b64('{"orderId":"123"}') }],
});

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

const networkRequests = [];
page.on("request", (req) => {
  const u = req.url();
  if (!u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:")) {
    networkRequests.push(u);
  }
});

const consoleErrors = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});

// 1. Direct tool route loads
try {
  const resp = await page.goto(TOOL, { waitUntil: "networkidle" });
  record("1. Direct tool route loads", resp.status() === 200, `status ${resp.status()}`);
} catch (e) {
  record("1. Direct tool route loads", false, String(e));
}

// 2. Tool interface renders
try {
  await page.getByRole("heading", { name: "Temporal Payload JSON" }).waitFor({ timeout: 5000 });
  await page.getByLabel("Payload JSON").waitFor();
  await page.getByRole("button", { name: "Analyze" }).waitFor();
  record("2. Tool interface renders", true);
} catch (e) {
  record("2. Tool interface renders", false, String(e));
}

// Helper: run analyze with a document and return the rendered page text
async function analyzeWith(doc) {
  const ta = page.getByLabel("Payload JSON");
  await ta.fill(doc);
  await page.getByRole("button", { name: "Analyze" }).click();
  await page.waitForTimeout(200);
}

// 3. Valid json/plain
try {
  await analyzeWith(validDoc);
  await page.getByText("json/plain").first().waitFor({ timeout: 3000 });
  await page.getByText(/"orderId":"123"/).first().waitFor({ timeout: 3000 });
  record("3. Valid json/plain parses and displays", true);
} catch (e) {
  record("3. Valid json/plain parses and displays", false, String(e));
}

// 4. Multiple payloads
try {
  const multi = JSON.stringify({
    payloads: [
      { metadata: { encoding: b64("json/plain") }, data: b64('"a"') },
      { metadata: { encoding: b64("json/plain") }, data: b64('"b"') },
      { metadata: { encoding: b64("json/plain") }, data: b64('"c"') },
    ],
  });
  await analyzeWith(multi);
  await page.getByText(/"a"/).first().waitFor();
  await page.getByText(/"b"/).first().waitFor();
  await page.getByText(/"c"/).first().waitFor();
  record("4. Multiple payloads display", true);
} catch (e) {
  record("4. Multiple payloads display", false, String(e));
}

// 5. Binary not presented as UTF-8
try {
  const bin = JSON.stringify({
    payloads: [{ metadata: { encoding: b64("binary/plain") }, data: Buffer.from([0x00, 0xff]).toString("base64") }],
  });
  await analyzeWith(bin);
  await page.getByText("binary/plain").first().waitFor();
  // The Decoded UTF-8 cell should be "—"
  const dashCount = await page.locator('td').filter({ hasText: /^—$/ }).count();
  record("5. Binary payload not presented as UTF-8", dashCount > 0, `${dashCount} dash cells`);
} catch (e) {
  record("5. Binary payload not presented as UTF-8", false, String(e));
}

// 6. Unknown encoding identified
try {
  const unk = JSON.stringify({
    payloads: [{ metadata: { encoding: b64("application/x-custom") }, data: b64("hello") }],
  });
  await analyzeWith(unk);
  await page.getByText("application/x-custom").first().waitFor();
  record("6. Unknown encoding identified", true);
} catch (e) {
  record("6. Unknown encoding identified", false, String(e));
}

// 7. Invalid JSON error
try {
  await analyzeWith("not json");
  const alert = page.getByRole("alert");
  await alert.first().waitFor({ timeout: 3000 });
  const txt = await alert.first().textContent();
  record("7. Invalid JSON accessible error", /invalid json/i.test(txt || ""), txt || "");
} catch (e) {
  record("7. Invalid JSON accessible error", false, String(e));
}

// 8. Missing fields handled
try {
  await analyzeWith(JSON.stringify({ payloads: [{}] }));
  await page.getByRole("heading", { name: "Summary" }).waitFor();
  record("8. Missing fields handled safely", true);
} catch (e) {
  record("8. Missing fields handled safely", false, String(e));
}

// 9. Paste limit enforced
try {
  const huge = "a".repeat(8 * 1024 * 1024 + 100);
  await analyzeWith(huge);
  const alert = page.getByRole("alert");
  await alert.first().waitFor({ timeout: 5000 });
  const txt = await alert.first().textContent();
  record("9. Paste limit enforced", /paste limit/i.test(txt || ""), txt || "");
} catch (e) {
  record("9. Paste limit enforced", false, String(e));
}

// 10. File picker accepts valid JSON
try {
  const picker = page.getByLabel("Upload a JSON file");
  await picker.setInputFiles({ name: "payload.json", mimeType: "application/json", buffer: Buffer.from(validDoc) });
  await page.getByText("json/plain").first().waitFor({ timeout: 3000 });
  record("10. File picker accepts valid JSON", true);
} catch (e) {
  record("10. File picker accepts valid JSON", false, String(e));
}

// 11. Oversized and empty files rejected
try {
  const picker = page.getByLabel("Upload a JSON file");
  await picker.setInputFiles({ name: "empty.json", mimeType: "application/json", buffer: Buffer.alloc(0) });
  await page.getByRole("alert").first().waitFor({ timeout: 3000 });
  const emptyTxt = await page.getByRole("alert").first().textContent();
  const emptyOk = /empty/i.test(emptyTxt || "");
  // Oversized
  const big = Buffer.alloc(16 * 1024 * 1024 + 10, "x");
  await picker.setInputFiles({ name: "huge.json", mimeType: "application/json", buffer: big });
  await page.getByRole("alert").first().waitFor({ timeout: 5000 });
  const bigTxt = await page.getByRole("alert").first().textContent();
  const bigOk = /exceeds/i.test(bigTxt || "");
  record("11. Oversized and empty files rejected", emptyOk && bigOk, `empty=${emptyTxt} big=${bigTxt}`);
} catch (e) {
  record("11. Oversized and empty files rejected", false, String(e));
}

// 12. Drag-and-drop works
try {
  // Playwright can simulate drop by creating a DataTransfer via JS and dispatching.
  const dropOk = await page.evaluate(async (doc) => {
    const zone = document.querySelector('[aria-label="Drop a .json file here"]');
    if (!zone) return false;
    const file = new File([doc], "payload.json", { type: "application/json" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const ev = new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true });
    zone.dispatchEvent(ev);
    return true;
  }, validDoc);
  if (dropOk) {
    await page.getByText("json/plain").first().waitFor({ timeout: 3000 });
  }
  record("12. Drag-and-drop works", dropOk);
} catch (e) {
  record("12. Drag-and-drop works", false, String(e));
}

// 13. Copy functionality works (clipboard permission granted in context)
try {
  await analyzeWith(validDoc);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy report" }).click();
  await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  record("13. Copy functionality works", clip.includes("payloads"), clip.slice(0, 40));
} catch (e) {
  record("13. Copy functionality works", false, String(e));
}

// 14. Download works
try {
  await analyzeWith(validDoc);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 5000 }),
    page.getByRole("button", { name: "Download report" }).click(),
  ]);
  record("14. JSON export downloads", download.suggestedFilename().endsWith(".json"), download.suggestedFilename());
} catch (e) {
  record("14. JSON export downloads", false, String(e));
}

// 15. Clear resets
try {
  await analyzeWith(validDoc);
  await page.getByRole("button", { name: "Clear" }).click();
  const ta = page.getByLabel("Payload JSON");
  const val = await ta.inputValue();
  const empty = await page.getByText(/paste or upload a temporal payload json/i).count();
  record("15. Clear resets interface", val === "" && empty > 0);
} catch (e) {
  record("15. Clear resets interface", false, String(e));
}

// 16. Keyboard + focus
try {
  await page.goto(TOOL, { waitUntil: "networkidle" });
  await page.keyboard.press("Tab");
  const firstFocused = await page.evaluate(() => document.activeElement?.tagName);
  // Focus ring uses focus-visible; verify the class exists on the focused element
  const hasRing = await page.evaluate(() => {
    const el = document.activeElement;
    return !!el && el.className.includes("focus-visible:ring-2");
  });
  record("16. Keyboard nav and focus indicators", !!firstFocused && hasRing, `focused=${firstFocused}`);
} catch (e) {
  record("16. Keyboard nav and focus indicators", false, String(e));
}

// 17. Privacy statement visible
try {
  const privacy = await page.getByText(/entirely in your browser/i).count();
  record("17. Privacy statement visible", privacy > 0);
} catch (e) {
  record("17. Privacy statement visible", false, String(e));
}

// 18. No payload data transmitted (network check accumulated over the whole run)
const toolDataLeaks = networkRequests.filter((u) => {
  // Only flag requests whose URL contains payload-looking data
  return /payload|orderId|anNvbi9wbGFpbg/.test(u);
});
record("18. No payload data transmitted", toolDataLeaks.length === 0, toolDataLeaks.join(" | "));

// Guide route
try {
  const resp = await page.goto(GUIDE, { waitUntil: "networkidle" });
  const toolLink = await page.getByRole("link", { name: /Temporal Workflow Payload Viewer/i }).count();
  record("Guide: direct route loads", resp.status() === 200, `status ${resp.status()}`);
  record("Guide: links to tool", toolLink > 0);
  if (toolLink > 0) {
    await page.getByRole("link", { name: /Temporal Workflow Payload Viewer/i }).first().click();
    await page.waitForURL(/\/tools\/temporal-workflow-payload-viewer\//, { timeout: 5000 });
    record("Guide: link navigates to tool route", true);
  }
} catch (e) {
  record("Guide checks", false, String(e));
}

// 3. Public visibility — tool should NOT appear in /tools/ listing
try {
  await page.goto(`${BASE}/tools/`, { waitUntil: "networkidle" });
  const visible = await page.getByText(/Temporal Workflow Payload Viewer/i).count();
  record("Public: tool not listed while testing/private", visible === 0, `${visible} occurrences`);
} catch (e) {
  record("Public: tool not listed while testing/private", false, String(e));
}

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n==== Summary ====`);
console.log(`Passed: ${results.length - failed.length} / ${results.length}`);
if (failed.length) {
  console.log(`Failed:`);
  for (const f of failed) console.log(`  - ${f.name}  ${f.detail}`);
  process.exit(1);
}