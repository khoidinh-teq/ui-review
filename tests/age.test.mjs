import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { codeAge, ageOf } from "../scripts/lib/age.mjs";
import { compare } from "../scripts/lib/compare.mjs";
import { around } from "../scripts/lib/shots.mjs";

function project(t, change) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-review-age-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...a], { cwd: root, stdio: "pipe" });
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  git("init", "-q", "-b", "develop");
  write("src/Home/index.tsx", "export const HomePage = () => null;");
  write("src/OldBanner.tsx", "export const OldBanner = () => null;");
  write("src/OldBanner.module.scss", ".title {}");
  write("src/ui/Button.tsx", "export const Button = () => null;");
  git("add", "."); git("commit", "-qm", "old");
  git("switch", "-qc", "feat/news");
  change?.({ git, write });
  return root;
}
const addNews = ({ git, write }) => { write("src/News.tsx", "const NewsItem = () => null; export const News = () => null;"); git("add", "."); git("commit", "-qm", "news"); write("src/News.module.scss", ".item {}"); };
const owned = (...names) => ({ p: -1, owners: names.map((name) => ({ name })) });

test("new code is what changed since the base branch, committed or not", (t) => {
  const age = codeAge(project(t, addNews)), is = (n, shared) => ageOf(n, [], age, shared);
  assert.equal(age.base, "develop");
  assert.equal(age.files, 2);
  assert.equal(is(owned("NewsItem", "News", "HomePage")), "new");
  assert.equal(is(owned("OldBanner", "HomePage")), "old");
  assert.equal(is({ p: -1, cls: "News_item__a1B2c" }), "new");
  assert.equal(is({ p: -1, cls: "OldBanner_title__a1B2c" }), "old");
  assert.equal(is(owned("Link", "Unknown")), null);
  const button = [{ name: "Button" }];
  assert.equal(is(owned("Button", "News"), button), "new", "a shared component used by new code");
  assert.equal(is(owned("Button", "OldBanner"), button), "old", "a shared component used by old code");
});
test("a file changed to add a section does not make the other sections new", (t) => {
  const age = codeAge(project(t, (x) => { addNews(x); x.write("src/Home/index.tsx", "export const HomePage = () => <News />;"); }));
  assert.equal(ageOf(owned("OldBanner", "HomePage"), [], age), "old");
  assert.equal(ageOf(owned("HomePage"), [], age), "new");
});
test("nothing is called old when no UI file changed", (t) => {
  const age = codeAge(project(t));
  assert.equal(age.names, undefined);
  assert.equal(ageOf(owned("OldBanner"), [], age), null);
});
test("a base that does not exist is an error", (t) => { const root = project(t); assert.throws(() => codeAge(root, "nope"), /no such branch/); });

test("differences in old code are listed apart, untraceable ones stay bugs", () => {
  const box = (id, y) => ({ id, name: id, type: "FRAME", x: 0, y, width: 400, height: 50, fill: "#eeeeee", children: [{ id: `${id}t`, name: "t", type: "TEXT", content: `Text ${id}`, x: 0, y: 10, width: 50, height: 20, fontSize: 14, fill: "#000000", textAutoResize: "WIDTH_AND_HEIGHT" }] });
  const tree = { id: "0", name: "home", type: "FRAME", width: 400, height: 150, fill: "#ffffff", children: [box("a", 0), box("b", 50), box("c", 100)] };
  const nodes = [{ i: 0, p: -1, tag: "body", sel: "body", box: { x: 0, y: 0, w: 400, h: 150 }, bg: [255, 255, 255, 1] }];
  for (const [k, id] of ["a", "b", "c"].entries()) {
    const own = [{ owners: [{ name: "News" }] }, { owners: [{ name: "OldBanner" }] }, {}][k], i = nodes.length, t = { x: 0, y: k * 50 + 10, w: 50, h: 20 };
    nodes.push({ i, p: 0, tag: "div", sel: id, box: { x: 0, y: k * 50, w: 400, h: 50 }, bg: [255, 0, 0, 1], ...own });
    nodes.push({ i: i + 1, p: i, tag: "p", sel: `${id}t`, text: `Text ${id}`, box: t, textBox: t, lines: 1, bg: [0, 0, 0, 0], font: { family: "A", available: true, size: 14, weight: 400, lineHeight: 20, spacing: 0, color: [0, 0, 0, 1], decoration: "none" } });
  }
  const age = { base: "develop", files: 1, names: new Map([["news", true], ["oldbanner", false]]), styles: new Map() };
  const run = (config) => Object.fromEntries(compare({ tree }, { root: nodes[0].box, nodes, viewport: { w: 400 } }, config).findings.map((f) => [f.node.name, f.category]));
  assert.deepEqual(run({}), { a: "bug", b: "bug", c: "bug" });
  assert.deepEqual(run({ age }), { a: "bug", b: "existing", c: "bug" });
  nodes[5].fresh = true;
  assert.deepEqual(run({ age: { selectors: ["#c"] } }), { a: "existing", b: "existing", c: "bug" });
});

test("the cut-out area stays inside the picture", () => {
  const pic = { w: 393, h: 800 };
  assert.deepEqual(around({ x: 0, y: 0, w: 20, h: 20 }, pic), { x: 0, y: 0, w: 240, h: 90 });
  assert.deepEqual(around({ x: 370, y: 790, w: 20, h: 10 }, pic), { x: 153, y: 710, w: 240, h: 90 });
  assert.equal(around({ x: 0, y: 900, w: 20, h: 20 }, pic), null);
  assert.equal(around(null, pic), null);
});
