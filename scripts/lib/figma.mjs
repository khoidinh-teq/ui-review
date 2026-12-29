// Reads designs through the local HTTP endpoint of "Figma UI MCP Bridge" (vendor/figma-ui-mcp).
// Going through the endpoint keeps large node trees out of the model's context.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeJson } from "./config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const READ_ONLY = new Set(["get_selection", "get_design", "get_page_nodes", "screenshot"]);
const FIRST = Number(process.env.FIGMA_MCP_PORT || 38451);
export const MANIFEST = path.resolve(here, "../../vendor/figma-ui-mcp/plugin/manifest.json");
export const HELP = `Trong Figma Desktop, mở file design rồi chạy Plugins → Development → Figma UI MCP Bridge. Chưa có trong danh sách thì chọn Import plugin from manifest... và trỏ tới ${MANIFEST}`;

export async function findBridge() {
  let running = null;
  for (let port = FIRST; port < FIRST + 10; port++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(800) });
      const h = await r.json();
      if (!("pluginConnected" in h)) continue;
      const found = { port, connected: h.pluginConnected, sessions: h.sessions || [], readOnly: !!h.readOnly };
      if (found.connected) return found;
      running ||= found;
    } catch { /* nothing on this port */ }
  }
  return running;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Uses a bridge that is already running, else starts the bundled read-only one and gives the plugin time to connect. */
export async function ensureBridge() {
  let b = await findBridge();
  if (!b) {
    spawn(process.execPath, [path.resolve(here, "../bridge.mjs")], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 25 && !b; i++) { await wait(200); b = await findBridge(); }
    if (!b) throw new Error(`Không mở được cầu nối Figma: cổng ${FIRST} đang bị chương trình khác dùng.`);
    for (let i = 0; i < 16 && !b.connected; i++) { await wait(500); b = (await findBridge()) || b; }
  }
  return b;
}
export async function stopBridge() {
  const b = await findBridge();
  if (!b?.readOnly) return { stopped: false, detail: b ? "Cầu nối đang chạy không phải của ui-review nên giữ nguyên" : "Không có cầu nối nào đang chạy" };
  await fetch(`http://127.0.0.1:${b.port}/shutdown`, { method: "POST" });
  return { stopped: true };
}

async function call(operation, params = {}) {
  if (!READ_ONLY.has(operation)) throw new Error(`Thao tác ${operation} không được phép: agent chỉ đọc Figma`);
  const b = await ensureBridge();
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
