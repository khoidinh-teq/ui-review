// Goes from a page to report.md with pictures. Skipped when agent-browser is not installed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { report } from "../scripts/lib/report.mjs";
import { pngSize } from "../scripts/lib/shots.mjs";

const CLI = fileURLToPath(new URL("../scripts/ui-review.mjs", import.meta.url));
const tmp = (t) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-report-"))); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test("verdicts keep old code apart unless they correct its age", (t) => {
  const dir = tmp(t), f = (id, category) => ({ id, category, severity: "high", property: "Color", design: "a", actual: "b", node: { name: id }, element: { selector: id } });
  fs.writeFileSync(path.join(dir, "compare.json"), JSON.stringify({ screen: "s", summary: { matched: 1, total: 1 }, viewport: { w: 400 }, findings: [f("one", "existing"), f("two", "existing"), f("three", "bug"), f("four", "existing")] }));
  fs.writeFileSync(path.join(dir, "verdicts.json"), JSON.stringify({ findings: { one: { category: "bug" }, two: { age: "new" }, three: { age: "old" }, four: { category: "false-positive", note: "x" } } }));
  const r = report(dir, "t");
  assert.deepEqual([r.bugs, r.oldCode, r.dismissed], [1, 2, 1]);
  assert.match(fs.readFileSync(r.file, "utf8"), /#### Old code[\s\S]*\| one \|[\s\S]*\| three \|/);
});

const skip = spawnSync("agent-browser", ["--version"]).status === 0 ? false : "agent-browser is not installed";
test("pictures of new and old differences", { skip, timeout: 120000 }, async (t) => {
  const root = tmp(t), out = ".ui-review/reports/t", dir = path.join(root, out);
  const page = `<!doctype html><style>*{margin:0;box-sizing:border-box}body{width:400px;height:300px;background:#fff}div{position:absolute;left:20px;width:300px;height:60px}</style><div id="old" style="top:20px;background:#00f"></div><div id="new" style="top:120px;background:#f00"></div>`;
  const server = http.createServer((_, res) => res.setHeader("content-type", "text/html").end(page));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const rect = (id, y) => ({ id, name: id, type: "RECTANGLE", x: 20, y, width: 300, height: 60, fill: "#00ff00" });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "design.json"), JSON.stringify({ tree: { id: "0", name: "home", type: "FRAME", width: 400, height: 300, fill: "#ffffff", children: [rect("a", 20), rect("b", 120)] } }));
  const run = (...a) => new Promise((ok, fail) => execFile(process.execPath, [CLI, ...a, "--project", root], (e, o, err) => (e ? fail(new Error(err)) : ok(JSON.parse(o)))));
  await run("capture", "--url", `http://127.0.0.1:${server.address().port}/`, "--width", "400", "--height", "300", "--out", out, "--new", "#new");
  const r = await run("report", "--dir", out);
  assert.deepEqual([r.bugs, r.oldCode, r.pictures], [1, 1, 2]);
  const md = fs.readFileSync(path.join(dir, "report.md"), "utf8"), files = [...md.matchAll(/!\[App\]\((diffs\/[^)]+)\)/g)].map((m) => path.join(dir, m[1]));
  assert.equal(files.length, 2);
  for (const f of files) assert.deepEqual(pngSize(f), { w: 712, h: 232 });
});
