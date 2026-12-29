// Compares the same screen at several widths of a webview project. There is no design at these widths,
// so differences are questions for the person, never bugs.
import crypto from "node:crypto";

const px = (n) => `${Math.round(n * 100) / 100}px`;
const nameOf = (n) => (n.text ? `"${n.text.slice(0, 30)}"` : (n.cls || "").split(/\s+/)[0].replace(/^(.+)__[\w-]{5,}$/, "$1") || n.tag);
const above = (nodes, i) => { const a = []; for (let n = nodes[nodes[i].p]; n; n = nodes[n.p]) a.push(n.i); return a; };

export function compareWidths(min, max, desktop, config, meta) {
  const tol = config.tolerance ?? 1, findings = [];
  const add = (n, a, b, property, was, now, note, options) => {
    const name = nameOf(n), f = {
      id: crypto.createHash("sha1").update([meta.screen, meta.state, n.sel, property, b].join("|")).digest("hex").slice(0, 8),
      category: "confirm", severity: "medium", property, design: `${was} (at ${a}px)`, actual: `${now} (at ${b}px)`,
      node: { name }, element: { selector: n.sel, box: n.box, cls: n.cls, source: n.source, owners: n.owners?.slice(0, 4) }, component: "Differs between widths", note, options, viewport: { w: b },
    };
    const ok = (config.approvedDeviations || []).find((x) => x.component === name && x.property === property && x.design === f.design && x.actual === f.actual);
    findings.push(ok ? { ...f, category: "approved", note: ok.decision } : f);
  };

  if (max && desktop) {
    const from = new Map(max.nodes.map((n) => [n.sel, n])), a = max.viewport.w, b = desktop.viewport.w;
    const pair = (n) => { const o = from.get(n.sel); return o && o.text === n.text ? o : null; };
    // Whatever fills the whole screen (page, backdrop) is supposed to grow.
    const fills = (n, o) => o.box.w >= a - 1 && n.box.w >= b - 20;
    const diff = (n, k) => { const o = pair(n); return o && !fills(n, o) && Math.abs(n.box[k] - o.box[k]) > tol ? o : null; };
    const wide = new Set(desktop.nodes.filter((n) => diff(n, "w")).map((n) => n.i));
    const tall = new Set(desktop.nodes.filter((n) => diff(n, "h")).map((n) => n.i));
    const outside = new Set(desktop.nodes.filter((n) => !pair(n)).map((n) => n.i));
    const options = [`Keep as is and treat it as correct on wide screens`, `Change it to match the ${a}px version`, "Ask the designer about the desktop version"];
    for (const n of desktop.nodes) {
      // A wider parent widens its children, so only the outermost one is worth telling.
      if (wide.has(n.i) && !above(desktop.nodes, n.i).some((i) => wide.has(i))) add(n, a, b, "Width", px(pair(n).box.w), px(n.box.w), "Wide screens should match the webview, but this element changes size.", options);
      // Height is the other way round: a taller child stretches every parent.
      if (tall.has(n.i) && !desktop.nodes.some((c) => tall.has(c.i) && above(desktop.nodes, c.i).includes(n.i))) add(n, a, b, "Height", px(pair(n).box.h), px(n.box.h), "Wide screens should match the webview, but this element changes size.", options);
    }
    const lost = max.nodes.filter((n) => n.text && !desktop.nodes.some((d) => d.sel === n.sel)).length;
    if (lost + [...outside].filter((i) => desktop.nodes[i].text).length > Math.max(5, max.nodes.length * 0.1)) meta.notes.push(`Content at ${a}px and ${b}px differs a lot; the data may have changed between measurements. Treat the width comparison as a guide only.`);
  }

  if (min && max) {
    // Fills the row at the narrowest width but leaves a one-sided gap at the widest: a fixed width that should stretch.
    const from = new Map(min.nodes.map((n) => [n.sel, n])), a = min.viewport.w, b = max.viewport.w, seen = new Set();
    const gaps = (n, d) => [n.box.x - d.root.x, d.root.x + d.root.w - n.box.x - n.box.w];
    for (const n of max.nodes) {
      const o = from.get(n.sel);
      if (!o || n.i === 0 || !(n.bg?.[3] > 0 || n.border || n.media || n.shadows) || above(max.nodes, n.i).some((i) => seen.has(i))) continue;
      const [l1, r1] = gaps(o, min), [l2, r2] = gaps(n, max);
      if (o.box.w > min.root.w * 0.6 && l1 >= -1 && Math.abs(l1 - r1) <= 1 && Math.abs(l2 - l1) <= 1 && r2 - l2 > 4) {
        seen.add(n.i);
        add(n, a, b, "Space on the right", px(r1), px(r2), "The block fits exactly at the smallest width but does not stretch at the largest.", ["Let the block stretch with the column", "Keep the fixed width"]);
      }
    }
  }
  return findings;
}
