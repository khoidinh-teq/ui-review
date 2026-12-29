// Reads designs through the local HTTP endpoint of "Figma UI MCP Bridge" (figma-ui-mcp).
// Going through the endpoint keeps large node trees out of the model's context.
import fs from "node:fs";
import path from "node:path";
import { writeJson } from "./config.mjs";

const READ_ONLY = new Set(["get_selection", "get_design", "get_page_nodes", "screenshot", "get_variables", "get_styles", "get_component_map", "get_node_detail"]);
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

async function call(operation, params = {}, wait = 120000) {
  if (!READ_ONLY.has(operation)) throw new Error(`Operation ${operation} is not allowed: Figma is read-only here`);
  const b = await findBridge();
  if (!b) throw new Error("Figma UI MCP Bridge not found. A Claude session with the figma-ui-mcp MCP server must be running.");
  if (!b.connected) throw new Error(`The Figma plugin is not connected. ${HELP}`);
  const r = await fetch(`http://127.0.0.1:${b.port}/exec`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, params }), signal: AbortSignal.timeout(wait),
  });
  const body = await r.json();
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
      const hex = (await call("get_node_detail", { id: nodes[0].id }, 15000))?.fillStyle?.hex;
      if (hex) for (const n of nodes) n.fillStyleColor = hex;
    } catch { failed++; }
  }));
  if (failed) tree.stylesUnread = failed;
}

export async function fetchDesign(input, out) {
  const id = nodeIdOf(input);
  const data = await call("get_design", { id, depth: "full", detail: "full" });
  if (!data?.tree) throw new Error("The bridge returned no design tree");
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
