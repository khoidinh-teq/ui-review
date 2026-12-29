// Drives agent-browser. Every call uses a session of its own, never the shared default one.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertLocal, writeJson } from "./config.mjs";
import { labels } from "./longtext.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const VERBS = new Set(["click", "dblclick", "hover", "focus", "fill", "type", "press", "wait", "scrollintoview", "scroll", "select", "check", "uncheck", "mouse"]);

/** "click .a .b" is a verb and a selector; fill, type and select also take a value after the selector.
 *  The selector ends at the first space outside brackets and quotes. Use ["fill", ".a .b", "text"] when it has spaces of its own. */
export function parseStep(step) {
  if (typeof step === "string" && step.trim().startsWith("[")) step = JSON.parse(step);
  const [verb, ...rest] = Array.isArray(step) ? step : step.trim().split(/\s+(.*)/s).filter(Boolean);
  if (!VERBS.has(verb)) throw new Error(`Unsupported step: ${verb}`);
  if (Array.isArray(step) || !rest.length) return [verb, ...rest];
  if (verb === "mouse") return [verb, ...rest[0].split(/\s+/)];
  if (!/^(fill|type|select)$/.test(verb)) return [verb, ...rest];
  const m = rest[0].match(/^((?:\[(?:"[^"]*"|'[^']*'|[^\]])*\]|\([^)]*\)|[^\s[(])+)\s+(.*)$/s);
  if (!m) throw new Error(`"${verb}" needs a selector and a value: ${step}`);
  return [verb, m[1], m[2]];
}

export function version() {
  try { return execFileSync("agent-browser", ["--version"], { encoding: "utf8" }).trim(); } catch { return null; }
}
/** Whether there is a Chrome that agent-browser can start. */
export function hasChrome() {
  const r = spawnSync("agent-browser", ["doctor", "--offline", "--quick", "--json"], { encoding: "utf8", timeout: 30000 });
  try { return JSON.parse(r.stdout).checks.some((c) => c.id === "chrome.installed" && c.status !== "fail"); } catch { return false; }
}
export function sessionName(root) {
  return execFileSync("agent-browser", ["session", "id", "--scope", "worktree", "--prefix", "ui-review"], { cwd: root, encoding: "utf8" }).trim();
}
function ab(flags, args, { input, allowFail } = {}) {
  const r = spawnSync("agent-browser", [...flags, "--json", ...args], { encoding: "utf8", input, maxBuffer: 1 << 28, timeout: 120000 });
  let body = null;
  try { body = JSON.parse(r.stdout); } catch { /* not JSON */ }
  if (!allowFail && (r.status !== 0 || body?.success === false))
    throw new Error(`agent-browser ${args[0]}: ${body?.error?.message || body?.error || r.stderr || r.stdout || r.error?.message}`);
  return body?.data ?? null;
}
const evaluate = (flags, js) => ab(flags, ["eval", "--stdin"], { input: js })?.result;

const SETTLE = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = document.createElement("style");
  st.textContent = "*,*::before,*::after{transition:none!important;caret-color:transparent!important}";
  document.head.append(st);
  if (__SCROLL__) {
    for (let i = 0, y = 0; i < 12 && y < document.documentElement.scrollHeight; i++, y += innerHeight) { scrollTo(0, y); await sleep(60); }
    scrollTo(0, 0);
  }
  let last = "", same = 0;
  for (let i = 0; i < 40 && same < 4; i++) {
    const now = document.body.innerText.length + ":" + document.querySelectorAll("*").length + ":" + document.documentElement.scrollHeight;
    same = now === last ? same + 1 : 0; last = now; await sleep(150);
  }
  await Promise.race([document.fonts.ready, sleep(3000)]);
  for (const a of document.getAnimations()) { try { a.effect.getComputedTiming().iterations === Infinity ? a.pause() : a.finish(); } catch {} }
  return same >= 4;
})()`;

const STRETCH = `(() => {
  let n = 0;
  for (const el of document.querySelectorAll(__SEL__)) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (w.currentNode.data.trim().length > 1) { const t = w.currentNode.data.trim(); w.currentNode.data = Array(Math.max(5, Math.ceil(80 / (t.length + 1)))).fill(t).join(" "); n++; }
  }
  return n;
})()`;

/** Opens a visible window so the person can sign in. State is kept by agent-browser, outside the repo. */
export function login(root, url) {
  assertLocal(url);
  const s = sessionName(root);
  ab(["--session", s, "--restore", "--headed"], ["open", url]);
  return { session: s, next: "Sign in in the window that just opened, then run: login --done" };
}
export function loginDone(root) {
  const s = sessionName(root);
  ab(["--session", s, "--restore"], ["close"]);
  return { session: s, saved: true };
}

const page = (file, slot, options) => fs.readFileSync(path.join(here, file), "utf8").replace(slot, () => JSON.stringify(options)).trim().replace(/^(\/\/.*\n)+/, "").replace(/;$/, "");
const textScript = (options) => page("text-page.js", "__TEXT__", options);
/** Measures the page and checks its text, as one expression. */
export const measureScript = (options) => `(() => { const dom = ${page("measure-page.js", "__OPTIONS__", options)}; if (!dom.error) dom.problems.push(...${textScript({ mode: "now", root: options.root })}.problems); return dom; })()`;

/** Lengthens the texts that come from data, one at a time, and takes one picture of those that break the layout. */
function tryLongText(flags, root, o) {
  const got = evaluate(flags, textScript({ mode: "find", root: o.root }));
  if (!got || got.error) throw new Error(got?.error || "the page gave no result");
  const isLabel = labels(root), found = [], fixed = [];
  for (const f of got.found) (isLabel(f.text) ? fixed : found).push(f);
  if (found.length) try {
    const boxes = evaluate(flags, textScript({ mode: "show", root: o.root, show: found.map((f) => f.i) }));
    for (const f of found) f.box = boxes.find((x) => x.i === f.i)?.box || null;
    const shot = path.resolve(o.out, "long-text.png");
    ab(flags, o.root ? ["screenshot", o.root, shot] : ["screenshot", "--full", shot]);
  } finally { evaluate(flags, textScript({ mode: "restore" })); }
  return { tested: got.tested, skipped: got.skipped, labels: fixed.map((f) => f.text), found: found.map(({ i, ...f }) => f) };
}

// Without the query string, which can hold ids or tokens.
const place = (url, from) => { const u = new URL(url); return (u.origin === new URL(from).origin ? "" : u.origin) + (u.pathname.replace(/\/$/, "") || "/"); };
const MOVED = "You may need to sign in again, or reconnect an account this page depends on.";

/** One screen, one width, one state: open, act, measure, screenshot. */
export function capture(root, o) {
  assertLocal(o.url);
  if (o.attach && o.mock?.length) throw new Error("--mock cannot be used with --attach");
  const steps = (o.steps || []).map(parseStep); // a mistake here should stop before the browser opens
  const base = sessionName(root);
  // One browser per output folder, so several captures can run at the same time.
  // --attach reuses a session already connected to the person's own browser; it is never closed here.
  const session = o.attach || `${base}-${crypto.createHash("sha1").update(path.resolve(o.out)).digest("hex").slice(0, 6)}`;
  fs.mkdirSync(o.out, { recursive: true });
  const flags = o.attach ? ["--session", session] : ["--session", session, "--restore", base, "--restore-save", "never"];
  const launch = [...flags];
  let tmp;
  if (o.mock?.length) {
    tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-")), "mock.js");
    fs.writeFileSync(tmp, fs.readFileSync(path.join(here, "mock-page.js"), "utf8").replace("__RULES__", () => JSON.stringify(o.mock)));
    launch.push("--init-script", tmp);
  }
  const warnings = [], asked = place(o.url, o.url);
  let opened = false;
  try {
    if (!o.attach) {
      ab(["--session", session], ["close"], { allowFail: true });
      ab(launch, ["open"]);
    }
    ab(flags, ["set", "viewport", String(o.width), String(o.height || 900), "1"]);
    ab(flags, ["set", "media", o.dark ? "dark" : "light", "reduced-motion"]);
    ab(flags, ["open", o.url]);
    opened = true;
    // A tab in the background does not paint, so the page would stay blank: bring this one to the front.
    if (o.attach) {
      const id = ab(flags, ["tab", "list"])?.tabs?.find((t) => t.active)?.tabId;
      if (id) ab(flags, ["tab", id]);
    }
    if (!evaluate(flags, SETTLE.replace("__SCROLL__", "true"))) warnings.push("The page was still changing after 6 seconds, so measurements may be wrong.");
    for (const step of steps) ab(flags, step);
    if (steps.length) evaluate(flags, SETTLE.replace("__SCROLL__", "false"));
    if (o.stretch) {
      const n = evaluate(flags, STRETCH.replace("__SEL__", () => JSON.stringify(o.stretch)));
      if (!n) warnings.push(`No text to lengthen in ${o.stretch}.`);
    }
    const dom = evaluate(flags, measureScript({ root: o.root, matches: o.matches, column: o.column, fresh: o.fresh }));
    if (!dom || dom.error) throw new Error(dom?.error || "Could not measure the page");
    if (place(dom.url, o.url) !== asked) warnings.push(`The page redirected from ${asked} to ${place(dom.url, o.url)}. ${MOVED}`);
    if (o.mock?.length && !dom.mockHits) warnings.push("No request matched the mock, so this state was NOT checked (the data may be fetched on the server).");
    if (dom.truncated) warnings.push("The page has too many elements, so only the first part was measured. Use --root.");
    if (dom.unmatchedSelectors.length) warnings.push(`Manual selectors no longer match for nodes: ${dom.unmatchedSelectors.join(", ")}`);
    const shot = path.resolve(o.out, "actual.png");
    ab(flags, o.root ? ["screenshot", o.root, shot] : ["screenshot", "--full", shot]);
    let diff = null;
    if (o.baseline && fs.existsSync(o.baseline)) {
      const args = ["diff", "screenshot", "--baseline", path.resolve(o.baseline), "--output", path.resolve(o.out, "diff.png")];
      diff = ab(flags, [...args, ...(o.root ? ["--selector", o.root] : ["--full"])], { allowFail: true });
    }
    fs.rmSync(path.resolve(o.out, "long-text.png"), { force: true });
    if (o.longText) try { dom.longText = tryLongText(flags, root, o); } catch (e) { warnings.push(`Long text could not be tried: ${e.message}`); }
    dom.state = o.state || "default";
    dom.warnings = warnings;
    writeJson(path.join(o.out, "dom.json"), dom);
    return { state: dom.state, elements: dom.nodes.length, problems: dom.problems, warnings, diff, out: o.out };
  } catch (e) {
    // A step or selector that fails after a redirect says nothing about the real cause, so name the redirect.
    let now = null;
    if (opened) try { now = place(evaluate(flags, "location.href"), o.url); } catch { /* keep the original error */ }
    if (now && now !== asked) throw new Error(`The page redirected from ${asked} to ${now}, so it could not be measured. ${MOVED} (${e.message})`);
    throw e;
  } finally {
    if (!o.attach) ab(["--session", session], ["close"], { allowFail: true });
    if (tmp) fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  }
}

const DRAW = `(async () => {
  const out = [];
  for (const job of __JOBS__) {
    const img = new Image();
    img.src = "data:image/png;base64," + job.png;
    await img.decode();
    for (const c of job.cuts) {
      const zoom = c.area.w <= 500 ? 2 : 1, cv = document.createElement("canvas"), g = cv.getContext("2d");
      cv.width = c.area.w * zoom; cv.height = c.area.h * zoom;
      g.scale(zoom, zoom);
      g.drawImage(img, c.area.x, c.area.y, c.area.w, c.area.h, 0, 0, c.area.w, c.area.h);
      g.strokeStyle = "#ff0033"; g.lineWidth = 1.5;
      if (c.dashed) g.setLineDash([5, 4]);
      const edge = (v, max) => Math.min(Math.max(v, 1), max - 1);
      const x = edge(c.box.x - c.area.x - 3, c.area.w), y = edge(c.box.y - c.area.y - 3, c.area.h);
      g.strokeRect(x, y, edge(c.box.x + c.box.w - c.area.x + 3, c.area.w) - x, edge(c.box.y + c.box.h - c.area.y + 3, c.area.h) - y);
      out.push({ side: job.side, key: c.key, data: cv.toDataURL("image/png") });
    }
  }
  return out;
})()`;
/** Draws in an empty page of a browser of its own, so nothing of the reviewed page is involved. */
export function draw(root, jobs) {
  const flags = ["--session", `${sessionName(root)}-draw`];
  try {
    ab(flags, ["open", "about:blank"]);
    const got = evaluate(flags, DRAW.replace("__JOBS__", () => JSON.stringify(jobs)));
    if (!Array.isArray(got)) throw new Error("the browser returned no pictures");
    return got;
  } finally { ab(flags, ["close"], { allowFail: true }); }
}
