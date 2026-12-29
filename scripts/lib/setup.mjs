// Checks what a review needs, and installs what can be installed without the person.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as browser from "./browser.mjs";
import * as figma from "./figma.mjs";

// Tested versions. A version that is already installed is left alone.
const AGENT_BROWSER = "0.45.1", BRIDGE = "2.5.30";
export const NODE = 22;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 10 * 60_000, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`"${[cmd, ...args].join(" ")}" failed: ${(r.stderr || r.stdout || r.error?.message || "").trim().split("\n").slice(-4).join(" ")}`);
}
const manifest = () => path.join(figma.bridgeDir(), "plugin", "manifest.json");

export async function check() {
  const v = browser.version(), installed = fs.existsSync(manifest()), bridge = await figma.ensureBridge();
  const chrome = v ? browser.hasChrome() : false;
  return [
    { name: "Node", ok: Number(process.versions.node.split(".")[0]) >= NODE, detail: process.version, by: "you", fix: `Install Node ${NODE} or later from https://nodejs.org` },
    { name: "agent-browser", ok: !!v, detail: v || "not installed", by: "setup" },
    { name: "Browser", ok: chrome, detail: chrome ? "found" : "no Chrome found", by: "setup" },
    { name: "Figma bridge", ok: !!bridge, detail: bridge ? `port ${bridge.port}` : installed ? "installed, but it did not start" : "not installed", by: "setup" },
    { name: "Figma plugin", ok: !!bridge?.connected, detail: bridge?.connected ? bridge.sessions.map((x) => x.fileName).filter((n) => n && n !== "unknown").join(", ") || "connected" : "not running", by: "you", fix: figmaSteps(installed) },
  ].map(({ fix, by, ...c }) => (c.ok ? c : { ...c, by, fix: by === "setup" ? "Run: setup" : fix }));
}

const figmaSteps = (installed) => [
  ...(installed ? [`First time only: in Figma Desktop, open any file, choose Plugins → Development → Import plugin from manifest..., and select ${manifest()} (on a Mac, press Cmd+Shift+G in the file window and paste the path)`] : []),
  "In Figma Desktop, open the page that contains the frame, choose Plugins → Development → Figma UI MCP Bridge, and keep its window open",
];

/** Installs only what is missing. */
export async function setup() {
  const did = [];
  if (!browser.version()) {
    run("npm", ["install", "-g", `agent-browser@${AGENT_BROWSER}`]);
    did.push(`agent-browser ${AGENT_BROWSER}`);
  }
  if (!browser.hasChrome()) {
    run("agent-browser", ["install"]);
    did.push("Chrome for Testing");
  }
  // Also installed next to a bridge that is already running: it holds the plugin for Figma, and that bridge may stop.
  if (!fs.existsSync(manifest())) {
    fs.mkdirSync(figma.home(), { recursive: true });
    run("npm", ["install", "--prefix", figma.home(), "--ignore-scripts", "--no-audit", "--no-fund", `figma-ui-mcp@${BRIDGE}`]);
    did.push(`figma-ui-mcp ${BRIDGE} in ${figma.home()}`);
  }
  return did;
}
