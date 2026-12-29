// Runs the HTTP part of figma-ui-mcp, which the Figma plugin connects to. Started by figma.mjs when a review
// needs it, in the background, and stops by itself when nobody has used it for a while.
import { pathToFileURL } from "node:url";
import path from "node:path";

const [dir, port, idle = 30 * 60_000] = process.argv.slice(2);
process.env.FIGMA_MCP_PORT = port;
const { BridgeServer } = await import(pathToFileURL(path.join(dir, "server", "bridge-server.js")).href);
const bridge = await new BridgeServer().start();
// The Figma plugin may only talk to the first port, so a bridge on another one is of no use.
if (bridge.port !== Number(port)) process.exit(1);
let ops = 0, used = Date.now();
setInterval(() => {
  if (bridge.stats.ops !== ops || bridge.pendingCount) { ops = bridge.stats.ops; used = Date.now(); }
  if (Date.now() - used > Number(idle)) process.exit(0);
}, Math.min(30_000, Number(idle) / 4));
