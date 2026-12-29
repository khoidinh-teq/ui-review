// Tells text that comes from data, which can get longer, from labels written in the project's code.
import fs from "node:fs";
import path from "node:path";
import { listFiles } from "./config.mjs";

const SOURCE = /\.(tsx|jsx|ts|js|mjs|vue|svelte|html|json|ya?ml|po|properties)$/;
const SAMPLE = /(^|\/)(__tests__|__mocks__|tests?|e2e|mocks?|fixtures?|seeds?|msw|cypress|stories)(\/|$)|\.(test|spec|stories|mock|fixture)\.|(^|\/)(package(-lock)?|tsconfig[^/]*)\.json$/i;
const flat = (s) => s.replace(/\s+/g, " ").trim();

/** Returns a function that says whether a text is written in the code, including translation files. */
export function labels(root) {
  let source = null;
  const read = () => listFiles(root).filter((f) => SOURCE.test(f) && !SAMPLE.test(f)).map((f) => { try { const p = path.join(root, f); return fs.statSync(p).size < 2e6 ? flat(fs.readFileSync(p, "utf8")) : ""; } catch { return ""; } });
  return (text) => {
    const t = flat(text).replace(/\.\.\.$/, "");
    if (!/\p{L}/u.test(t)) return false;
    source ??= read();
    const edge = (c) => c === undefined || /[\s<>"'`{}]/.test(c);
    return source.some((s) => { for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + 1)) if (edge(s[i - 1]) && (t.length >= 60 || edge(s[i + t.length]))) return true; return false; });
  };
}
