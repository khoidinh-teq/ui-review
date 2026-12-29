import test from "node:test";
import assert from "node:assert/strict";
import { parseStep } from "../scripts/lib/browser.mjs";

const cases = [
  ["click .a .b", ["click", ".a .b"]],
  ["press Enter", ["press", "Enter"]],
  ["mouse move 10 20", ["mouse", "move", "10", "20"]],
  ["fill #search two words", ["fill", "#search", "two words"]],
  ['fill [aria-label="First name"] Ann', ["fill", '[aria-label="First name"]', "Ann"]],
  ["fill input:not([type=hidden]) x", ["fill", "input:not([type=hidden])", "x"]],
  ['["fill", ".form input", "a b"]', ["fill", ".form input", "a b"]],
  [["fill", ".form input", "a b"], ["fill", ".form input", "a b"]],
];
for (const [step, want] of cases) test(`step: ${step}`, () => assert.deepEqual(parseStep(step), want));
test("bad steps are refused", () => {
  assert.throws(() => parseStep("eval alert(1)"), /Unsupported/);
  assert.throws(() => parseStep("fill #search"), /value/);
});
