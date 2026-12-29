// Text that is cut off, runs out of its box, or covers something. The browser part is skipped without agent-browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compare } from "../scripts/lib/compare.mjs";
import { labels } from "../scripts/lib/longtext.mjs";

const CLI = fileURLToPath(new URL("../scripts/ui-review.mjs", import.meta.url));
const tmp = (t) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-text-"))); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test("labels in the code are told apart from data", (t) => {
  const root = tmp(t), write = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  write("src/a.tsx", "const x = <p>\n  Save your\n  changes</p>; const Annotation = 1; const t = '設定する';");
  write("src/locales/en.json", '{"next":"Next step"}');
  write("src/mocks/user.ts", 'export const name = "Jane Smith";');
  const is = labels(root);
  for (const s of ["Save your changes", "設定する", "Next step"]) assert.equal(is(s), true, s);
  for (const s of ["Ann", "Jane Smith", "設定", "1,234"]) assert.equal(is(s), false, s);
});

const one = (content, h, el = {}, raw = {}) => {
  const tree = { id: "0", name: "page", type: "FRAME", width: 400, height: 100, children: [{ id: "1", name: "t", type: "TEXT", content, x: 0, y: 0, width: 200, height: h, fontSize: 16, lineHeight: 20, fontFamily: "A", fontWeight: 400, fill: "#000000", textAutoResize: "HEIGHT", ...raw }] };
  const box = { x: 0, y: 0, w: 200, h };
  const nodes = [{ i: 0, p: -1, tag: "body", sel: "body", box: { x: 0, y: 0, w: 400, h: 100 }, bg: [255, 255, 255, 1] },
    { i: 1, p: 0, tag: "p", sel: "p", box, textBox: box, bg: [0, 0, 0, 0], text: content.replace(/\s+/g, " "), lines: h / 20, font: { family: "A", available: true, size: 16, weight: 400, lineHeight: 20, spacing: 0, color: [0, 0, 0, 1], decoration: "none" }, ...el }];
  const c = compare({ tree }, { root: nodes[0].box, nodes, viewport: { w: 400 } }, {});
  return { ...c, props: c.findings.map((f) => f.property) };
};
test("typed line breaks are compared, automatic ones are left for the picture", () => {
  assert.deepEqual(one("one two\nthree", 40, { lineTexts: ["one", "two three"] }).props, ["Line breaks"]);
  assert.deepEqual(one("one two\nthree", 40, { lineTexts: ["one two", "three"] }).props, []);
  const auto = one("one two three", 40, { lineTexts: ["one", "two three"] });
  assert.deepEqual(auto.props, []);
  assert.deepEqual(auto.lineBreaks[0].lines, ["one", "two three"]);
  assert.match(auto.notes.join(), /compare the line breaks in the screenshots/);
});
test("an ellipsis that the design does not have is reported", () => {
  assert.deepEqual(one("one two", 20, { shortened: true }).props, ["Shortened text"]);
  assert.deepEqual(one("one two", 20, { shortened: true }, { textTruncation: "ENDING" }).props, []);
});

const LONG = "This sentence is much too long for the small box that holds it";
const PAGE = `<!doctype html><style>*{margin:0;box-sizing:border-box}body{width:400px;background:#fff;font:16px/20px Arial}section{height:60px;position:relative}
.box{width:120px;border:1px solid #999}.row{display:flex;width:200px;border:1px solid #999}</style>
<section><div id="tall" class="box" style="height:30px">${LONG}</div></section>
<section style="height:100px"></section>
<section><div id="parent" class="box" style="overflow:hidden;height:42px"><p>${LONG}</p></div></section>
<section><div id="side" class="box"><span style="white-space:nowrap">${LONG.slice(0, 30)}</span></div></section>
<section><p id="over1">Below me</p><p id="over2" style="margin-top:-12px">On top</p></section>
<section><p id="dots" style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${LONG}</p></section>
<section><p id="clamp" style="width:120px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden">${LONG}</p></section>
<section><div class="box" style="height:40px;overflow:auto"><p id="scroll">${LONG}</p></div></section>
<section><span id="sr" style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">${LONG}</span></section>
<section><div style="width:120px;overflow:hidden;display:flex"><p id="slide1" style="flex:0 0 100px">Slide one</p><p id="slide2" style="flex:0 0 100px">Slide number two</p><p style="flex:0 0 100px">Three</p></div></section>
<section><div class="box" style="height:30px;position:relative"><b id="badge" style="position:absolute;right:-20px;top:-6px">New!</b></div></section>
<section><div class="box" style="height:0;overflow:hidden;border:0"><p id="folded">Folded up</p></div></section>
<section><p id="breaks" style="width:60px">Hello big world</p></section>
<section><div class="row"><p id="name">Kim Lee</p><svg id="icon" width="24" height="24" style="min-width:0"><rect width="24" height="24"/></svg></div></section>
<section><div class="row"><p id="good" style="min-width:0;overflow-wrap:anywhere">Kim Park</p></div></section>
<section><div class="row" style="height:22px"><p id="price">$1,234</p><i style="flex:1"></i><p id="unit" style="white-space:nowrap">per month and user</p></div></section>
<section><button id="label" style="width:80px;height:24px;white-space:nowrap;border:1px solid">Save it</button></section>
<section><ul style="padding:0;width:80px">${["Ada", "Bob", "Cid"].map((n) => `<li style="height:20px;border:1px solid;display:block">${n}</li>`).join("")}</ul></section>
<section><div class="box"><p id="mail">a@b.io</p></div></section>
<section><div class="box" style="height:22px"><p id="date">Dec 28, 2026</p></div></section>
<section></section>`;
const skip = spawnSync("agent-browser", ["--version"]).status === 0 ? false : "agent-browser is not installed";
test("text problems on a real page", { skip, timeout: 120000 }, async (t) => {
  const root = tmp(t), out = ".ui-review/reports/t", dir = path.join(root, out);
  fs.writeFileSync(path.join(root, "app.tsx"), "<button>Save it</button>");
  const server = http.createServer((_, res) => res.setHeader("content-type", "text/html").end(PAGE));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const run = (...a) => new Promise((ok, fail) => execFile(process.execPath, [CLI, ...a, "--project", root], (e, o, err) => (e ? fail(new Error(err)) : ok(JSON.parse(o)))));
  await run("capture", "--url", `http://127.0.0.1:${server.address().port}/`, "--width", "400", "--height", "1300", "--out", out, "--long-text");
  const dom = JSON.parse(fs.readFileSync(path.join(dir, "dom.json"), "utf8")), long = dom.longText, node = (id) => dom.nodes.find((n) => n.sel === `#${id}`);
  await t.test("found as the page is, and nothing else", () => {
    assert.deepEqual(dom.warnings, []);
    assert.deepEqual(dom.problems.map((p) => `${p.type} ${p.sel}`).sort(), ["text-clipped #parent > p", "text-overflow #side > span", "text-overflow #tall", "text-overlap #over1"]);
  });
  await t.test("shortened text and lines", () => {
    assert.deepEqual(["dots", "clamp", "scroll", "breaks"].map((x) => !!node(x).shortened), [true, true, false, false]);
    assert.equal(node("clamp").lines, 2);
    assert.deepEqual(node("breaks").lineTexts, ["Hello", "big", "world"]);
  });
  const hit = (id) => long.found.find((f) => f.sel === `#${id}`);
  await t.test("longer text", () => {
    assert.ok(hit("name")?.bad.some((b) => b.type === "squeezed"), JSON.stringify(hit("name")));
    assert.equal(hit("price")?.how, "number");
    assert.match(hit("price").bad[0].detail, /"per month and user" beside it is pushed out/);
    assert.equal(hit("mail")?.how, "word");
    for (const id of ["good", "date", "dots", "clamp", "scroll", "sr", "folded"]) assert.equal(hit(id), undefined, id + JSON.stringify(hit(id)));
    assert.deepEqual(long.labels, ["Save it"]);
    const rows = long.found.filter((f) => /> li/.test(f.sel));
    assert.deepEqual(rows.map((f) => [f.text, f.similar]), [["Ada", 2]]);
  });
  await t.test("the page is put back and the report has pictures", async () => {
    const r = await run("report", "--dir", out), md = fs.readFileSync(path.join(dir, "report.md"), "utf8");
    assert.equal(r.longText, long.found.length);
    assert.match(md, /## Long text[\s\S]*Kim Lee[\s\S]*!\[Long text\]\(long-text\//);
    assert.ok(fs.readdirSync(path.join(dir, "long-text")).length >= 3);
  });
});
