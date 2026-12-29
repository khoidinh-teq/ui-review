// Uses a stand-in for figma-ui-mcp, so neither Figma nor the network is needed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../scripts/ui-review.mjs", import.meta.url));
const SERVER = `import http from "node:http"; import fs from "node:fs";
export class BridgeServer {
  stats = { ops: 0 }; pendingCount = 0; port = Number(process.env.FIGMA_MCP_PORT);
  start() {
    fs.writeFileSync(process.env.UI_REVIEW_HOME + "/pid", String(process.pid));
    const from = Date.now(), png = "data:image/png;base64," + Buffer.from("png").toString("base64");
    const reply = ({ operation, params }) => {
      this.stats.ops++;
      if (params.id === "9:9") return operation === "get_selection" ? { data: { nodes: [] } } : {};
      if (params.id === "8:8") return { error: "Operation timed out after 60000ms" };
      if (operation === "get_selection") return { data: { nodes: [{ id: params.id, name: "home", type: "FRAME", width: 400, height: 300, children: [] }] } };
      if (operation === "screenshot") return { data: { nodeId: params.id, dataUrl: png } };
      return { error: "unexpected " + operation };
    };
    return new Promise((ok) => http.createServer((q, s) => {
      if (q.url === "/health") return s.end(JSON.stringify({ pluginConnected: Date.now() - from > 600, sessions: [] }));
      let raw = ""; q.on("data", (c) => raw += c).on("end", () => { const r = reply(JSON.parse(raw)); s.end(JSON.stringify({ success: !r.error, ...r })); });
    }).listen(this.port, "127.0.0.1", () => ok(this)));
  }
}`;
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

async function sandbox(t, installed = true) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-bridge-"))), pkg = path.join(home, "node_modules", "figma-ui-mcp");
  t.after(() => {
    try { process.kill(Number(fs.readFileSync(path.join(home, "pid"), "utf8"))); } catch { /* never started, or stopped */ }
    fs.rmSync(home, { recursive: true, force: true });
  });
  if (installed) {
    for (const d of ["server", "plugin"]) fs.mkdirSync(path.join(pkg, d), { recursive: true });
    fs.writeFileSync(path.join(pkg, "package.json"), '{"type":"module"}');
    fs.writeFileSync(path.join(pkg, "server", "bridge-server.js"), SERVER);
    fs.writeFileSync(path.join(pkg, "plugin", "manifest.json"), "{}");
  }
  const env = { ...process.env, UI_REVIEW_HOME: home, FIGMA_MCP_PORT: String(await freePort()) };
  const run = (...a) => new Promise((ok, fail) => execFile(process.execPath, [CLI, ...a, "--project", home], { env }, (e, o, err) => (e ? fail(new Error(err)) : ok(JSON.parse(o)))));
  return { home, env, run };
}

test("the bridge is started when needed, reused, and the design is read through it", async (t) => {
  const { home, run } = await sandbox(t), out = ".ui-review/reports/t";
  const d = await run("design", "--node", "1:2", "--out", out), pid = fs.readFileSync(path.join(home, "pid"), "utf8");
  assert.deepEqual([d.id, d.width, d.height], ["1:2", 400, 300]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, out, "design.json"), "utf8")).tree.name, "home");
  await assert.rejects(run("design", "--node", "9:9", "--out", out), /not in the file that is open in Figma/);
  await assert.rejects(run("design", "--node", "8:8", "--out", out), /did not answer in time/);
  assert.equal(fs.readFileSync(path.join(home, "pid"), "utf8"), pid, "the same bridge is used every time");
});

test("without the bridge the message says to run setup", async (t) => {
  const { run } = await sandbox(t, false);
  await assert.rejects(run("design", "--node", "1:2", "--out", ".ui-review/reports/t"), /not installed. Run: setup/);
  const c = (await run("doctor")).checks.find((x) => x.name === "Figma bridge");
  assert.deepEqual([c.ok, c.by, c.fix], [false, "setup", "Run: setup"]);
});

test("only Figma operations that read are used", () => {
  const src = fs.readFileSync(new URL("../scripts/lib/figma.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /"(get_design|batch|modify|create|delete)"/);
});

test("an unused bridge stops by itself", async (t) => {
  const { home, env } = await sandbox(t);
  const host = fileURLToPath(new URL("../scripts/lib/bridge.mjs", import.meta.url));
  const from = Date.now();
  await new Promise((ok, fail) => execFile(process.execPath, [host, path.join(home, "node_modules", "figma-ui-mcp"), env.FIGMA_MCP_PORT, "400"], { env, timeout: 10000 }, (e) => (e ? fail(e) : ok())));
  assert.ok(Date.now() - from < 5000);
  assert.ok(gone(Number(fs.readFileSync(path.join(home, "pid"), "utf8"))));
});
