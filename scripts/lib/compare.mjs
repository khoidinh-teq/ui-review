// Matches Figma nodes to DOM elements, then compares measurements.
// Positions are always compared relative to a matched neighbour or parent, so one wrong
// height near the top does not turn into an error on everything below it.
import crypto from "node:crypto";
import { ageOf } from "./age.mjs";
import { parseColor, toHex, sameColor, over } from "./color.mjs";

const WEIGHTS = [[/thin|hairline/, 100], [/extra ?light|ultra ?light/, 200], [/light/, 300], [/medium/, 500], [/semi ?bold|demi/, 600], [/extra ?bold|ultra ?bold/, 800], [/black|heavy/, 900], [/bold/, 700]];
const weightOf = (style) => {
  if (style == null) return null;
  if (!Number.isNaN(Number(style))) return Number(style);
  const s = String(style).toLowerCase();
  return WEIGHTS.find(([re]) => re.test(s))?.[1] ?? 400;
};
const norm = (s) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
const key = (s) => norm(s).toLocaleLowerCase();
const compact = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, "");
// next/font renames families to "__Inter_a1b2c3"
const familyOf = (s) => compact(s.replace(/^__(.+?)_[0-9a-f]{6}$/i, "$1")).replace(/(variable|fallback)$/, "");
const isContainer = (d) => /^(FRAME|INSTANCE|COMPONENT|COMPONENT_SET|GROUP|SECTION)$/.test(d.type);
const FRAMELESS = /^(GROUP|BOOLEAN_OPERATION)$/;
const px = (n) => `${Math.round(n * 100) / 100}px`;
const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Several solid fills on one layer look like a single color. The first one is at the bottom. */
const blend = (fills) => {
  if (fills.length < 2 || !fills.every((f) => f.type === "SOLID" && parseColor(f.color))) return null;
  return fills.map((f) => { const c = parseColor(f.color); c[3] = f.opacity ?? 1; return c; }).reduce((low, top) => {
    const a = top[3] + low[3] * (1 - top[3]);
    return a ? [...[0, 1, 2].map((i) => (top[i] * top[3] + low[i] * low[3] * (1 - top[3])) / a), a] : low;
  });
};
const covers = (a, b) => a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.w >= b.x + b.w - 1 && a.y + a.h >= b.y + b.h - 1;
/** Color the design shows behind a node, or null when it is a picture or gradient. */
function designUnder(design, d) {
  for (let i = d.i - 1; i >= 0; i--) {
    const n = design[i];
    if (n.kind === "text" || n.kind === "icon" || !(n.fill || n.complexFill || n.raw.hasImage) || !covers(n.box, d.box)) continue;
    if (!n.fill) return null;
    if (n.fill[3] >= 1) return n.fill;
    const below = designUnder(design, n);
    return below && over(n.fill, below);
  }
  return [255, 255, 255, 1];
}
/** Drops layers nobody can see because an opaque layer lies on top, such as old versions left under the current one. */
function dropCovered(all) {
  const inside = (n, i) => { for (; n; n = all[n.p]) if (n.i === i) return true; return false; };
  const solid = (n) => { if (!(n.fill?.[3] >= 1) || n.kind === "text" || n.kind === "icon" || n.type === "ELLIPSE" || n.rotated) return false; for (let x = n; x; x = all[x.p]) if ((x.raw.opacity ?? 1) < 1 || (x.raw.blendMode && x !== n)) return false; return !n.raw.blendMode; };
  const lids = all.filter((n) => n.i > 0 && solid(n)), gone = new Set();
  // From the last layer back, so a parent goes only when everything in it is covered too.
  for (const n of [...all].reverse())
    if (n.i > 0 && n.kids.every((k) => gone.has(k)) && lids.some((l) => l.i > n.i && !inside(l, n.i) && covers(l.box, n.box))) gone.add(n.i);
  if (!gone.size) return all;
  const at = new Map(), kept = all.filter((n) => !gone.has(n.i));
  kept.forEach((n, i) => at.set(n.i, i));
  for (const n of kept) { n.kids = n.kids.filter((k) => at.has(k)).map((k) => at.get(k)); n.i = at.get(n.i); n.p = n.p < 0 ? -1 : at.get(n.p); }
  kept.covered = gone.size;
  return kept;
}

export function flattenDesign(tree) {
  const out = [];
  const visit = (n, parent, origin, isRoot) => {
    // The bridge may return an outdated color for a layer that uses a shared style; Figma draws the color of the style.
    const styled = n.fillStyleColor && n.fill && !n.fills && parseColor(n.fillStyleColor), stale = styled && !sameColor(styled, parseColor(n.fill)) ? `${n.fill} instead of ${n.fillStyleColor}` : null;
    if (stale) n = { ...n, fill: n.fillStyleColor };
    const x = isRoot ? 0 : origin.x + (n.x || 0), y = isRoot ? 0 : origin.y + (n.y || 0);
    const solids = (n.fills || []).filter((f) => f.visible !== false);
    const single = n.fill && n.type !== "TEXT" ? { color: n.fill, opacity: n.fillOpacity } : solids.length === 1 && solids[0].type === "SOLID" ? solids[0] : null;
    const mix = blend(solids), paint = mix || (single && parseColor(single.color));
    if (paint && !mix) paint[3] = single.opacity ?? 1;
    const d = {
      i: out.length, p: parent?.i ?? -1, id: n.id, name: n.name, type: n.type, raw: n, stale, kids: [],
      box: { x, y, w: n.width || 0, h: n.height || 0 },
      path: parent ? `${parent.path} / ${n.name}` : n.name,
      component: n.componentName || null,
      fill: paint, complexFill: (solids.length > 1 && !mix) || solids.some((f) => f.type !== "SOLID"),
      stroke: n.stroke ? parseColor(n.stroke) : null,
      image: !!n.hasImage && !(n.children || []).some((c) => c.type === "TEXT") && !(n.children || []).length,
      icon: !!n.isIcon || /^(VECTOR|BOOLEAN_OPERATION|STAR|POLYGON)$/.test(n.type),
      absolute: n.layoutPositioning === "ABSOLUTE", rotated: !!n.rotation,
      instance: n.type === "INSTANCE" ? n.name : parent?.instance || null,
    };
    if (n.type === "TEXT") { d.text = norm(n.content); d.kind = "text"; if (!d.text) return; }
    else if (d.icon) d.kind = "icon";
    else if (d.image) d.kind = "image";
    else d.kind = isContainer(d) ? "box" : "shape";
    d.visual = !!(d.fill || d.complexFill || d.stroke || n.cornerRadius || n.effects?.length);
    out.push(d);
    parent?.kids.push(d.i);
    if (d.kind === "icon" || d.kind === "image") return;
    const next = FRAMELESS.test(n.type) && !isRoot ? origin : { x, y };
    for (const c of n.children || []) visit(c, d, next, false);
  };
  visit(tree, null, { x: 0, y: 0 }, true);
  const shown = dropCovered(out);
  // A fill of the same color as what is behind it has no visible edge, so its size and padding mean nothing.
  for (const d of shown) if (d.i > 0 && d.kind === "box" && Math.min(d.box.w, d.box.h) > 1 && d.fill && !d.complexFill && !d.stroke && !d.raw.effects?.length) {
    const behind = designUnder(shown, d);
    if (behind && sameColor(over(d.fill, behind), behind)) d.visual = false;
  }
  return shown;
}

function prepareDom(dom) {
  const o = dom.root || { x: 0, y: 0 };
  const shift = (b) => b && { x: b.x - o.x, y: b.y - o.y, w: b.w, h: b.h };
  const nodes = dom.nodes.map((n) => ({ ...n, box: shift(n.box), textBox: shift(n.textBox), kids: [] }));
  nodes.forEach((n) => { if (n.p >= 0) nodes[n.p].kids.push(n.i); });
  return nodes;
}
const ancestors = (nodes, i) => { const a = []; for (let n = nodes[i]; n; n = nodes[n.p]) a.push(n.i); return a; };

/** design index -> { el, via } */
export function match(design, dom) {
  const m = new Map(), used = new Set();
  const put = (d, el, via) => { m.set(d.i, { el, via }); used.add(el.i); };
  for (const el of dom) for (const id of el.matchIds || []) {
    const d = design.find((x) => x.id === id);
    if (d) put(d, el, "manual");
  }
  const anchor = (d) => (d.raw.textAlign === "CENTER" ? 0.5 : d.raw.textAlign === "RIGHT" ? 1 : 0);
  const domText = dom.filter((n) => n.text);
  const gapTo = (d, el, dy = 0) => {
    const b = el.textBox || el.box, a = anchor(d);
    return { dx: Math.abs(d.box.x + d.box.w * a - (b.x + b.w * a)), dy: Math.abs(center(d.box).y + dy - center(b).y) };
  };
  // 1. identical text, nearest pair first
  const pairs = [];
  for (const d of design) if (d.kind === "text" && !m.has(d.i))
    for (const el of domText) if (!used.has(el.i) && key(el.text) === key(d.text)) {
      const g = gapTo(d, el);
      pairs.push([g.dx + g.dy, d, el]);
    }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, d, el] of pairs) if (!m.has(d.i) && !used.has(el.i)) put(d, el, "text");
  // The same text can also appear elsewhere, such as further down a list. A pair that is out of order
  // with most of the others is not the same item.
  for (;;) {
    const all = design.filter((d) => m.get(d.i)?.via === "text").map((d) => { const { el } = m.get(d.i); return { d, el, a: center(d.box).y, b: center(el.textBox || el.box).y }; });
    const wrong = (x) => all.filter((y) => Math.abs(x.a - y.a) > 8 && Math.abs(x.b - y.b) > 8 && (x.a < y.a) !== (x.b < y.b)).length;
    const [n, worst] = all.map((x) => [wrong(x), x]).sort((x, y) => y[0] - x[0])[0] || [0];
    if (all.length < 4 || n <= (all.length - 1) / 2) break;
    m.delete(worst.d.i); used.delete(worst.el.i);
  }
  // 2. different text in the same place (sample data), corrected by the drift of the nearest match
  const known = design.filter((d) => d.kind === "text" && m.has(d.i));
  const drift = (d) => {
    const near = known.map((k) => [Math.abs(center(k.box).y - center(d.box).y), k]).sort((a, b) => a[0] - b[0])[0]?.[1];
    if (!near) return 0;
    const b = m.get(near.i).el; return center(b.textBox || b.box).y - center(near.box).y;
  };
  const loose = [];
  for (const d of design) if (d.kind === "text" && !m.has(d.i)) {
    const dy0 = drift(d);
    for (const el of domText) if (!used.has(el.i)) {
      const g = gapTo(d, el, dy0);
      if (g.dx <= 32 && g.dy <= 24) loose.push([g.dx + g.dy + 2 * Math.abs((d.raw.fontSize || 0) - el.font.size), d, el]);
    }
  }
  loose.sort((a, b) => a[0] - b[0]);
  for (const [, d, el] of loose) if (!m.has(d.i) && !used.has(el.i)) put(d, el, "position");

  // 3. containers: the lowest common ancestor of their matched texts, or an ancestor holding the same texts
  const under = new Map();
  for (const d of design) if (d.kind === "text" && m.has(d.i)) for (const a of ancestors(design, d.i)) (under.get(a) || under.set(a, []).get(a)).push(m.get(d.i).el.i);
  const domCount = new Array(dom.length).fill(0);
  for (const d of design) if (d.kind === "text" && m.has(d.i)) for (const a of ancestors(dom, m.get(d.i).el.i)) domCount[a]++;
  if (!m.has(0)) put(design[0], dom[0], "root");
  const taken = new Set([...m.values()].map((x) => x.el.i));
  known.forEach((d) => taken.delete(m.get(d.i).el.i));
  design.forEach((d) => { if (d.kind === "text" && m.has(d.i)) taken.delete(m.get(d.i).el.i); });
  // Layers that draw something choose first, or an invisible wrapper could take the element that draws them.
  for (const d of [...design.filter((x) => x.visual), ...design.filter((x) => !x.visual)]) {
    if ((d.kind !== "box" && d.kind !== "shape") || m.has(d.i)) continue;
    const texts = under.get(d.i);
    if (!texts?.length) continue;
    let common = ancestors(dom, texts[0]);
    for (const t of texts.slice(1)) { const s = new Set(ancestors(dom, t)); common = common.filter((i) => s.has(i)); }
    const chain = common.filter((i) => domCount[i] === texts.length && !taken.has(i));
    if (!chain.length) continue;
    const cost = (i) => {
      const el = dom[i];
      let c = Math.min(Math.abs(el.box.w - d.box.w), 200) + Math.min(Math.abs(el.box.h - d.box.h), 200);
      if (d.fill && !(el.bg?.[3] > 0 || el.bgImage)) c += 60;
      if (d.stroke && !el.border && !el.shadows) c += 40;
      if (d.raw.cornerRadius && !el.radius) c += 20;
      if (!d.visual && (el.border || el.bg?.[3] > 0)) c += 30;
      return c;
    };
    // Outer design frames come first in the walk, so prefer the outermost element on ties.
    const best = chain.map((i) => [cost(i), dom[i].i]).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
    m.set(d.i, { el: dom[best[1]], via: "structure" });
    taken.add(best[1]);
  }
  // 4. nodes without text: nearest suitable element inside the matched parent
  const pool = dom.filter((n) => !n.text && !taken.has(n.i));
  const cands = [];
  for (const d of design) {
    if (m.has(d.i) || d.kind === "text" || (!d.visual && d.kind !== "icon" && d.kind !== "image")) continue;
    if (under.get(d.i)?.length) continue;
    const p = ancestors(design, d.i).slice(1).find((a) => m.has(a));
    const host = m.get(p).el, from = design[p].box;
    // Nothing can be placed inside a field, so its icons and buttons are next to it.
    const scope = /^(input|select|textarea)$/.test(host.tag) && host.p >= 0 ? host.p : host.i;
    for (const el of pool) {
      if (!ancestors(dom, el.i).includes(scope) || el.i === host.i) continue;
      if (d.kind === "icon" && !el.media && !el.bgImage) continue;
      if (d.kind === "image" && !el.media && !el.bgImage) continue;
      if (d.kind !== "icon" && d.kind !== "image" && !(el.bg?.[3] > 0 || el.border || el.bgImage || el.shadows || el.media)) continue;
      const c1 = center(d.box), c2 = center(el.box);
      // Measure from whichever edge of the parent is closer, so width changes do not break the match.
      const off = (axis, size) => Math.min(
        Math.abs(c1[axis] - from[axis] - (c2[axis] - host.box[axis])),
        Math.abs(from[axis] + from[size] - c1[axis] - (host.box[axis] + host.box[size] - c2[axis])));
      const cost = off("x", "w") + off("y", "h") + (Math.abs(d.box.w - el.box.w) + Math.abs(d.box.h - el.box.h)) / 2;
      if (cost <= Math.max(48, Math.min(d.box.w, d.box.h) * 0.5)) cands.push([cost, d, el]);
    }
  }
  cands.sort((a, b) => a[0] - b[0]);
  for (const [, d, el] of cands) if (!m.has(d.i) && !taken.has(el.i)) { m.set(d.i, { el, via: "geometry" }); taken.add(el.i); }
  return m;
}

/** The shared component that rendered this element, if any. */
export function sharedOwner(el, dom, config) {
  const shared = config?.sharedComponents || [];
  const byName = (n) => shared.find((c) => compact(c.name) === compact(n));
  if (el.owners?.length) {
    // With exact owners the first name wrote the element; a shared component may itself be built from smaller ones.
    for (const o of el.owners) { const c = byName(o.name); if (c) return { name: c.name, path: c.path, exact: !!el.ownersExact }; }
    if (el.ownersExact) return null;
  }
  for (let n = el; n; n = dom[n.p]) {
    const c = shared.find((s) => s.selector && (n.cls || "").split(/\s+/).includes(s.selector.replace(/^\./, "")));
    if (c) return { name: c.name, path: c.path, exact: false };
    const kit = (config?.uiKitPrefixes || []).find((p) => (n.cls || "").split(/\s+/).some((x) => x.startsWith(p)));
    if (kit) return { name: `UI kit (${kit}*)`, path: null, exact: false };
  }
  return null;
}

export function compare(designData, domData, config = {}, meta = {}) {
  const tol = config.tolerance ?? 1;
  const design = flattenDesign(designData.tree);
  const dom = prepareDom(domData);
  const m = match(design, dom);
  const findings = [], notes = [];

  const age = config.age, ageAt = (el, styleOnly) => ageOf(el, dom, age, config.sharedComponents, styleOnly);
  /** Spacing is also new when the styles of the container are, or when the element before it is. */
  const ageFor = (el, { host, before } = {}) => {
    const all = [ageAt(el), before && ageAt(before), host && ageAt(host, !age?.selectors)].filter(Boolean);
    return all.includes("new") ? "new" : all[0] || null;
  };
  const add = (d, el, property, expected, actual, extra = {}) => {
    const owner = el && !extra.outside ? sharedOwner(el, dom, config) : null;
    const delta = extra.delta ?? null;
    let category = extra.category || (owner ? "confirm" : "bug");
    const f = {
      id: crypto.createHash("sha1").update([meta.screen, meta.state, d?.id, extra.other, property].join("|")).digest("hex").slice(0, 8),
      category, severity: extra.severity || (delta == null ? "medium" : Math.abs(delta) > 8 ? "high" : Math.abs(delta) > 3 ? "medium" : "low"),
      property, design: expected, actual, delta: delta == null ? null : Math.round(delta * 100) / 100,
      node: d && { id: d.id, name: d.name, path: d.path, component: d.instance, box: d.box },
      element: el && { selector: el.sel, box: el.box, cls: el.cls, source: el.source, owners: el.owners?.slice(0, 4), via: m.get(d?.i)?.via, outOfView: el.outOfView },
      sharedComponent: owner, note: extra.note,
    };
    if (f.category === "confirm") {
      const ok = (config.approvedDeviations || []).find((a) => compact(a.component) === compact(owner?.name || "") && a.property === property && a.design === expected && a.actual === actual);
      if (ok) { f.category = "approved"; f.note = ok.decision; }
    }
    // Never hidden, only listed apart. An element that cannot be traced stays a bug.
    if (el && age && (f.category === "bug" || f.category === "confirm")) {
      f.age = ageFor(el, extra);
      if (f.age === "old") f.category = "existing";
    }
    findings.push(f);
  };

  const root = design[0], rootEl = m.get(0).el;
  if (Math.abs(root.box.w - rootEl.box.w) > tol)
    notes.push(`The design frame is ${root.box.w}px wide but the measured area is ${rootEl.box.w}px. Set the viewport or --root to match before trusting the measurements.`);
  if (design.covered) notes.push(`${design.covered} design layer(s) are completely covered by other layers and were left out.`);
  if (design.some((d) => d.raw.childCount && !d.raw.children)) notes.push("The design tree was cut off in some deep branches.");

  const thin = new Set();
  const bgUnder = (i) => { for (let n = dom[i]; n; n = dom[n.p]) if (n.bg?.[3] > 0) return n.bg[3] < 1 && n.p >= 0 ? over(n.bg, bgUnder(n.p)) : n.bg; return [255, 255, 255, 1]; };
  const looksSame = (a, b, base) => sameColor(a, b) || ((a[3] < 1 || b[3] < 1) && sameColor(over(a, base), over(b, base)));

  // Box used for spacing. Invisible wrappers count as the content inside them, because the same
  // gap may be built with margin, padding or gap in code.
  const content = (d) => d.kids.map((i) => design[i]).flatMap((k) => (m.has(k.i) ? [k] : k.kind === "box" && !k.visual ? content(k) : []));
  const dBox = (d) => {
    if (d.kind === "text" || d.visual || d.kind !== "box") return [d.box];
    const kids = content(d);
    if (!kids.length) return [d.box];
    return [union(kids.map((k) => dBox(k)[0]))];
  };
  const eBox = (d) => {
    const { el } = m.get(d.i);
    if (d.kind === "text") return el.textBox ? [el.textBox, { ...el.box, y: el.textBox.y, h: el.textBox.h }] : [el.box];
    if (d.kind === "icon") return [iconBox(d, el)];
    if (d.visual || d.kind !== "box") return [el.box];
    const kids = content(d);
    if (!kids.length) return [el.box];
    return [union(kids.map((k) => eBox(k)[0]))];
  };
  // The bridge drops the unit of letter-spacing: 4% arrives as 4. Work it out from how wide the text is drawn.
  const units = new Map();
  for (const d of design) {
    const r = d.raw, ls = r.letterSpacing, n = [...(d.text || "")].length;
    if (!ls || !r.fontSize || n < 3 || d.box.h > r.fontSize * 2.4 || !/WIDTH_AND_HEIGHT/.test(r.textAutoResize || "")) continue;
    const asPx = ls * n, asPct = (ls / 100) * r.fontSize * n, el = m.get(d.i)?.via === "text" ? m.get(d.i).el : null;
    const cjk = (d.text.match(/[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/g) || []).length;
    const natural = el?.lines === 1 && el.textBox && Math.abs(el.font.size - r.fontSize) < 0.1 ? el.textBox.w - (el.font.spacing || 0) * n : cjk === n ? n * r.fontSize * 0.95 : null;
    // Too close to call when both readings give nearly the same width.
    if (natural == null || Math.abs(asPx - asPct) < Math.max(6, d.box.w * 0.08)) continue;
    units.set(`${ls}|${r.fontSize}`, Math.abs(d.box.w - natural - asPx) < Math.abs(d.box.w - natural - asPct) ? "px" : "%");
  }
  const spacingOf = (ls, size) => { const u = units.get(`${ls}|${size}`), pct = (ls / 100) * size; return !ls ? [0] : u === "px" ? [ls] : u === "%" ? [pct] : [ls, pct]; };
  // Opacity multiplies down the tree on both sides, so only the outermost difference is reported.
  const opacityOf = (i) => ancestors(design, i).reduce((a, k) => a * (design[k].raw.opacity ?? 1), 1);
  const faded = new Set();
  const underFaded = (d) => ancestors(design, d.i).some((i) => faded.has(i));
  const near = (a, b) => Math.abs(a - b) <= 0.02;
  const layered = (n) => (n.children || []).some((c) => c.opacity != null || c.fillOpacity != null || layered(c));
  /** Reports a wrong opacity and returns both colors as they should be compared. */
  const fade = (d, el, want, got) => {
    const a = opacityOf(d.i), b = el.opacity ?? 1, times = (c, k) => c && [...c.slice(0, 3), c[3] * k];
    if (near(a, b) || underFaded(d) || (d.kind === "icon" && layered(d.raw))) return [want, got];
    // The same look may be built with a transparent color instead of opacity.
    if (want && got?.[3] > 0 && near(want[3] * a, got[3] * b)) return [times(want, a), times(got, b)];
    add(d, el, "Opacity", `${Math.round(a * 100)}%`, `${Math.round(b * 100)}%`);
    faded.add(d.i);
    return [want, got];
  };
  const lineBreaks = [];
  const boxed = new Set([...m].filter(([i]) => design[i].kind !== "text").map(([, x]) => x.el.i));
  /** The design draws nothing here, but the page may paint a background. */
  const extraBackground = (d, el) => {
    if (d.i === 0 || d.raw.hasImage || (d.kind === "text" && boxed.has(el.i))) return;
    // A layer inside may play the part of the background.
    const inner = design.filter((x) => x.i !== d.i && x.kind !== "text" && ancestors(design, x.i).includes(d.i) && Math.abs(x.box.w - el.box.w) <= 8 && Math.abs(x.box.h - el.box.h) <= 8);
    if (el.bgImage) { if (d.kind !== "text" && !inner.some((x) => x.complexFill || x.raw.hasImage) && designUnder(design, d)) add(d, el, "Background color", "none", "image or gradient", { severity: "high" }); return; }
    if (!(el.bg?.[3] > 0) || inner.some((x) => x.complexFill || x.raw.hasImage || (x.fill && sameColor(x.fill, el.bg)))) return;
    const want = designUnder(design, d), got = over(el.bg, el.p >= 0 ? bgUnder(el.p) : [255, 255, 255, 1]);
    if (want && !sameColor(want, got)) add(d, el, "Background color", "none", toHex(el.bg), { severity: "high" });
  };
  const partOfText = new Set();
  /** Text with several styles: each run is compared with the element that draws it. */
  const segments = (d, el) => {
    const inside = dom.filter((n) => n.text && n.font && ancestors(dom, n.i).includes(el.i));
    for (const [k, g] of d.raw.segments.entries()) {
      const want = key(g.characters);
      if (!want) continue;
      const hit = inside.find((n) => n.i !== el.i && !partOfText.has(n.i) && key(n.text) === want) || (key(el.text).includes(want) ? el : null);
      if (!hit) { notes.push(`"${norm(g.characters).slice(0, 40)}" in "${d.path}" has its own style but was not found on the page, so its style was not checked.`); continue; }
      if (hit !== el) partOfText.add(hit.i);
      const f = hit.font, of = `of "${norm(g.characters).slice(0, 30)}"`, x = { other: `run${k}` };
      if (g.fontFamily && compact(g.fontFamily) !== familyOf(f.family)) add(d, hit, `Font ${of}`, g.fontFamily, f.family, { ...x, severity: "high" });
      if (g.fontWeight && weightOf(g.fontWeight) !== f.weight) add(d, hit, `Font weight ${of}`, String(weightOf(g.fontWeight)), String(f.weight), x);
      if (g.fontSize && Math.abs(g.fontSize - f.size) > 0.1) add(d, hit, `Font size ${of}`, px(g.fontSize), px(f.size), x);
      // The bridge gives no opacity for a run, so a transparent color is accepted if its base color or its look is right.
      const ink = g.fill && parseColor(g.fill);
      if (ink && !f.clipText && !sameColor(ink, [...f.color.slice(0, 3), 1]) && !sameColor(ink, over(f.color, bgUnder(hit.i)))) add(d, hit, `Text color ${of}`, toHex(ink), toHex(f.color), { ...x, severity: "high" });
    }
  };
  const best = (values, want) => values.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));

  let shadowSeen = false, snapped = false;
  for (const d of design) {
    const hit = m.get(d.i);
    if (!hit) continue;
    const { el } = hit, r = d.raw;
    if (d.kind === "text") {
      const f = el.font;
      if (hit.via === "position") add(d, el, "Text content", d.text.slice(0, 120), el.text.slice(0, 120), { category: "content", severity: "low", note: "Matched by position. This may just be sample data." });
      else if (norm(el.text) !== d.text) add(d, el, "Letter case", d.text.slice(0, 120), el.text.slice(0, 120), { severity: "low" });
      extraBackground(d, el);
      if (!f) continue;
      const mixed = r.mixedStyles || {};
      if (r.fontFamily && !mixed.font) {
        if (compact(r.fontFamily) !== familyOf(f.family)) add(d, el, "Font", r.fontFamily, f.family, { severity: "high" });
        else if (!f.available) add(d, el, "Font", r.fontFamily, `${f.family} (declared but failed to load)`, { severity: "high" });
        const w = weightOf(r.fontWeight);
        if (w !== f.weight) add(d, el, "Font weight", String(w), String(f.weight));
      }
      if (r.fontSize && !mixed.fontSize && Math.abs(r.fontSize - f.size) > 0.1) add(d, el, "Font size", px(r.fontSize), px(f.size), { severity: Math.abs(r.fontSize - f.size) > 2 ? "high" : "medium" });
      const lh = typeof r.lineHeight === "number" ? r.lineHeight : /%$/.test(r.lineHeight || "") ? (parseFloat(r.lineHeight) / 100) * r.fontSize : null;
      if (lh && f.lineHeight && Math.abs(lh - f.lineHeight) > 0.6) add(d, el, "Line height", px(lh), px(f.lineHeight), { delta: f.lineHeight - lh });
      else if (lh && !f.lineHeight && f.normal) {
        // "normal" depends on the font. The glyph box and the content box both estimate it.
        const real = best(f.normal, lh);
        if (Math.abs(real - lh) > 1) add(d, el, "Line height", px(lh), `normal (about ${px(real)})`, { delta: real - lh });
      }
      const ls = r.letterSpacing || 0, want = !mixed.letterSpacing && r.fontSize ? spacingOf(ls, r.fontSize) : null;
      if (want && !want.some((v) => Math.abs(v - (f.spacing || 0)) <= 0.02))
        add(d, el, "Letter spacing", want.length > 1 ? `${px(want[0])} or ${px(want[1])} (Figma does not say px or %)` : px(want[0]), px(f.spacing || 0), { severity: "low", delta: want.length > 1 ? undefined : (f.spacing || 0) - want[0] });
      const mix = blend((r.fills || []).filter((x) => x.visible !== false)), ink = mix || (r.fill && parseColor(r.fill));
      if (ink && !r.segments && (!r.fills || mix) && !f.clipText) {
        // A wrong opacity on the block around the text is already reported there.
        const own = underFaded(d), got = [...f.color.slice(0, 3), f.color[3] * (own ? 1 : el.opacity ?? 1)];
        ink[3] = (mix ? mix[3] : r.fillOpacity ?? 1) * (own ? 1 : opacityOf(d.i));
        if (!looksSame(ink, got, bgUnder(el.i))) add(d, el, "Text color", toHex(ink), toHex(got), { severity: "high" });
      }
      else if (!ink && !r.segments && !r.fills) notes.push(`The text color of "${d.path}" could not be read from Figma (it may use several colors), so it was not checked.`);
      if (r.segments) segments(d, el);
      for (const [label, name, re] of [["Underline", "UNDERLINE", /underline/], ["Strikethrough", "STRIKETHROUGH", /line-through/]]) {
        const want = r.textDecoration === name, got = re.test(f.decoration || "");
        if (want !== got) add(d, el, label, want ? "yes" : "no", got ? "yes" : "no", { severity: "low" });
      }
      if (el.lines && r.fontSize && hit.via === "text") {
        const lines = Math.max(1, Math.round(d.box.h / (lh || r.fontSize * 1.21)));
        if (lines !== el.lines && /WIDTH_AND_HEIGHT|HEIGHT/.test(r.textAutoResize || "HEIGHT")) add(d, el, "Text lines", String(lines), String(el.lines));
        else if (el.lineTexts && norm(el.text) === d.text) {
          // Figma gives only the breaks that were typed; where it wraps by itself is seen in the picture alone.
          const typed = String(r.content).split(/[\n\u2028]/).map(norm).filter(Boolean), bare = (s) => s.replace(/\s/g, "");
          if (typed.length === lines && el.lineTexts.length === lines) { if (typed.some((s, k) => bare(s) !== bare(el.lineTexts[k]))) add(d, el, "Line breaks", typed.join(" ⏎ ").slice(0, 160), el.lineTexts.join(" ⏎ ").slice(0, 160)); }
          else lineBreaks.push({ node: d.id, name: d.name, selector: el.sel, lines: el.lineTexts });
        }
        if (el.shortened && norm(el.text) === d.text && !(r.textTruncation && r.textTruncation !== "DISABLED")) add(d, el, "Shortened text", "shown in full", "cut short with an ellipsis");
      }
      continue;
    }
    const sized = d.i !== 0 && !d.rotated && (d.visual || d.kind === "icon" || d.kind === "image");
    // A box that hugs its text is as wide as the glyphs; its padding is checked instead.
    const lay = r.layout, hugsText = lay && (lay.mode === "HORIZONTAL" ? lay.primarySizing : lay.counterSizing) === "AUTO" && design.some((x) => x.kind === "text" && ancestors(design, x.i).includes(d.i));
    const boxOf = d.kind === "icon" ? iconBox(d, el) : el.box;
    if (sized) for (const [k, label] of [["w", "Width"], ["h", "Height"]]) {
      if (k === "w" && hugsText) continue;
      const delta = boxOf[k] - d.box[k];
      // Bridge sizes are rounded to whole pixels.
      if (Math.abs(delta) > tol + 0.01) add(d, el, label, px(d.box[k]), px(boxOf[k]), { delta });
    }
    if (d.kind === "icon") {
      const [paint, got] = fade(d, el, d.fill || d.stroke, el.paint);
      if (paint && got?.[3] > 0 && !sameColor(paint, got)) add(d, el, "Icon color", toHex(paint), toHex(got));
      continue;
    }
    if (d.kind === "image") { fade(d, el); cornerCheck(d, el); continue; }
    const [fill, bg] = d.visual || d.fill ? fade(d, el, d.fill, el.bg) : [d.fill, el.bg];
    if (d.fill && Math.min(d.box.w, d.box.h) <= 1 && d.kids.length) thin.add(d.i);
    else if (d.fill) {
      const got = bg[3] > 0 ? bg : bgUnder(el.i);
      const under = el.p >= 0 ? bgUnder(el.p) : [255, 255, 255, 1];
      if (!el.bgImage && !looksSame(fill, got, under)) add(d, el, "Background color", toHex(fill), toHex(got), { severity: "high" });
      else if (el.bgImage) add(d, el, "Background color", toHex(d.fill), "image or gradient");
    } else if (d.complexFill) notes.push(`"${d.path}" uses a gradient or several fills and needs a visual check (${el.sel}).`);
    else extraBackground(d, el);
    if (d.stroke) {
      const width = typeof r.strokeWeight === "number" ? r.strokeWeight : null; // "mixed" when the sides differ
      const ring = el.shadows?.find((s) => !s.x && !s.y && !s.blur && s.spread);
      const sides = el.border || Array(4).fill(ring ? ring.spread : 0);
      const show = (v) => (new Set(v).size === 1 ? px(v[0]) : `${v.map(px).join(" ")} (top right bottom left)`);
      if (width == null) {
        // The bridge gives no width when the sides differ. Browsers draw 1.5px as 1px on a normal screen, see below.
        if (!sides.some(Boolean)) add(d, el, "Border width", "a border", px(0));
        else notes.push(`The border width of "${d.path}" differs per side in Figma and could not be read, so it was not checked (${el.sel}).`);
      } else if (r.type === "LINE" ? Math.abs(width - Math.max(...sides)) > 0.3 : sides.some((v) => Math.abs(width - v) > 0.3 && !(width > 1 && v === Math.floor(width)))) add(d, el, "Border width", px(width), show(sides));
      if (width > 1 && width % 1 && sides.some((v) => v === Math.floor(width))) snapped = true;
      const c = el.border ? el.borderColor : ring?.color;
      if (c && !looksSame(d.stroke, c, bgUnder(el.i))) add(d, el, "Border color", toHex(d.stroke), toHex(c));
    } else if (el.border && !r.strokes && d.visual) add(d, el, "Border width", "no border", px(Math.max(...el.border)));
    cornerCheck(d, el);
    const shadows = (r.effects || []).filter((e) => /DROP_SHADOW|INNER_SHADOW/.test(e.type));
    const got = (el.shadows || []).filter((s) => s.x || s.y || s.blur);
    if (shadows.length !== got.length) add(d, el, "Shadow", shadows.length ? `${shadows.length} layer(s)` : "none", got.length ? `${got.length} layer(s)` : "none");
    else if (shadows.length) {
      const f = (s) => s.map((x) => x.filter((v) => v !== "").join(" ")).sort().join(" | ");
      const a = f(shadows.map((e) => [e.offset?.x || 0, e.offset?.y || 0, e.radius || 0, e.spread || 0, /INNER/.test(e.type) ? "inset" : ""])), b = f(got.map((s) => [s.x, s.y, s.blur, s.spread, s.inset ? "inset" : ""]));
      if (a !== b) add(d, el, "Shadow", a, b, { severity: "low", note: "x y blur spread" });
      else {
        // The bridge drops the opacity of a shadow, so only its base color can be compared.
        const by = (x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0), hex = (c) => c && toHex([...c.slice(0, 3), 1]);
        const want = shadows.map((e) => ({ k: [e.offset?.x || 0, e.offset?.y || 0, e.radius || 0, e.spread || 0].join(" "), c: parseColor(e.color) })).sort(by), have = got.map((s) => ({ k: [s.x, s.y, s.blur, s.spread].join(" "), c: s.color })).sort(by);
        if (want.some((x, i) => x.c && have[i].c && !sameColor([...x.c.slice(0, 3), 1], [...have[i].c.slice(0, 3), 1]))) add(d, el, "Shadow color", want.map((x) => hex(x.c)).join(" | "), have.map((x) => toHex(x.c)).join(" | "));
        shadowSeen = true;
      }
    }
    spacing(d, el);
  }
  if (designData.tree.stylesUnread) notes.push(`${designData.tree.stylesUnread} shared color style(s) could not be read from Figma, so the design color of layers using them may be outdated.`);
  const stale = new Set(design.map((d) => d.stale).filter(Boolean));
  if (stale.size) notes.push(`Figma returned an outdated color for layers that use a shared style (${[...stale].join(", ")}). The color of the style was used.`);
  if (snapped) notes.push("Some borders are a fraction of a pixel wide in the design. The browser rounds them down when measuring, so check the width in the code.");
  if (shadowSeen) notes.push("Shadow opacity was not checked: the Figma bridge does not provide it. Compare the shadows in the screenshots.");

  /** An icon layer may include its padding, which the code puts on a wrapper. Used only if the drawing inside has the right size too. */
  function iconBox(d, el) {
    const fits = (b, w, h) => Math.abs(b.w - w) <= tol && Math.abs(b.h - h) <= tol;
    const holds = (n) => (n.children || []).some((c) => fits(el.box, c.width, c.height) || holds(c));
    if (fits(el.box, d.box.w, d.box.h) || !holds(d.raw)) return el.box;
    for (let n = dom[el.p], from = el.i; n && n.kids.length === 1 && n.kids[0] === from && !n.text; from = n.i, n = dom[n.p]) if (fits(n.box, d.box.w, d.box.h)) return n.box;
    return el.box;
  }
  function cornerCheck(d, el) {
    const c = d.type === "ELLIPSE" ? 1e4 : d.raw.cornerRadius;
    const want = typeof c === "object" && c ? [c.tl, c.tr, c.br, c.bl] : Array(4).fill(c || 0);
    if (!d.visual && !c) return;
    const cap = (v, b) => Math.min(v, Math.min(b.w, b.h) / 2);
    const a = want.map((v) => cap(v, d.box)), b = (el.radius || [0, 0, 0, 0]).map((v) => cap(v, el.box));
    if (a.some((v, i) => Math.abs(v - b[i]) > tol)) add(d, el, "Corner radius", d.type === "ELLIPSE" ? "round" : want.map(px).join(" ").replace(/^(\S+)( \1){3}$/, "$1"), (el.radius || [0, 0, 0, 0]).map(px).join(" ").replace(/^(\S+)( \1){3}$/, "$1"));
  }

  function spacing(d, el) {
    const layout = d.raw.layout;
    const kids = d.kids.map((i) => design[i]).filter((k) => !k.absolute && !k.rotated);
    const ok = kids.filter((k) => m.has(k.i));
    if (!ok.length) return;
    const horizontal = layout?.mode === "HORIZONTAL";
    const [ax, len, cx, clen] = horizontal ? ["x", "w", "y", "h"] : ["y", "h", "x", "w"];
    const slack = (...ks) => (ks.some((k) => k.kind === "box" && !k.visual) ? 1 : 0); // rounding of nested wrappers
    if (layout && !layout.wrap && layout.mode !== "GRID") {
      const before = findings.length;
      for (let i = 1; i < kids.length; i++) {
        const a = kids[i - 1], b = kids[i];
        if (!m.has(a.i) || !m.has(b.i)) continue;
        const da = dBox(a)[0], db = dBox(b)[0];
        const direct = !slack(a, b) && layout.align !== "SPACE_BETWEEN";
        const want = direct ? layout.itemSpacing : db[ax] - (da[ax] + da[len]);
        if (layout.align === "SPACE_BETWEEN") continue; // see evenGaps
        // Fixed-width text: the free space after the glyphs is not a gap.
        if (horizontal && a.kind === "text" && !/WIDTH/.test(a.raw.textAutoResize || "")) continue;
        const got = best(eBox(a).flatMap((p) => eBox(b).map((q) => q[ax] - (p[ax] + p[len]))), want);
        if (Math.abs(got - want) > tol + slack(a, b) + 0.05)
          add(b, m.get(b.i).el, `Gap to "${a.name}"`, px(want), px(got), { delta: got - want, other: a.id, ...blame(a, b, el) });
      }
      const fixedText = horizontal && kids.some((k) => k.kind === "text" && !/WIDTH/.test(k.raw.textAutoResize || ""));
      if (ok.length === kids.length && kids.length > 2 && !fixedText) {
        if (layout.align === "SPACE_BETWEEN") evenGaps(); else if (findings.length === before) total();
      }
    }
    /** The gaps depend on the content, but they must be as even as in the design. */
    function evenGaps() {
      const list = (f) => kids.slice(1).map((k, i) => { const p = f(kids[i])[0], q = f(k)[0]; return q[ax] - (p[ax] + p[len]); });
      const mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
      const a = list(dBox), b = list(eBox), ma = mean(a), mb = mean(b);
      const i = b.findIndex((g, k) => Math.abs(g - mb - (a[k] - ma)) > tol + slack(kids[k], kids[k + 1]) + 1);
      if (i < 0) return;
      const want = mb + a[i] - ma;
      add(kids[i + 1], m.get(kids[i + 1].i).el, `Gap to "${kids[i].name}"`, px(want), px(b[i]), { delta: b[i] - want, other: kids[i].id, note: "The items should be evenly spaced.", ...blame(kids[i], kids[i + 1], el) });
    }
    /** Errors too small to report one by one can still add up along a list. */
    function total() {
      const a = kids[0], b = kids.at(-1), start = (f, k) => f(k)[0][ax];
      let want = start(dBox, b) - start(dBox, a), got = start(eBox, b) - start(eBox, a);
      if (horizontal) { // text widths differ slightly between renderers, so only the gaps are added up
        const sum = (f) => kids.slice(1).reduce((t, k, i) => t + f(k)[0][ax] - f(kids[i])[0][ax] - f(kids[i])[0][len], 0);
        want = kids.some((k) => slack(k)) ? sum(dBox) : layout.itemSpacing * (kids.length - 1); got = sum(eBox);
      } else if (kids.slice(0, -1).some((k) => Math.abs(dBox(k)[0][len] - eBox(k)[0][len]) > tol + slack(k) + 0.05)) return; // a different height explains it
      if (Math.abs(got - want) > tol + 1.05) add(b, m.get(b.i).el, `Total offset from "${a.name}"`, px(want), px(got), { delta: got - want, other: a.id, note: `Each step is within ${tol}px, but the differences add up over ${kids.length} items.`, ...blame(a, b, el) });
    }
    if (d.i !== 0 && !d.visual) return;
    const first = ok[0] === kids[0] ? kids[0] : null, last = ok.at(-1) === kids.at(-1) ? kids.at(-1) : null;
    const inner = (k, axis, size, label1, label2, both) => {
      const db = dBox(k)[0], ebs = eBox(k);
      const checks = both === "start" ? [0] : both === "end" ? [1] : both === "center" ? [0.5] : [0];
      for (const t of checks) {
        const want = t === 1 ? d.box[axis] + d.box[size] - db[axis] - db[size] : db[axis] + db[size] * t - d.box[axis] - d.box[size] * t;
        const got = best(ebs.map((b) => (t === 1 ? el.box[axis] + el.box[size] - b[axis] - b[size] : b[axis] + b[size] * t - el.box[axis] - el.box[size] * t)), want);
        if (Math.abs(got - want) > tol + slack(k) + (t === 0.5 ? 0.5 : 0.05))
          add(k, m.get(k.i).el, t === 0.5 ? `${axis === "x" ? "Horizontal" : "Vertical"} centering in "${d.name}"` : `${t ? label2 : label1} in "${d.name}"`, px(want), px(got), { delta: got - want, other: d.id, ...blame(k, k, el) });
      }
    };
    const names = { x: ["Left spacing", "Right spacing"], y: ["Top spacing", "Bottom spacing"] };
    if (layout && layout.mode !== "GRID") {
      const a = layout.align;
      const hugs = layout.primarySizing === "AUTO";
      if (first && (hugs || (a !== "CENTER" && a !== "MAX"))) inner(first, ax, len, ...names[ax], "start");
      if (!hugs && a === "CENTER" && ok.length === 1 && kids.length === 1) inner(ok[0], ax, len, ...names[ax], "center");
      if (last && d.i !== 0 && (hugs || a === "MAX" || a === "SPACE_BETWEEN") && !(horizontal && last.kind === "text" && !/WIDTH/.test(last.raw.textAutoResize || ""))) inner(last, ax, len, ...names[ax], "end");
      if (!layout.wrap) for (const k of ok) {
        const t = k.kind === "text" && cx === "x" ? { CENTER: "center", RIGHT: "end" }[k.raw.textAlign] : null;
        inner(k, cx, clen, ...names[cx], t || { CENTER: "center", MAX: "end" }[layout.crossAlign] || "start");
      }
    } else if (!layout) for (const k of ok) for (const [axis, size] of [["x", "w"], ["y", "h"]]) {
      const t = k.kind === "text" && axis === "x" ? { CENTER: "center", RIGHT: "end" }[k.raw.textAlign] : null;
      inner(k, axis, size, ...names[axis], t || "start");
    }
  }
  /** Spacing belongs to whoever wrote the container. */
  function blame(a, b, host) {
    const owner = sharedOwner(host, dom, config);
    const inside = sharedOwner(m.get(b.i).el, dom, config);
    return { host, before: a === b ? null : m.get(a.i).el, ...(owner && inside ? {} : { outside: true }) };
  }

  if (thin.size) notes.push(`${thin.size} thin line(s) made of several layers (${[...new Set([...thin].map((i) => `"${design[i].name}"`))].join(", ")}): Figma sizes are rounded to 1px, so compare thickness and color in the screenshots.`);

  // Nodes with no counterpart. Only the outermost one is reported.
  const missing = [];
  for (const d of design) {
    if (m.has(d.i) || (d.kind === "box" && !d.visual) || missing.some((x) => ancestors(design, d.i).includes(x.i)) || ancestors(design, d.i).some((i) => thin.has(i))) continue;
    // A layer with the same color as what is behind it cannot be seen, so nothing is missing.
    const behind = d.fill && !d.complexFill && !d.stroke && !d.raw.effects?.length && (d.kind === "box" || d.kind === "shape") && designUnder(design, d);
    if (behind && sameColor(over(d.fill, behind), behind)) continue;
    missing.push(d);
    const strong = d.kind === "text";
    add(d, null, "Missing element", strong ? `Text "${d.text.slice(0, 80)}"` : `${{ icon: "Icon", image: "Image" }[d.kind] || "Block"} "${d.name}" ${d.box.w}×${d.box.h}`, "not found",
      { severity: strong ? "high" : "medium", note: "Check the screenshots before concluding: it may just not have been matched." });
  }
  const seen = new Set([...m.values()].map((x) => x.el.i));
  const extras = dom.filter((n) => n.text && !seen.has(n.i) && !partOfText.has(n.i)).map((n) => ({ text: n.text.slice(0, 80), selector: n.sel }));
  // An icon may be matched through its wrapper or a part of it, so neither side of a match counts as extra.
  const drawn = new Set([...m].filter(([i]) => ["icon", "image", "shape"].includes(design[i].kind)).map(([, x]) => x.el.i));
  const holdsMatch = new Set([...seen].flatMap((i) => ancestors(dom, i)));
  const pictures = dom.filter((n) => n.media && !n.text && !holdsMatch.has(n.i) && !ancestors(dom, n.i).slice(1).some((i) => drawn.has(i) || dom[i].media));
  const visible = design.filter((d) => d.kind === "text" || d.visual || d.kind === "icon" || d.kind === "image");
  for (const x of extras.slice(0, 10)) {
    const el = dom.find((n) => n.sel === x.selector);
    findings.push({ id: crypto.createHash("sha1").update([meta.screen, meta.state, x.selector, "extra"].join("|")).digest("hex").slice(0, 8), category: "content", severity: "low", property: "Extra element", design: "none", actual: `Text "${x.text}"`, delta: null, node: { name: x.text.slice(0, 30) }, element: { selector: x.selector, box: el?.box, source: el?.source, owners: el?.owners?.slice(0, 4) }, note: "On the page but not in the design. The page may just have more data than the sample." });
  }
  for (const n of pictures.slice(0, 10))
    findings.push({ id: crypto.createHash("sha1").update([meta.screen, meta.state, n.sel, "extra"].join("|")).digest("hex").slice(0, 8), category: "content", severity: "low", property: "Extra element", design: "none", actual: `Icon or image ${Math.round(n.box.w)}×${Math.round(n.box.h)}`, delta: null, node: { name: n.tag }, element: { selector: n.sel, box: n.box, source: n.source, owners: n.owners?.slice(0, 4) }, note: "On the page but not matched to the design. Check the screenshots." });
  if (pictures.length > 10) notes.push(`The page has ${pictures.length} icons or images that are not in the design; the table lists only the first 10.`);
  if (extras.length > 10) notes.push(`The page has ${extras.length} pieces of text that are not in the design; the table lists only the first 10.`);
  if (lineBreaks.length) notes.push(`${lineBreaks.length} text(s) wrap over several lines. Figma does not say where they break, so compare the line breaks in the screenshots.`);
  const long = domData.longText && { ...domData.longText, found: domData.longText.found.map((f) => ({ id: crypto.createHash("sha1").update([meta.screen, meta.state, f.sel, "long"].join("|")).digest("hex").slice(0, 8), ...f, age: age ? ageOf(dom.find((n) => n.sel === f.sel), dom, age, config.sharedComponents) : null })) };
  if (long?.skipped) notes.push(`${long.skipped} text(s) were not tried with longer content, because the page has too many.`);
  const rank = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const count = (c) => findings.filter((f) => f.category === c).length;
  if (domData.pseudoSkipped) notes.push(`${domData.pseudoSkipped} ::before/::after decoration(s) could not be measured. Check them in the screenshots.`);
  if (age && !age.selectors && !age.names) notes.push(`No UI file changed on this branch compared with ${age.base}, so old code could not be told apart. Use --base <branch> or --new <selector>.`);
  return {
    ...meta, ...(age && { age: age.selectors ? { selectors: age.selectors } : { base: age.base, files: age.files } }), frame: { id: designData.tree.id, name: designData.tree.name }, passes: 1, viewport: domData.viewport, origin: domData.root && { x: domData.root.x, y: domData.root.y, whole: !!domData.whole }, url: domData.url,
    summary: { bug: count("bug"), existing: count("existing"), confirm: count("confirm"), content: count("content"), approved: count("approved"), matched: visible.filter((d) => m.has(d.i)).length, total: visible.length },
    warnings: domData.warnings || [], notes, problems: domData.problems || [], findings, extras: extras.slice(0, 30), lineBreaks, ...(long && { longText: long }),
  };
}

/** Keeps only what two separate measurements agree on; anything else is marked as unstable. */
export function confirmTwice(a, b) {
  const same = (x, y) => x === y || (/^-?[\d.]+px$/.test(x) && /^-?[\d.]+px$/.test(y) && Math.abs(parseFloat(x) - parseFloat(y)) <= 0.25);
  const second = new Map(b.findings.map((f) => [f.id, f])), first = new Set(a.findings.map((f) => f.id));
  const shaky = (f, one, two) => ({ ...f, category: "unstable", actual: `Pass 1: ${one} · Pass 2: ${two}`, note: "The two passes gave different results, so this is inconclusive." });
  const findings = a.findings.map((f) => { const g = second.get(f.id); return g && same(f.actual, g.actual) ? f : shaky(f, f.actual, g ? g.actual : "matches design"); });
  for (const g of b.findings) if (!first.has(g.id)) findings.push(shaky(g, "matches design", g.actual));
  const count = (c) => findings.filter((f) => f.category === c).length;
  const notes = [...new Set([...a.notes, ...b.notes])], warnings = [...new Set([...a.warnings, ...b.warnings])];
  return { ...a, passes: 2, findings, notes, warnings, summary: { ...a.summary, matched: Math.min(a.summary.matched, b.summary.matched), bug: count("bug"), existing: count("existing"), confirm: count("confirm"), content: count("content"), approved: count("approved"), unstable: count("unstable") } };
}

function union(bs) {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
}
