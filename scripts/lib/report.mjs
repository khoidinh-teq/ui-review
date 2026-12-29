import fs from "node:fs";
import path from "node:path";
import { readJson, requiredWidths } from "./config.mjs";

const SEV = { high: "High", medium: "Medium", low: "Low" };
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");

/** Merges measurements with the agent's verdicts. Dismissed findings stay visible at the end. */
export function report(dir, title, layout) {
  const runs = [], across = [], failed = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === "compare.json" || e.name === "layout.json") runs.push({ dir: path.dirname(p), ...readJson(p) }); else if (e.name === "failed.json") failed.push(readJson(p)); else if (/^widths-.*\.json$/.test(e.name)) across.push(readJson(p)); } };
  walk(dir);
  runs.sort((a, b) => a.dir.localeCompare(b.dir));
  const opt = (n, d) => (fs.existsSync(path.join(dir, n)) ? readJson(path.join(dir, n)) : d);
  const v = opt("verdicts.json", {});
  const verdicts = v.findings || {}, extra = v.extra || [];
  const all = [];
  for (const r of [...runs, ...across]) for (const f of r.findings || []) {
    const j = verdicts[f.id] || {};
    all.push({ ...f, home: r, ...(j.severity && { severity: j.severity }), category: f.category === "unstable" ? "unstable" : j.category || f.category, where: j.file ? `${j.file}${j.line ? `:${j.line}` : ""}` : f.element?.source || null, comment: j.note || f.note, options: j.options || f.options, run: `${r.screen || "?"} · ${r.state || "default"} · ${(f.viewport || r.viewport)?.w}px` });
  }
  for (const [i, x] of extra.entries()) all.push({ home: runs.find((r) => r.frame && r.frame.id === x.frame), id: `A${i + 1}`, severity: "medium", category: "bug", run: x.screen || "", where: x.file ? `${x.file}${x.line ? `:${x.line}` : ""}` : null, comment: x.note, ...x });
  const known = new Set(all.map((f) => f.id));
  const stray = Object.keys(verdicts).filter((k) => !known.has(k));
  const rank = { high: 0, medium: 1, low: 2 };
  // One wrong value seen at several widths is one bug.
  const pick = (c) => {
    const groups = new Map();
    for (const f of all.filter((x) => x.category === c)) {
      const k = [f.node?.name, f.property, f.design, f.actual, f.element?.selector, f.where].join("|");
      if (groups.has(k)) groups.get(k).runs.add(f.run); else groups.set(k, { ...f, runs: new Set([f.run]) });
    }
    return [...groups.values()].sort((a, b) => rank[a.severity] - rank[b.severity]);
  };
  const bugs = pick("bug"), confirm = pick("confirm"), content = pick("content"), approved = pick("approved"), unstable = pick("unstable"), dismissed = pick("false-positive");
  const problems = runs.flatMap((r) => (r.problems || []).map((p) => ({ ...p, run: `${r.screen || "?"} · ${r.state || "default"} · ${r.viewport?.w}px` })));
  const KIND = { bug: "Bug", confirm: "To confirm", unstable: "Inconclusive", content: "Content" }, order = Object.keys(KIND);
  const HEAD = ["ID", "Type", "Severity", "Element", "Property", "Design", "Actual", "Offset", "Cause and options", "Location"];
  const why = (f) => [f.comment, ...(f.options || []).map((o, i) => `${i + 1}) ${o}`)].filter(Boolean).join("<br>");
  const place = (f) => (f.where ? `\`${f.where}\`` : f.element ? `\`${f.element.selector}\`` : "");
  const off = (f) => (f.delta == null ? "" : `${f.delta > 0 ? "+" : ""}${f.delta}px`);
  const differences = (list) => table(HEAD, list.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || rank[a.severity] - rank[b.severity])
    .map((f) => [f.id, KIND[f.category], SEV[f.severity] || f.severity, f.node?.name || f.title || "", f.property || "", f.design || "", f.actual || "", off(f), why(f), place(f)]));

  const out = [`# UI review: ${title || path.basename(dir)}`, "", `Date: ${new Date().toLocaleString("en-GB")}`, "",
    table(["Type", "Count"], [["UI bugs", bugs.length], ["Broken layout", problems.length], ["To confirm", confirm.length], ["Inconclusive (the two passes differ)", unstable.length], ["Content differences (may be sample data)", content.length], ["Previously approved", approved.length]]), ""];
  if (v.summary) out.push(v.summary, "");
  // Once widths were asked for, every supported width gets a row, so one that failed cannot pass unnoticed.
  const LABEL = { min: "smallest", max: "largest", desktop: "desktop" }, need = across.length ? requiredWidths(layout) : [], missing = [], scope = [];
  const kindOf = (w) => LABEL[need.find((n) => n.w === w)?.kind];
  for (const name of new Set(runs.map((r) => r.screen))) {
    const mine = runs.filter((r) => r.screen === name);
    const rows = mine.map((r) => [r.viewport?.w, r.state || "default", r.summary ? `Compared with design, ${r.summary.matched}/${r.summary.total} elements matched, ${r.passes === 2 ? "measured twice" : "measured only once"}` : layout?.mode === "webview" && r.viewport?.w > layout.max ? "Content column and broken layout" : "Broken layout only"]);
    for (const { w } of need) if (!mine.some((r) => r.viewport?.w === w)) { rows.push([w, "", "**Not checked**"]); missing.push(`${name} ${w}px`); }
    if (!mine.some((r) => r.summary)) missing.push(`${name}: not compared with the design`);
    rows.sort((a, b) => a[0] - b[0]);
    scope.push(...rows.map(([w, state, how]) => [name, `${w}px${kindOf(w) ? ` (${kindOf(w)})` : ""}`, state, how]));
  }
  out.push("## Scope", "", scope.length ? table(["Screen", "Width", "State", "Check"], scope) : "_No screen was measured._", "");
  if (failed.length) out.push("**Frames that could not be checked**", "", table(["Screen", "Frame", "State", "Reason"], failed.map((f) => [f.screen, f.frame.id, f.state, f.error])), "");
  missing.push(...failed.map((f) => `${f.screen}: frame ${f.frame.id}`));
  if (need.length && layout.mode === "webview") out.push(`Webview project, supported from ${layout.min}px. Anything narrower is out of scope.`, "");
  const warn = [...runs, ...across].flatMap((r) => [...(r.warnings || []), ...(r.notes || [])].map((w) => `- ${r.screen} · ${r.state || "default"}: ${w}`));
  const gaps = (v.notTested || []).map((t) => `- Not checked: ${t}`);
  if (warn.length + gaps.length) out.push("**Notes**", "", ...new Set([...gaps, ...warn]), "");
  // One table per Figma frame, so each frame can be checked off on its own.
  out.push("## Design differences by frame", "");
  const framed = runs.filter((r) => r.summary), open = (f) => order.includes(f.category);
  if (!framed.length) out.push("_No frame was compared with the design._", "");
  for (const r of framed) {
    const list = all.filter((f) => f.home === r && open(f));
    out.push(`### ${r.screen} · ${r.state || "default"} · ${r.viewport?.w}px${r.frame ? ` · frame ${r.frame.name} (${r.frame.id})` : ""}`, "", list.length ? differences(list) : `_No differences found in the ${r.summary.matched}/${r.summary.total} elements that were matched._`, "");
  }
  const loose = all.filter((f) => !framed.includes(f.home) && open(f));
  if (loose.length) out.push("## Differences between widths and other findings", "", differences(loose), "");
  out.push("## Broken layout", "", problems.length ? table(["Type", "Details", "Location", "Screen"], problems.map((p) => [p.type, p.detail, `\`${p.sel}\``, p.run])) : "_None._", "");
  if (approved.length) out.push("## Previously approved", "", table(["Element", "Property", "Design", "Actual", "Decision"], approved.map((f) => [f.sharedComponent?.name || f.node?.name, f.property, f.design, f.actual, f.comment])), "");
  if (dismissed.length) out.push("## Dismissed by the agent", "", "Measured automatically, but the agent concluded these are false positives. Review them if in doubt.", "", table(["ID", "Element", "Property", "Design", "Actual", "Reason"], dismissed.map((f) => [f.id, f.node?.name, f.property, f.design, f.actual, f.comment || "no reason given"])), "");
  out.push("## Screenshots", "");
  for (const r of runs) {
    const rel = (n) => path.relative(dir, path.join(r.dir, n)).split(path.sep).map(encodeURIComponent).join("/");
    const has = (n) => fs.existsSync(path.join(r.dir, n));
    const imgs = [["design.png", "Design"], ["actual.png", "Actual"], ["diff.png", "Difference"]].filter(([n]) => has(n));
    if (imgs.length) out.push(`### ${r.screen} · ${r.state || "default"} · ${r.viewport?.w}px`, "", `| ${imgs.map(([, l]) => l).join(" | ")} |`, `|${imgs.map(() => "---").join("|")}|`, `| ${imgs.map(([n, l]) => `![${l}](${rel(n)})`).join(" | ")} |`, "");
  }
  const file = path.join(dir, "report.md");
  fs.writeFileSync(file, out.join("\n").replace(/\n{3,}/g, "\n\n"));
  return { file, notChecked: missing, unstable: unstable.length, bugs: bugs.length, layoutProblems: problems.length, confirm: confirm.length, content: content.length, dismissed: dismissed.length, ...(stray.length && { warning: `verdicts.json has unknown ids: ${stray.join(", ")}` }) };
}
