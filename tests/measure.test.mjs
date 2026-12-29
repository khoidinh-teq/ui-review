// Measures a real page through the CLI. Skipped when agent-browser is not installed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../scripts/ui-review.mjs", import.meta.url));
const PAGE = `<!doctype html><style>*{margin:0;box-sizing:border-box}body{width:400px;height:300px;background:#fff;font:16px/24px Arial}
.card{position:absolute;left:20px;top:20px;width:360px;height:200px;border:1px solid #ddd;padding:15px;opacity:.5}
.card::before{content:"";position:absolute;right:35px;top:15px;width:24px;height:24px;background:red}
.card::after{content:"";position:absolute;left:50%;top:100px;width:20px;height:20px;transform:translate(-50%,-50%);background:blue}
.bar::before{content:"";display:inline-block;width:4px;height:12px;background:green}
.clear::after{content:"";display:table;clear:both}
.normal{line-height:normal} a{text-decoration:line-through}</style>
<div class="card"><p class="clear">Hello</p><p class="normal">Normal</p><a href="#"><span>Struck</span></a><p class="bar">Bar</p><input value="Typed" style="display:block;border:0;padding:8px 16px;height:36px;width:200px;font:12px/16px Arial"></div>`;

const skip = spawnSync("agent-browser", ["--version"]).status === 0 ? false : "agent-browser is not installed";
test("measuring a real page", { skip, timeout: 120000 }, async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-test-")));
  const server = http.createServer((_, res) => res.setHeader("content-type", "text/html").end(PAGE));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const out = ".ui-review/reports/t";
  await new Promise((ok, fail) => execFile(process.execPath, [CLI, "capture", "--project", root, "--url", `http://127.0.0.1:${server.address().port}/`, "--width", "400", "--height", "300", "--out", out], (e, _, err) => (e ? fail(new Error(err)) : ok())));
  const dom = JSON.parse(fs.readFileSync(path.join(root, out, "dom.json"), "utf8"));
  const bySel = (s) => dom.nodes.find((n) => n.sel.endsWith(s)), byText = (s) => dom.nodes.find((n) => n.text === s);

  await t.test("::before is placed inside the border of its container", () => {
    const n = bySel("div::before");
    assert.deepEqual(n.box, { x: 320, y: 36, w: 24, h: 24 });
    assert.deepEqual(n.bg, [255, 0, 0, 1]);
    assert.equal(n.opacity, 0.5);
  });
  await t.test("::after follows percentages and translate", () => assert.deepEqual(bySel("div::after").box, { x: 190, y: 111, w: 20, h: 20 }));
  await t.test("a decoration in the text flow is counted, an empty clearfix is not", () => assert.equal(dom.pseudoSkipped, 1));
  await t.test("node indexes stay in order", () => dom.nodes.forEach((n, i) => { assert.equal(n.i, i); assert.ok(n.p < i); }));
  await t.test("line-height: normal is estimated", () => {
    const f = byText("Normal").font;
    assert.equal(f.lineHeight, null);
    assert.ok(f.normal.every((v) => v > 16 && v < 21), String(f.normal));
  });
  await t.test("text in a field starts after its padding", () => {
    const n = byText("Typed");
    assert.equal(n.textBox.x, n.box.x + 16);
    assert.equal(n.textBox.y, n.box.y + 10);
    assert.ok(n.textBox.w > 25 && n.textBox.w < 40, String(n.textBox.w));
  });
  await t.test("decoration set on a parent is seen", () => { assert.equal(byText("Struck").font.decoration, "line-through"); assert.equal(byText("Hello").font.decoration, "none"); });
});
