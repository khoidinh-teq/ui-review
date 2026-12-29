// Runs inside the page, after measure-page.js. Finds text that is cut off, runs out of its box, or covers something.
// mode "now" checks the page as it is. "find" lengthens one text at a time, checks it, and puts it back.
// "show" lengthens the ones that broke for a screenshot, and "restore" puts them back.
(() => {
  const opt = __TEXT__, selector = window.__uiReviewSelector, held = (window.__uiReviewLong ||= []);
  if (opt.mode === "restore") { for (const h of held) h.node.data = h.was; return true; }
  const root = document.querySelector(opt.root || "body"), TOL = 2;
  if (!root) return { error: "Root element not found: " + opt.root };
  const up = (e) => e.parentElement || e.getRootNode().host || null;
  const holds = (a, b) => { for (let e = b; e; e = up(e)) if (e === a) return true; return false; };
  const css = (e) => getComputedStyle(e), rectOf = (e) => e.getBoundingClientRect();
  const SKIP = /^(script|style|template|noscript|head|svg|input|textarea|select|canvas|video|iframe)$/;
  const textNodes = (e) => [...e.childNodes].filter((c) => c.nodeType === 3 && c.data.trim());
  const short = (s) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > 60 ? t.slice(0, 60) + "..." : t; };
  const shown = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const all = () => {
    const texts = [], media = [];
    const walk = (e) => {
      if (/^(svg|img|canvas|video)$/.test(e.localName)) { if (shown(e) && rectOf(e).width > 2) media.push(e); return; }
      if (SKIP.test(e.localName)) return;
      if (textNodes(e).length && shown(e)) texts.push(e);
      for (const c of [...e.children, ...(e.shadowRoot?.children || [])]) walk(c);
    };
    walk(root);
    return { texts, media };
  };

  /** One box per line, without the part of the glyph box that is taller than the line. */
  const linesOf = (e) => {
    if (/^(svg|img|canvas|video)$/.test(e.localName)) return [rectOf(e)];
    const lh = parseFloat(css(e).lineHeight);
    return textNodes(e).flatMap((n) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()]; })
      .filter((r) => r.width > 0.5 && r.height > 0.5)
      .map((r) => { const cut = lh < r.height ? (r.height - lh) / 2 : 0; return { left: r.left, right: r.right, top: r.top + cut, bottom: r.bottom - cut }; });
  };
  const union = (rs) => rs.length ? { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) } : null;
  const clear = (c) => c === "transparent" || /^rgba\(.*, 0\)$/.test(c);
  const painted = (c) => !clear(c.backgroundColor) || c.backgroundImage !== "none" || c.boxShadow !== "none" || ["Top", "Right", "Bottom", "Left"].some((s) => c[`border${s}Style`] !== "none" && parseFloat(c[`border${s}Width`]) > 0 && !clear(c[`border${s}Color`]));

  /** Slides next to the visible one are cut on purpose. */
  const slides = (p, child, e) => {
    for (let x = e; x && x !== p; x = up(x)) if (css(x).transform !== "none") return true;
    const r = rectOf(p);
    return !!child && [...child.parentElement?.children || []].some((s) => { const q = rectOf(s); return s !== child && q.width > 2 && (q.left >= r.right || q.right <= r.left); });
  };
  /** What is wrong with where this text ends up: at most one problem per direction. */
  const issues = (e) => {
    const t = union(linesOf(e)), out = [];
    if (!t) return out;
    const done = { x: false, y: false };
    for (let p = e, child = null; p && p !== document.body && p !== document.documentElement; child = p, p = up(p)) {
      const c = css(p), r = rectOf(p);
      if (/^(inline|contents)$/.test(c.display)) continue;
      if (r.width <= 2 || r.height <= 2 || c.clipPath !== "none") return []; // hidden for the eye, or folded up
      const side = (s) => parseFloat(c[`border${s}Width`]) || 0;
      for (const a of ["x", "y"]) {
        if (done[a]) continue;
        const [from, to, lo, hi, flow] = a === "x" ? [t.left, t.right, r.left + side("Left"), r.right - side("Right"), c.overflowX] : [t.top, t.bottom, r.top + side("Top"), r.bottom - side("Bottom"), c.overflowY];
        const over = Math.max(to - hi, lo - from);
        if (over <= TOL) continue;
        const what = p === e ? "its box" : `<${p.localName}> around it`;
        if (/auto|scroll/.test(flow)) done[a] = true;
        else if (/hidden|clip/.test(flow)) {
          done[a] = true;
          if (from >= hi || to <= lo) return []; // out of sight on purpose, such as another slide
          if (a === "x" ? c.textOverflow === "ellipsis" || slides(p, child, e) : c.webkitLineClamp !== "none") continue;
          out.push({ type: "text-clipped", by: Math.round(over), sel: selector(p), detail: `is cut off by ${what} (${Math.round(over)}px hidden)` });
        } else if (painted(c) || (p === e && a === "x")) {
          done[a] = true;
          out.push({ type: "text-overflow", by: Math.round(over), sel: selector(p), detail: `runs ${Math.round(over)}px out of ${what} ${a === "x" ? "sideways" : "vertically"}` });
        }
      }
      if (/absolute|fixed/.test(c.position)) break; // a badge or label may be placed outside its container
    }
    return out;
  };

  const layer = (e) => { for (let p = e; p && p !== document.body; p = up(p)) if (/absolute|fixed|sticky/.test(css(p).position)) return p; return null; };
  /** The parts of the lines that can be seen. */
  const seen = (e) => {
    let rs = linesOf(e);
    for (let p = e; p && p !== document.body && rs.length; p = up(p)) {
      const c = css(p);
      if ((c.overflowX === "visible" && c.overflowY === "visible") || c.display === "inline") { if (c.position === "fixed") break; continue; }
      const r = rectOf(p);
      rs = rs.map((q) => ({ left: Math.max(q.left, r.left), right: Math.min(q.right, r.right), top: Math.max(q.top, r.top), bottom: Math.min(q.bottom, r.bottom) })).filter((q) => q.right - q.left > 1 && q.bottom - q.top > 1);
      if (c.position === "fixed") break;
    }
    return rs;
  };
  const meet = (as, bs) => as.some((a) => bs.some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3));
  const nameOf = (e) => (textNodes(e).length ? `"${short(e.innerText)}"` : e.localName === "img" ? "an image" : "an icon");

  if (opt.mode === "now") {
    const { texts, media } = all(), problems = [];
    for (const e of texts.slice(0, 1500)) for (const x of issues(e)) problems.push({ type: x.type, sel: selector(e), detail: `Text ${x.detail}: "${short(e.innerText)}"` });
    // Things in different layers may lie on top of each other on purpose, such as a dialog over the page.
    const items = [...texts, ...media].slice(0, 1500).map((e) => ({ e, rs: seen(e) })).filter((x) => x.rs.length).map((x) => ({ ...x, u: union(x.rs), l: layer(x.e) })).sort((a, b) => a.u.top - b.u.top);
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length && items[j].u.top < items[i].u.bottom - 3; j++) {
      const a = items[i], b = items[j];
      if (a.l !== b.l || !(textNodes(a.e).length || textNodes(b.e).length) || holds(a.e, b.e) || holds(b.e, a.e) || !meet(a.rs, b.rs)) continue;
      const [t, o] = textNodes(a.e).length ? [a.e, b.e] : [b.e, a.e];
      problems.push({ type: "text-overlap", sel: selector(t), detail: `Text overlaps ${nameOf(o)}: "${short(t.innerText)}"` });
    }
    return { problems };
  }

  const boxOf = (r) => ({ x: r.left + scrollX, y: r.top + scrollY, w: r.right - r.left, h: r.bottom - r.top });
  if (opt.mode === "show") {
    for (const i of opt.show) held[i].node.data = held[i].now;
    return opt.show.map((i) => { const e = held[i].e, rs = seen(e); return { i, box: rs.length ? boxOf(union([...rs, ...(css(e).display === "inline" ? [] : [rectOf(e)])])) : null }; });
  }

  const CJK = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
  const fill = (s, n, gap) => Array(Math.max(2, Math.ceil(n / (s.length + gap.length)))).fill(s).join(gap);
  const DATE = /\d\s*[:/-]\s*\d|\d\s*[年月日時分秒]|\bago\b|\d\s*\S{0,2}前|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)[a-z]*\b.*\d|\d.*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
  /** Values this text could have with other data, tried in this order until one breaks. */
  const longer = (s) => {
    const words = s.replace(/[\d\s.,]/g, "").length;
    if (/\d/.test(s) && DATE.test(s)) return []; // dates and times keep their length
    if (/\d/.test(s) && !/[@/_]/.test(s) && words <= (CJK.test(s) ? 3 : 10)) return [["number", s.replace(/\d+/, (d) => ["123,456,", "123,45", "123,4"][d.length % 3] + d)]]; // an amount, with or without a unit
    if (!/\p{L}/u.test(s)) return [];
    // Only an address, a link, or a name such as an account name comes as one word that cannot wrap.
    const word = CJK.test(s) ? null : s.match(/\S*(@|:\/\/|www\.)\S*/)?.[0] || (/^\S{4,}$/.test(s) ? s : null);
    return [["text", CJK.test(s) ? fill(s, 30, "") : fill(s, 40, " ")], ...(word ? [["word", s.replace(word, () => fill(word, 40, ""))]] : [])];
  };
  const kind = (e) => { const out = []; for (let p = e, k = 0; p && p !== root && k < 6; p = up(p), k++) out.push(p.localName + "." + (typeof p.className === "string" ? p.className : "")); return out.join("<"); };
  const width = () => document.documentElement.scrollWidth;
  const { texts, media } = all(), groups = new Map(), found = [];
  for (const e of texts) {
    const c = css(e), s = e.innerText.trim(), k = [kind(e), ...longer(s).map(([how]) => how), c.display, c.whiteSpace, c.fontSize, c.fontWeight, c.flex].join("|");
    if (s.length > 200 || e.isContentEditable || !linesOf(e).length || !longer(s).length) continue;
    // Rows of a list are built the same way, so one of them is enough.
    if (groups.has(k)) groups.get(k).similar++; else groups.set(k, { e, similar: 0 });
  }
  const list = [...groups.values()], tried = list.slice(0, 200);
  held.length = 0;
  for (const { e, similar } of tried) {
    const node = textNodes(e).sort((a, b) => b.data.length - a.data.length)[0], was = node.data, text = short(e.innerText);
    // The closest neighbours first: they share the row with this text.
    const around = [];
    for (let p = up(e), k = 0; p && k < 3 && holds(root, p); p = up(p), k++) around.push(p);
    const beside = (xs) => [...new Set(around.flatMap((p) => xs.filter((x) => p.contains(x) && !holds(x, e) && !holds(e, x))))].slice(0, 15);
    const mates = beside(media), others = beside(texts);
    const mine = layer(e), rivals = [...texts, ...media].filter((x) => { if (x === e || holds(x, e) || holds(e, x)) return false; const l = layer(x); return l === mine || (l && css(l).position === "absolute" && l.offsetParent && l.offsetParent !== document.body && holds(l.offsetParent, e)); });
    const look = () => ({ own: new Map(issues(e).map((x) => [x.type + x.sel, x])), page: width(), sizes: mates.map((x) => rectOf(x).width), others: others.map((x) => new Set(issues(x).map((y) => y.type + y.sel))), over: (() => { const rs = seen(e), u = union(rs); return new Set(u ? rivals.filter((x) => { const r = rectOf(x); return r.left < u.right && r.right > u.left && r.top < u.bottom + 20 && r.bottom > u.top - 20 && meet(rs, seen(x)); }) : []); })() });
    const before = look();
    for (const [how, value] of longer(was.trim())) {
      node.data = was.replace(was.trim(), () => value);
      const after = look(), bad = [];
      for (const [k, x] of after.own) if (!before.own.has(k)) bad.push({ type: x.type, detail: `Text ${x.detail}` });
      if (after.page - before.page > 1) bad.push({ type: "page-overflow", detail: `The page scrolls sideways by ${after.page - before.page}px more` });
      for (const x of after.over) if (!before.over.has(x)) { bad.push({ type: "text-overlap", detail: `Text overlaps ${nameOf(x)}` }); break; }
      const k = mates.findIndex((x, i) => before.sizes[i] - rectOf(x).width > 1);
      if (k >= 0) bad.push({ type: "squeezed", detail: `${nameOf(mates[k]).replace(/^an? /, "The ")} beside it shrinks from ${Math.round(before.sizes[k])}px to ${Math.round(after.sizes[k])}px` });
      const o = others.findIndex((x, i) => [...after.others[i]].some((y) => !before.others[i].has(y)));
      if (o >= 0) bad.push({ type: "pushed-out", detail: `${nameOf(others[o])} beside it is pushed out or cut off` });
      if (bad.length) { found.push({ i: held.length, sel: selector(e), text, how, tried: short(value), similar, bad }); held.push({ e, node, was, now: node.data }); }
      node.data = was;
      if (bad.length) break;
    }
  }
  return { tested: tried.length, skipped: list.length - tried.length, found };
})()
