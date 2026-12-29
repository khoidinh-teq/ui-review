// Runs the bundled read-only bridge in the background. Started by figma.mjs, stops by itself when unused.
import { BridgeServer } from "../vendor/figma-ui-mcp/server/bridge-server.js";

const IDLE_MS = Number(process.env.UI_REVIEW_BRIDGE_IDLE_MS || 600_000);
const bridge = new BridgeServer();
const stop = () => { bridge.stop(); process.exit(0); };
try { await bridge.start(); } catch { process.exit(1); } // port taken, possibly by a bridge started a moment earlier
bridge.onShutdown = () => setTimeout(stop, 50);
setInterval(() => { if (!bridge.pendingCount && Date.now() - bridge.lastExecAt > IDLE_MS) stop(); }, Math.min(IDLE_MS, 15_000));
process.on("SIGTERM", stop);
