// Tells code written on the current branch from code that was there before, so that old parts of a page
// that differ from the design are reported apart from the bugs of the current work.
import fs from "node:fs";
import path from "node:path";
import { git, listFiles } from "./config.mjs";

const VIEW = /\.(tsx|jsx|vue|svelte)$/, STYLE = /\.(css|scss|sass|less)$/;
const BASES = /^(develop|main|master|staging|release)([-_/.].*)?$/i;
const lines = (s) => (s || "").split("\n").filter(Boolean);
const fileName = (f) => {
  const base = path.basename(f).replace(/(\.module)?\.[^.]+$/, "");
  return base === "index" ? path.basename(path.dirname(f)) : base;
};
const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The long-lived branch this work started from: the one with the fewest commits of its own on top. */
export function findBase(root) {
  const mine = git(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
  const refs = lines(git(root, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/remotes", "refs/heads"]))
    .map((r) => ({ ref: r, name: r.replace(/^origin\//, "") })).filter((r) => BASES.test(r.name) && r.name !== mine).slice(0, 40);
  const ahead = refs.map((r) => [Number(git(root, ["rev-list", "--count", `${r.ref}..HEAD`]) ?? Infinity), r.ref.startsWith("origin/") ? 0 : 1, r.ref.length, r.ref]);
  return ahead.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])[0]?.[3] || null;
}

/** Null when nothing can be told apart: no git, no base branch, or no UI file changed. */
export function codeAge(root, asked) {
  const base = asked || findBase(root), from = base && git(root, ["merge-base", base, "HEAD"])?.trim();
  if (asked && !from) throw new Error(`Cannot compare with "${asked}": no such branch, or it shares no history with this one`);
  if (!from) return null;
  const changed = new Set([...lines(git(root, ["diff", "--name-only", "--relative", from])), ...lines(git(root, ["ls-files", "-o", "--exclude-standard"]))]);
  const ui = [...changed].filter((f) => VIEW.test(f) || STYLE.test(f));
  if (!ui.length) return { base, files: 0 };
  const names = new Map(), styles = new Map();
  const note = (map, k, f) => map.set(k, map.get(k) || changed.has(f)); // a name used by several files is new if any of them is
  for (const f of listFiles(root)) {
    if (STYLE.test(f)) note(styles, flat(fileName(f)), f);
    if (!VIEW.test(f)) continue;
    note(names, flat(fileName(f)), f);
    for (const m of fs.readFileSync(path.join(root, f), "utf8").matchAll(/(?:function|const|class)\s+([A-Z]\w+)/g)) note(names, flat(m[1]), f);
  }
  return { base, files: ui.length, names, styles };
}

/** "new", "old", or null when the element cannot be traced to a file of the project. */
export function ageOf(el, dom, age, shared = [], styleOnly = false) {
  if (!el || !age) return null;
  if (age.selectors) return el.fresh ? "new" : "old";
  if (!age.names) return null;
  const isShared = new Set(shared.map((c) => flat(c.name)));
  for (let n = el; n; n = dom[n.p]) {
    // CSS modules name their classes "File_class__hash".
    const css = (n.cls || "").split(/\s+/).map((c) => c.match(/^([\w-]+?)_[\w-]+?__[\w-]+$/)?.[1]).filter((c) => c && age.styles.has(flat(c)));
    if (css.some((c) => age.styles.get(flat(c)))) return "new";
    if (styleOnly) return css.length ? "old" : null;
    // A shared component is as new as the code that uses it, unless it was changed itself.
    let known = null;
    for (const o of n.owners || []) {
      const k = flat(o.name);
      if (!age.names.has(k)) continue;
      if (age.names.get(k)) return "new";
      known = "old";
      if (!isShared.has(k)) break;
    }
    if (known || css.length) return "old";
  }
  return null;
}
