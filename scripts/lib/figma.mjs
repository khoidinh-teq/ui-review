// Reads designs through the local HTTP endpoint of "Figma UI MCP Bridge" (figma-ui-mcp).
// Going through the endpoint keeps large node trees out of the model's context.
import fs from "node:fs";
import path from "node:path";
import { writeJson } from "./config.mjs";

const READ_ONLY = new Set(["get_selection", "get_design", "get_page_nodes", "screenshot", "get_variables", "get_styles", "get_component_map"]);
const FIRST = Number(process.env.FIGMA_MCP_PORT || 38451);
const HELP = "Trong Figma Desktop: Plugins → Development → Figma UI MCP Bridge → Run";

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

async function call(operation, params = {}) {
  if (!READ_ONLY.has(operation)) throw new Error(`Thao tác ${operation} không được phép: agent chỉ đọc Figma`);
  const b = await findBridge();
  if (!b) throw new Error("Không thấy Figma UI MCP Bridge. Cần một phiên Claude đang bật MCP figma-ui-mcp.");
  if (!b.connected) throw new Error(`Plugin Figma chưa kết nối. ${HELP}`);
  const r = await fetch(`http://127.0.0.1:${b.port}/exec`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation, params }), signal: AbortSignal.timeout(120000),
  });
  const body = await r.json();
  if (!body.success) throw new Error(`Figma: ${body.error}`);
  return body.data;
}

/** Accepts "12:34", "12-34" or a figma.com link with ?node-id=. */
export function nodeIdOf(input) {
  const raw = /^https?:/.test(input) ? new URL(input).searchParams.get("node-id") : input;
  if (!raw) throw new Error("Link Figma không có node-id. Hãy chọn đúng frame rồi copy link.");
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

export async function fetchDesign(input, out) {
  const id = nodeIdOf(input);
  const data = await call("get_design", { id, depth: "full", detail: "full" });
  if (!data?.tree) throw new Error("Bridge không trả về cây design");
  writeJson(path.join(out, "design.json"), data);
  // A reference picture for comparison only. Asset export is never used.
  const img = await call("screenshot", { id, scale: 1 });
  // The bridge falls back to another frame when the node is not on the open page.
  if (img.nodeId !== id) throw new Error("Frame không nằm ở trang đang mở trong Figma. Hãy mở đúng trang rồi chạy lại.");
  fs.writeFileSync(path.join(out, "design.png"), Buffer.from(img.dataUrl.split(",")[1], "base64"));
  const { name, type, width, height } = data.tree;
  return { id, name, type, width, height, out };
}
