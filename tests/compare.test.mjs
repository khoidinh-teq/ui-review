// Each case plants one defect (or none) and checks that compare() reports exactly that.
import test from "node:test";
import assert from "node:assert/strict";
import { compare, confirmTwice } from "../scripts/lib/compare.mjs";

const font = (o) => ({ family: "Inter", available: true, size: 16, weight: 400, lineHeight: 24, spacing: 0, color: [0, 0, 0, 1], align: "left", decoration: "none", ...o });
const text = (id, content, x, y, w, o) => ({ id, name: content, type: "TEXT", content, x, y, width: w, height: 24, fontFamily: "Inter", fontWeight: "Regular", fontSize: 16, lineHeight: 24, fill: "#000000", textAutoResize: "WIDTH_AND_HEIGHT", ...o });
/** Coordinates are relative to the card, as in the design. */
const p = (i, content, x, y, w, { font: f, ...o } = {}) => { const box = { x: 20 + x, y: 20 + y, w, h: 24 }; return { i, p: 1, tag: "p", sel: `p${i}`, text: content, font: font(f), bg: [0, 0, 0, 0], box, textBox: box, lines: 1, ...o }; };
const hello = (o) => text("1:2", "Hello", 16, 16, 40, o), helloEl = (o) => p(2, "Hello", 16, 16, 40, o);

function run({ card = {}, el = {}, kids = [hello()], els = [helloEl()], h = 100, eh = h, config = {} } = {}) {
  const tree = { id: "0:1", name: "root", type: "FRAME", width: 400, height: h + 40, fill: "#ffffff", children: [{ id: "1:1", name: "card", type: "FRAME", x: 20, y: 20, width: 360, height: h, fill: "#ffffff", ...card, children: kids }] };
  const nodes = [
    { i: 0, p: -1, tag: "body", sel: "body", box: { x: 0, y: 0, w: 400, h: eh + 40 }, bg: [255, 255, 255, 1] },
    { i: 1, p: 0, tag: "div", sel: "card", box: { x: 20, y: 20, w: 360, h: eh }, bg: [255, 255, 255, 1], ...el }, ...els];
  return compare({ tree }, { root: nodes[0].box, nodes, viewport: { w: 400, h: 900 } }, config);
}
const props = (o) => run(o).findings.map((f) => f.property);
const clean = (name, o) => test(`no finding: ${name}`, () => assert.deepEqual(run(o).findings, []));
const finds = (name, property, o) => test(`finds: ${name}`, () => assert.deepEqual(props(o), [property].flat()));

clean("identical", {});
finds("wrong background", "Background color", { el: { bg: [255, 0, 0, 1] } });

// Shadow
const drop = { effects: [{ type: "DROP_SHADOW", offset: { x: 0, y: 4 }, radius: 8, spread: 0, color: "#000000" }] };
const shadow = (color, inset = false) => ({ shadows: [{ color, x: 0, y: 4, blur: 8, spread: 0, inset }] });
finds("shadow color", "Shadow color", { card: drop, el: shadow([255, 0, 0, 1]) });
finds("inset shadow instead of drop shadow", "Shadow", { card: drop, el: shadow([0, 0, 0, 0.1], true) });
clean("same shadow", { card: drop, el: shadow([0, 0, 0, 0.1]) });
test("shadow opacity is noted as not checked", () => assert.match(run({ card: drop, el: shadow([0, 0, 0, 0.1]) }).notes.join(), /shadow opacity/i));

// Opacity. The page reports the opacity of an element multiplied by that of its parents.
finds("faded card, reported once and not again for its text", "Opacity", { el: { opacity: 0.5 }, els: [helloEl({ opacity: 0.5 })] });
finds("card that should be faded", "Opacity", { card: { opacity: 0.5 } });
clean("faded in both", { card: { opacity: 0.5 }, el: { opacity: 0.5 }, els: [helloEl({ opacity: 0.5 })] });
clean("layer opacity built with rgba colors", { card: { opacity: 0.5, fill: "#ff0000" }, el: { bg: [255, 0, 0, 0.5] }, els: [helloEl({ font: { color: [0, 0, 0, 0.5] } })] });

// Border
const line = { stroke: "#dddddd", strokeWeight: 1 }, grey = [221, 221, 221, 1];
finds("border on one side only", "Border width", { card: line, el: { border: [0, 0, 1, 0], borderColor: grey } });
clean("border on every side", { card: line, el: { border: [1, 1, 1, 1], borderColor: grey } });
test("sides of unknown width are noted, not guessed", () => {
  const c = run({ card: { stroke: "#dddddd" }, el: { border: [0, 0, 1, 0], borderColor: grey } });
  assert.deepEqual(c.findings, []);
  assert.match(c.notes.join(), /border width/i);
});

// Background the design does not have
finds("background not in the design", "Background color", { card: { fill: undefined, cornerRadius: 8 }, el: { bg: [255, 0, 0, 1], radius: [8, 8, 8, 8] } });
finds("gradient not in the design", "Background color", { card: { fill: undefined }, el: { bg: [0, 0, 0, 0], bgImage: "linear-gradient(red, blue)" } });
finds("text with a background not in the design", "Background color", { els: [helloEl({ bg: [255, 0, 0, 1] })] });
clean("extra background that looks the same", { card: { fill: undefined }, el: { bg: [255, 255, 255, 1] } });
clean("background drawn as a rectangle layer", { card: { fill: undefined }, el: { bg: [255, 0, 0, 1] }, kids: [{ id: "1:8", name: "bg", type: "RECTANGLE", x: 0, y: 0, width: 360, height: 100, fill: "#ff0000", layoutPositioning: "ABSOLUTE" }, hello()], els: [helloEl(), { i: 3, p: 1, tag: "div", sel: "bg", box: { x: 20, y: 20, w: 360, h: 100 }, bg: [255, 0, 0, 1] }] });

// Text
finds("line-height: normal", "Line height", { els: [helloEl({ font: { lineHeight: null, normal: [19, 19] } })] });
clean("line-height: normal of the right height", { els: [helloEl({ font: { lineHeight: null, normal: [19, 24] } })] });
finds("missing strikethrough", "Strikethrough", { kids: [hello({ textDecoration: "STRIKETHROUGH" })] });
finds("underline not in the design", "Underline", { els: [helloEl({ font: { decoration: "underline" } })] });
clean("text fill opacity built with rgba", { kids: [hello({ fillOpacity: 0.6 })], els: [helloEl({ font: { color: [0, 0, 0, 0.6] } })] });
finds("text fill opacity missing", "Text color", { kids: [hello({ fillOpacity: 0.6 })] });

const seg = (characters, o) => ({ characters, fontFamily: "Inter", fontWeight: "Regular", fontSize: 16, fill: "#000000", ...o });
const mixed = { mixedStyles: { font: true }, fontWeight: null, segments: [seg("Total "), seg("83", { fontWeight: "Bold", fill: "#ff0000" })] };
const total = (inner) => ({ kids: [text("1:2", "Total 83", 16, 16, 70, mixed)], els: [p(2, "Total 83", 16, 16, 70), { ...p(3, "83", 60, 16, 26, { font: inner }), p: 2 }] });
clean("mixed text", total({ weight: 700, color: [255, 0, 0, 1] }));
finds("wrong color in part of a text", 'Text color of "83"', total({ weight: 700, color: [0, 0, 255, 1] }));
finds("wrong weight in part of a text", 'Font weight of "83"', total({ weight: 400, color: [255, 0, 0, 1] }));
test("mixed colors the bridge cannot read are noted", () => assert.match(run({ kids: [hello({ fill: null })] }).notes.join(), /text color/i));

// Position
const row = { layout: { mode: "HORIZONTAL", align: "SPACE_BETWEEN", itemSpacing: 0, primarySizing: "FIXED", counterSizing: "FIXED" } };
const three = (x) => ({ card: row, kids: [text("3:1", "A", 16, 16, 40), text("3:2", "B", 160, 16, 40), text("3:3", "C", 304, 16, 40)], els: [p(2, "A", 16, 16, 40), p(3, "B", x, 16, 40), p(4, "C", 304, 16, 40)] });
finds("middle item of a space-between row", 'Gap to "A"', three(220));
clean("space-between row", three(160));
const rows = (extra) => {
  const n = 10, gap = 8, h = 32 + n * 24 + (n - 1) * gap, y = (k, g) => 16 + k * (24 + g);
  return { h, eh: h + 9 * extra, card: { fill: undefined, layout: { mode: "VERTICAL", itemSpacing: gap, primarySizing: "AUTO", counterSizing: "FIXED" } }, el: { bg: [0, 0, 0, 0] },
    kids: Array.from({ length: n }, (_, k) => text(`2:${k}`, `Row ${k}`, 16, y(k, gap), 50)), els: Array.from({ length: n }, (_, k) => p(2 + k, `Row ${k}`, 16, y(k, gap + extra), 50)) };
};
finds("small gap errors that add up", 'Total offset from "Row 0"', rows(1));
finds("a large gap error is not reported a second time as a total", Array.from({ length: 9 }, (_, k) => `Gap to "Row ${k}"`), rows(4));
clean("rounding in a long list", rows(0.1));

// Extra elements
const svg = (o) => ({ i: 3, p: 1, tag: "svg", sel: "svg", media: true, bg: [0, 0, 0, 0], box: { x: 300, y: 36, w: 24, h: 24 }, paint: [255, 0, 0, 1], ...o });
finds("extra icon", "Extra element", { els: [helloEl(), svg()] });
const icon = { id: "1:5", name: "icon", type: "VECTOR", x: 280, y: 16, width: 24, height: 24, fill: "#ff0000" };
clean("icon in the design", { kids: [hello(), icon], els: [helloEl(), svg()] });
clean("svg inside the matched icon element", { kids: [hello(), icon], els: [helloEl(), svg({ tag: "i", sel: "i" }), svg({ i: 4, p: 3 })] });
finds("faded icon", "Opacity", { kids: [hello(), icon], els: [helloEl(), svg({ opacity: 0.4 })] });

// Existing behaviour that must not change
test("a difference from a shared component is a question, and stays approved once decided", () => {
  const o = { card: { cornerRadius: 8 }, el: { radius: [4, 4, 4, 4], owners: [{ name: "Card" }], ownersExact: true }, config: { sharedComponents: [{ name: "Card", path: "Card.tsx" }] } };
  assert.equal(run(o).findings[0].category, "confirm");
  o.config.approvedDeviations = [{ component: "Card", property: "Corner radius", design: "8px", actual: "4px", decision: "Keep" }];
  assert.equal(run(o).findings[0].category, "approved");
});
test("a difference seen in one pass only is unstable", () => {
  const c = confirmTwice(run({ el: { bg: [255, 0, 0, 1] } }), run());
  assert.deepEqual(c.findings.map((f) => f.category), ["unstable"]);
});
