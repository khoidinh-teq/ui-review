// Reads designs through the local HTTP endpoint of "Figma UI MCP Bridge" (figma-ui-mcp).
// Going through the endpoint keeps large node trees out of the model's context.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeJson } from "./config.mjs";

const READ_ONLY = new Set(["get_selection", "get_page_nodes", "screenshot", "get_variables", "get_styles", "get_component_map", "get_node_detail"]);
const FIRST = Number(process.env.FIGMA_MCP_PORT || 38451);
const HELP = "In Figma Desktop: Plugins → Development → Figma UI MCP Bridge → Run";

export async function findBridge() {
  let running = null;
  for (let port = FIRST; port < FIRST + 10; port++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(800) });
      const h = await r.json();
      if (!("pluginConnected" in h)) continue;
      const found = { port, connected: h.pluginConnected, sessions: h.sessions || [] };
      if (found.connected) return found;
      running ||= found;
    } catch { /* nothing on this port */ }
  }
  return running;
}

export const home = () => process.env.UI_REVIEW_HOME || path.join(os.homedir(), ".ui-review");
export const bridgeDir = () => path.join(home(), "node_modules", "figma-ui-mcp");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isFree = (port) => new Promise((done) => {
  const s = net.createServer().once("error", () => done(false)).once("listening", () => s.close(() => done(true)));
  s.listen(port, "127.0.0.1");
});

/** The running bridge, or one started now if it is installed. Waits a moment for the Figma plugin to connect. */
export async function ensureBridge(wait = 12000) {
  const found = await findBridge();
  // The Figma plugin only connects to the first port, so a bridge on another one cannot replace this.
  if (found?.connected || found?.port === FIRST || !fs.existsSync(bridgeDir()) || !(await isFree(FIRST))) return found;
  spawn(process.execPath, [fileURLToPath(new URL("./bridge.mjs", import.meta.url)), bridgeDir(), String(FIRST)], { detached: true, stdio: "ignore" }).unref();
  let now = found;
  for (const end = Date.now() + wait; Date.now() < end && !now?.connected;) { await sleep(400); now = await findBridge(); }
  return now;
}

async function call(operation, params = {}, wait = 120000) {
  if (!READ_ONLY.has(operation)) throw new Error(`Operation ${operation} is not allowed: Figma is read-only here`);
  const b = await ensureBridge();
  if (!b) throw new Error("The Figma bridge is not installed. Run: setup");
  if (!b.connected) throw new Error(`The Figma plugin is not connected. ${HELP}`);
  const r = await fetch(`http://127.0.0.1:${b.port}/exec`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, params }), signal: AbortSignal.timeout(wait),
  });
  const body = await r.json();
  if (/timed out/.test(body.error)) throw new Error(`Figma did not answer in time (${operation}). Bring the Figma window to the front, check that the plugin window is still open, and try again.`);
  if (!body.success) throw new Error(`Figma: ${body.error}`);
  return body.data;
}

/** Accepts "12:34", "12-34" or a figma.com link with ?node-id=. */
export function nodeIdOf(input) {
  const raw = /^https?:/.test(input) ? new URL(input).searchParams.get("node-id") : input;
  if (!raw) throw new Error("The Figma link has no node-id. Select the frame, then copy its link.");
  return raw.includes(":") ? raw : raw.replace(/-/g, ":");
}

export async function listFrames() {
  const [page, selection] = await Promise.all([
    call("get_page_nodes"),
    call("get_selection", { depth: 1, detail: "minimal" }).catch(() => null),
  ]);
  const slim = (n) => n && { id: n.id, name: n.name, type: n.type, width: n.width, height: n.height };
  return { page: page.page, selection: (selection?.nodes || []).map(slim), frames: (page.nodes || []).map(slim) };
}

/** Adds the color of each shared style, because the color stored on a layer can be outdated. One lookup per style. */
export async function addStyleColors(tree) {
  const uses = new Map();
  const walk = (n) => {
    if (n.fillStyleId && n.fill && !n.fills) (uses.get(n.fillStyleId) || uses.set(n.fillStyleId, []).get(n.fillStyleId)).push(n);
    n.children?.forEach(walk);
  };
  walk(tree);
  let failed = 0;
  await Promise.all([...uses.values()].map(async (nodes) => {
    try {
      const hex = (await call("get_node_detail", { id: nodes[0].id }, 45000))?.fillStyle?.hex;
      if (hex) for (const n of nodes) n.fillStyleColor = hex;
    } catch { failed++; }
  }));
  if (failed) tree.stylesUnread = failed;
}

export async function fetchDesign(input, out) {
  const id = nodeIdOf(input);
  // get_selection with an id reads the same tree as get_design, but does not also export icons as SVG.
  // That export can hang while Figma is in the background, and then the whole request times out.
  const tree = (await call("get_selection", { id, depth: "full", detail: "full" }))?.nodes?.[0];
  if (!tree) throw new Error("The frame is not in the file that is open in Figma. Open the right file and run this again.");
  const data = { tree };
  await addStyleColors(data.tree);
  writeJson(path.join(out, "design.json"), data);
  // A reference picture for comparison only. Asset export is never used.
  const img = await call("screenshot", { id, scale: 1 });
  // The bridge falls back to another frame when the node is not on the open page.
  if (img.nodeId !== id) throw new Error("The frame is not on the page that is open in Figma. Open the right page and run this again.");
  fs.writeFileSync(path.join(out, "design.png"), Buffer.from(img.dataUrl.split(",")[1], "base64"));
  const { name, type, width, height } = data.tree;
  return { id, name, type, width, height, out };
}
