// Runs inside the page. OPTIONS is replaced by the CLI. Reads only; returns plain JSON.
(() => {
  const opt = __OPTIONS__;
  const root = document.querySelector(opt.root || "body");
  if (!root) return { error: "Root element not found: " + opt.root };
  const LIMIT = 6000;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const r2 = (n) => Math.round(n * 100) / 100;

  const colors = new Map();
  const color = (v) => {
    if (!v || v === "transparent") return [0, 0, 0, 0];
    if (colors.has(v)) return colors.get(v);
    let out;
    const m = v.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      out = [p[0], p[1], p[2], p[3] ?? 1];
    } else {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      out = [d[0], d[1], d[2], r2(d[3] / 255)];
    }
    colors.set(v, out);
    return out;
  };

  const fonts = new Map();
  const fontAvailable = (family) => {
    if (fonts.has(family)) return fonts.get(family);
    const generic = /^(serif|sans-serif|monospace|system-ui|ui-.*|-apple-system|blinkmacsystemfont|cursive)$/i.test(family);
    const width = (f) => { ctx.font = "72px " + f; return ctx.measureText("mmmwwwiiilll0123").width; };
    const ok = generic || ["monospace", "serif"].some((g) => width(`"${family}", ${g}`) !== width(g));
    fonts.set(family, ok);
    return ok;
  };

  const typeName = (t) => {
    if (!t || typeof t === "string") return null;
    return t.displayName || t.name || t.render?.displayName || t.render?.name || t.type?.displayName || t.type?.name || null;
  };
  // The owner is the component whose render wrote this element. Children passed into a shared
  // component belong to the page, so walking parents alone would blame the wrong code.
  const reactOwners = (el) => {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
    if (!key) return null;
    const fiber = el[key];
    const exact = !!fiber._debugOwner;
    const names = [];
    let cur = exact ? fiber._debugOwner : fiber.return;
    for (let i = 0; cur && names.length < 10 && i < 200; i++) {
      const n = typeName(cur.type) || (cur.type === undefined ? cur.name : null);
      if (n) names.push({ name: n, file: cur._debugSource?.fileName || null });
      cur = exact ? cur._debugOwner || cur.owner || null : cur.return;
    }
    return { exact, names, source: fiber._debugSource ? `${fiber._debugSource.fileName}:${fiber._debugSource.lineNumber}` : null };
  };
  const vueOwners = (el) => {
    let inst = el.__vnode?.ctx || el.__vueParentComponent;
    if (inst) {
      const exact = !!el.__vnode?.ctx;
      const names = [];
      for (let i = 0; inst && names.length < 10 && i < 200; i++) {
        const t = inst.type || {};
        const n = t.__name || t.name || t.__file?.split("/").pop().replace(/\.vue$/, "");
        if (n) names.push({ name: n, file: t.__file || null });
        inst = inst.vnode?.ctx || inst.parent;
      }
      return { exact, names, source: null };
    }
    let node = el;
    while (node && !node.__vue__) node = node.parentElement;
    if (!node) return null;
    const names = [];
    for (let vm = node.__vue__; vm && names.length < 10; vm = vm.$parent) {
      const o = vm.$options || {};
      const n = o.name || o._componentTag || o.__file?.split("/").pop().replace(/\.vue$/, "");
      if (n) names.push({ name: n, file: o.__file || null });
    }
    return { exact: false, names, source: null };
  };

  const selector = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e.id && document.querySelectorAll("#" + CSS.escape(e.id)).length === 1) { parts.unshift("#" + CSS.escape(e.id)); break; }
      const tid = e.getAttribute("data-testid");
      if (tid && document.querySelectorAll(`[data-testid="${CSS.escape(tid)}"]`).length === 1) { parts.unshift(`[data-testid="${tid}"]`); break; }
      const tag = e.localName;
      const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.localName === tag) : [];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
      if (tag === "body") break;
    }
    return parts.join(" > ");
  };
  window.__uiReviewSelector = selector; // for text-page.js

  const sx = scrollX, sy = scrollY;
  const box = (r) => ({ x: r2(r.left + sx), y: r2(r.top + sy), w: r2(r.width), h: r2(r.height) });
  const px = (v) => { const n = parseFloat(v); return Number.isNaN(n) ? null : r2(n); };
  const nodes = [];
  const problems = [];
  const vw = document.documentElement.clientWidth;
  const tagsFor = Object.entries(opt.matches || {}).map(([id, sel]) => {
    try { return [id, document.querySelector(sel)]; } catch { return [id, null]; }
  });

  const paintOf = (n, cs, width) => {
    n.bg = color(cs.backgroundColor);
    if (cs.backgroundImage !== "none") n.bgImage = cs.backgroundImage.slice(0, 160);
    const sides = ["Top", "Right", "Bottom", "Left"];
    const border = sides.map((s) => (cs[`border${s}Style`] === "none" ? 0 : px(cs[`border${s}Width`])));
    if (border.some(Boolean)) {
      n.border = border;
      n.borderColor = color(cs[`border${sides[border.findIndex(Boolean)]}Color`]);
    }
    const radius = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((c) => {
      const v = cs[`border${c}Radius`].split(" ")[0];
      return v.endsWith("%") ? r2((parseFloat(v) / 100) * width) : px(v);
    });
    if (radius.some(Boolean)) n.radius = radius;
    if (cs.boxShadow !== "none") {
      n.shadows = cs.boxShadow.split(/,(?![^(]*\))/).map((s) => {
        const c = s.match(/[a-z]+\([^)]*\)/)?.[0];
        const v = s.replace(c || "", "").match(/-?[\d.]+px/g)?.map(parseFloat) || [];
        return { color: color(c), x: v[0], y: v[1], blur: v[2], spread: v[3], inset: /inset/.test(s) };
      }).filter((s) => s.color[3] > 0);
      if (!n.shadows.length) delete n.shadows;
    }
  };
  // text-decoration is drawn by the element that sets it, across everything inline inside it.
  const decorationOf = (el) => {
    const set = new Set();
    for (let e = el; e; e = e.parentElement) {
      const c = getComputedStyle(e);
      if (c.textDecorationLine !== "none") c.textDecorationLine.split(" ").forEach((x) => set.add(x));
      if (/^inline-|^none$/.test(c.display) || /absolute|fixed/.test(c.position) || c.float !== "none") break;
    }
    return [...set].join(" ") || "none";
  };
  /** Whether part of the text is replaced with an ellipsis. */
  const shortened = (el) => {
    for (let e = el, k = 0; e && k < 3; e = e.parentElement, k++) {
      const c = getComputedStyle(e);
      if (c.webkitLineClamp !== "none" ? e.scrollHeight - e.clientHeight > 2 : c.textOverflow === "ellipsis" && c.overflowX !== "visible" && e.scrollWidth - e.clientWidth > 1) return true;
      if (c.display !== "inline") break;
    }
    return false;
  };
  /** The text of each line as the browser breaks it. */
  const lineTexts = (el) => {
    const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
    let last = null;
    while (w.nextNode()) for (let i = 0; i < w.currentNode.length; i++) {
      r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + 1);
      const q = r.getClientRects()[0];
      if (!q || q.width < 0.1) continue;
      const mid = q.top + q.height / 2;
      if (last === null || mid - last > q.height / 2) { out.push(""); last = mid; }
      out[out.length - 1] += w.currentNode.data[i];
    }
    return out.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  };
  let pseudoSkipped = 0;
  // Decorations drawn with ::before and ::after. The browser gives no box for them, but an absolutely
  // positioned one can be worked out from its computed style; any other is only counted.
  const pseudo = (el, which, parent, opacity) => {
    const cs = getComputedStyle(el, which);
    if (/^(none|normal)$/.test(cs.content) || cs.display === "none" || cs.visibility !== "visible") return;
    const op = opacity * parseFloat(cs.opacity), masked = cs.maskImage && cs.maskImage !== "none";
    const n = { i: nodes.length, p: parent, tag: which, sel: selector(el) + which };
    const num = (k) => parseFloat(cs[k]) || 0;
    let w = parseFloat(cs.width), h = parseFloat(cs.height);
    if (cs.boxSizing !== "border-box") {
      w += num("paddingLeft") + num("paddingRight") + num("borderLeftWidth") + num("borderRightWidth");
      h += num("paddingTop") + num("paddingBottom") + num("borderTopWidth") + num("borderBottomWidth");
    }
    paintOf(n, cs, w || 0);
    if (op < 0.01 || !(n.bg[3] > 0 || n.bgImage || n.border || n.shadows || masked) || w === 0 || h === 0) return;
    const move = cs.transform === "none" ? [1, 0, 0, 1, 0, 0] : cs.transform.match(/^matrix\(([^)]+)\)$/)?.[1].split(",").map(Number);
    const still = move && Math.abs(move[0] - 1) + Math.abs(move[1]) + Math.abs(move[2]) + Math.abs(move[3] - 1) < 0.001;
    let host = el;
    const holds = (e) => { const c = getComputedStyle(e); return c.position !== "static" || c.transform !== "none"; };
    while (host && !holds(host)) host = host.parentElement;
    const hc = host && getComputedStyle(host), [x, y] = [parseFloat(cs.left), parseFloat(cs.top)];
    if (cs.position !== "absolute" || !still || !host || hc.display === "inline" || hc.transform !== "none" || [w, h, x, y].some(Number.isNaN) || nodes.length >= LIMIT) { pseudoSkipped++; return; }
    const hr = host.getBoundingClientRect();
    n.box = box({ left: hr.left + parseFloat(hc.borderLeftWidth) - host.scrollLeft + x + num("marginLeft") + move[4], top: hr.top + parseFloat(hc.borderTopWidth) - host.scrollTop + y + num("marginTop") + move[5], width: w, height: h });
    if (op < 0.995) n.opacity = r2(op);
    if (masked) n.media = true;
    const own = nodes[parent];
    for (const k of ["owners", "ownersExact", "source", "cls", "fresh", "outOfView"]) if (own?.[k] !== undefined) n[k] = own[k];
    nodes.push(n);
  };

  const fresh = (opt.fresh || []).flatMap((s) => [...document.querySelectorAll(s)]);
  if (opt.fresh?.length && !fresh.length) return { error: "No element matches the new part: " + opt.fresh.join(", ") };
  const visit = (el, parent, opacity, clip = null) => {
    if (nodes.length >= LIMIT) return;
    if (/^(script|style|template|noscript|link|meta|br|head)$/.test(el.localName)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const op = opacity * parseFloat(cs.opacity);
    const rect = el.getBoundingClientRect();
    const hidden = cs.visibility !== "visible" || op < 0.01;
    let index = parent;
    if (!hidden && (rect.width > 0 && rect.height > 0)) {
      const n = { i: nodes.length, p: parent, tag: el.localName, sel: selector(el), box: box(rect) };
      const isField = /^(input|textarea|select)$/.test(el.localName);
      const direct = [...el.childNodes].some((c) => c.nodeType === 3 && c.data.trim());
      if (direct || (isField && el.type !== "hidden")) {
        let text;
        if (isField) {
          text = el.localName === "select" ? el.selectedOptions[0]?.text : el.type === "password" ? "" : el.value;
          if (!text && el.placeholder) { text = el.placeholder; n.placeholder = true; }
        } else text = el.innerText;
        text = (text || "").replace(/\s+/g, " ").trim();
        if (text) {
          n.text = text.slice(0, 500);
          const fs = n.placeholder ? getComputedStyle(el, "::placeholder") : cs;
          const lh = cs.lineHeight === "normal" ? null : px(cs.lineHeight);
          const family = cs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
          n.font = {
            family, available: fontAvailable(family), size: px(cs.fontSize), weight: Number(cs.fontWeight), lineHeight: lh,
            spacing: cs.letterSpacing === "normal" ? 0 : px(cs.letterSpacing), color: color(fs.color),
            align: cs.textAlign, decoration: decorationOf(el), clipText: cs.webkitBackgroundClip === "text",
          };
          if (!isField) {
            const range = document.createRange();
            range.selectNodeContents(el);
            // Lines beyond a line clamp are still laid out, below the box.
            const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5 && (cs.webkitLineClamp === "none" || (r.top + r.bottom) / 2 < rect.bottom));
            if (rects.length) {
              const lines = [];
              for (const r of rects) {
                const mid = r.top + r.height / 2;
                if (!lines.some((l) => Math.abs(l - mid) < r.height / 2)) lines.push(mid);
              }
              const left = Math.min(...rects.map((r) => r.left)), right = Math.max(...rects.map((r) => r.right));
              const top = Math.min(...rects.map((r) => r.top)), bottom = Math.max(...rects.map((r) => r.bottom));
              // The glyph box ignores line-height, so rebuild the box Figma would draw around its center.
              const h = lh ? lh * lines.length : bottom - top;
              const mid = (top + bottom) / 2;
              // Glyph boxes are rounded to whole pixels; the content box is exact when it holds only this text.
              const pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), pb = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
              const exact = cs.display !== "inline" && Math.abs(rect.height - pt - pb - h) < 1;
              n.textBox = { x: r2(left + sx), y: r2((exact ? rect.top + pt : mid - h / 2) + sy), w: r2(right - left), h: r2(h) };
              n.lines = lines.length;
              if (n.lines > 1 && text.length <= 500) n.lineTexts = lineTexts(el);
              // What "normal" comes to: the glyph box, and the content box when it holds only this text.
              if (!lh) n.font.normal = [r2(h / lines.length), ...(cs.display !== "inline" && !el.children.length ? [r2((rect.height - pt - pb) / lines.length)] : [])];
            }
          }
          else if (el.localName !== "textarea") {
            // A field has no text range, so work out where its text is drawn.
            ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const at = (s) => parseFloat(cs[`padding${s}`]) + parseFloat(cs[`border${s}Width`]);
            const room = rect.width - at("Left") - at("Right"), w = Math.min(room, ctx.measureText(text).width + (px(cs.letterSpacing) || 0) * text.length), h = lh || parseFloat(cs.fontSize) * 1.2;
            const free = room - w, x = /right|end/.test(cs.textAlign) ? free : cs.textAlign === "center" ? free / 2 : 0;
            n.textBox = { x: r2(rect.left + at("Left") + x + sx), y: r2(rect.top + at("Top") + (rect.height - at("Top") - at("Bottom") - h) / 2 + sy), w: r2(w), h: r2(h) };
          }
          if (!isField && shortened(el)) n.shortened = true;
        }
      }
      paintOf(n, cs, rect.width);
      if (op < 0.995) n.opacity = r2(op);
      if (fresh.some((f) => f.contains(el))) n.fresh = true;
      // Scrolled out of a list or panel: measured, but not in the screenshot.
      if (clip && (rect.top >= clip.bottom || rect.bottom <= clip.top || rect.left >= clip.right || rect.right <= clip.left)) n.outOfView = true;
      if (/^(img|svg|video|canvas|picture|i)$/.test(el.localName) || (cs.maskImage && cs.maskImage !== "none")) n.media = true;
      if (el.localName === "img") {
        n.src = (el.currentSrc || el.src).slice(0, 200);
        if (el.complete && el.naturalWidth === 0) problems.push({ type: "broken-image", sel: n.sel, detail: `Image failed to load: ${n.src}` });
        else if (el.naturalWidth && cs.objectFit === "fill") {
          const a = el.naturalWidth / el.naturalHeight, b = rect.width / rect.height;
          if (Math.abs(a / b - 1) > 0.03) problems.push({ type: "image-distorted", sel: n.sel, detail: "Image is distorted" });
        }
      }
      if (el.localName === "svg") n.paint = color(getComputedStyle(el.querySelector("[stroke]:not([stroke=none]),path,circle,rect") || el)[el.querySelector("[stroke]:not([stroke=none])") ? "stroke" : "fill"]);
      if (cs.position === "fixed" || cs.position === "sticky") n.position = cs.position;
      const own = reactOwners(el) || vueOwners(el);
      if (own) { n.owners = own.names; n.ownersExact = own.exact; if (own.source) n.source = own.source; }
      const cls = typeof el.className === "string" ? el.className : el.getAttribute("class");
      if (cls) n.cls = cls.slice(0, 240);
      const ids = tagsFor.filter(([, e]) => e === el).map(([id]) => id);
      if (ids.length) n.matchIds = ids;
      if (rect.right + sx > vw + 1 && cs.position !== "fixed") n.overRight = true;
      nodes.push(n);
      index = n.i;
    }
    if (el.localName === "svg") return;
    const drawsPseudo = index !== parent && !/^(img|input|textarea|select|video|canvas|iframe|br|hr)$/.test(el.localName);
    if (drawsPseudo) pseudo(el, "::before", index, op);
    if (cs.position === "fixed") clip = null;
    if (el !== document.body && /auto|scroll|hidden|clip/.test(cs.overflowY + cs.overflowX)) clip = clip ? { top: Math.max(clip.top, rect.top), bottom: Math.min(clip.bottom, rect.bottom), left: Math.max(clip.left, rect.left), right: Math.min(clip.right, rect.right) } : rect;
    for (const c of el.children) visit(c, index, op, clip);
    if (el.shadowRoot) for (const c of el.shadowRoot.children) visit(c, index, op, clip);
    if (drawsPseudo) pseudo(el, "::after", index, op);
  };
  visit(root, -1, 1);

  // Webview projects draw one phone-wide column in the middle of a desktop screen.
  // Works on the whole document, even when only a popup is being measured.
  const checkColumn = ({ max, ignore = [] }) => {
    const all = [...document.body.querySelectorAll("*")].slice(0, 20000);
    const vh = innerHeight, tall = (r) => r.height >= vh * 0.5;
    const centered = (r) => Math.abs(r.left - (vw - r.right)) <= 2;
    const cols = all.map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => tall(r) && centered(r) && r.width < vw - 2 && r.width >= 280);
    let hit = cols.find(([, r]) => Math.abs(r.width - max) <= 1);
    if (!hit) {
      hit = cols.sort((a, b) => b[1].width - a[1].width)[0];
      problems.push({ type: "column-width", sel: hit ? selector(hit[0]) : "body", detail: hit ? `Content column is ${r2(hit[1].width)}px wide, expected ${max}px` : `No centered ${max}px column found; content spreads across the screen` });
      if (!hit) return;
    }
    const L = hit[1].left, R = hit[1].right, found = [];
    const skip = ignore.flatMap((s) => { try { return [...document.querySelectorAll(s)]; } catch { return []; } });
    for (const e of all) {
      if (/^(script|style|noscript|template|iframe|nextjs-portal)$/.test(e.localName) || e.closest("svg") !== null && e.localName !== "svg") continue;
      if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || skip.some((x) => x.contains(e)) || found.some((x) => x.contains(e))) continue;
      const cs = getComputedStyle(e);
      let r = e.getBoundingClientRect();
      const text = [...e.childNodes].some((c) => c.nodeType === 3 && c.data.trim());
      const solid = /^(img|svg|video|canvas|button|input|select|textarea)$/.test(e.localName);
      const bar = /fixed|sticky/.test(cs.position) && r.height < vh * 0.5 && r.width > R - L + 2 && (color(cs.backgroundColor)[3] > 0 || cs.boxShadow !== "none" || cs.borderTopWidth !== "0px" || cs.borderBottomWidth !== "0px");
      if (!text && !solid && !bar) continue;
      if (text && !solid && !bar) { const g = document.createRange(); g.selectNodeContents(e); r = g.getBoundingClientRect(); }
      let [l, t, rr, b] = [r.left, r.top, r.right, r.bottom];
      for (let p = e, pos = cs.position; p.parentElement && pos !== "fixed"; ) { // what a carousel hides is not outside
        p = p.parentElement;
        const c = getComputedStyle(p), q = p.getBoundingClientRect();
        if (c.overflowX !== "visible") { l = Math.max(l, q.left); rr = Math.min(rr, q.right); }
        if (c.overflowY !== "visible") { t = Math.max(t, q.top); b = Math.min(b, q.bottom); }
        pos = c.position;
      }
      if (rr - l <= 1 || b - t <= 1 || rr <= 0 || l >= vw || (l >= L - 1 && rr <= R + 1)) continue;
      let top = e;
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const q = p.getBoundingClientRect(); if (q.width && (q.right <= L || q.left >= R)) top = p; else break; }
      found.push(top);
      const label = (top.innerText || top.getAttribute("aria-label") || top.localName).replace(/\s+/g, " ").trim().slice(0, 50);
      if (found.length <= 10) problems.push({ type: "outside-column", sel: selector(top), detail: `Outside the ${Math.round(R - L)}px column (spans ${Math.round(l)} to ${Math.round(rr)}px, column spans ${Math.round(L)} to ${Math.round(R)}px): "${label}"` });
    }
  };
  if (opt.column) checkColumn(opt.column);

  const pageOverflow = document.documentElement.scrollWidth - vw;
  if (pageOverflow > 1) {
    const worst = nodes.filter((n) => n.overRight).sort((a, b) => b.box.x + b.box.w - a.box.x - a.box.w)[0];
    problems.push({ type: "page-overflow", sel: worst?.sel || "body", detail: `Page scrolls horizontally by ${pageOverflow}px` });
  }
  return {
    url: location.origin + location.pathname, title: document.title, viewport: { w: innerWidth, h: innerHeight },
    root: nodes[0]?.box, whole: !opt.root, truncated: nodes.length >= LIMIT, pseudoSkipped, mockHits: window.__uiReviewMockHits,
    unmatchedSelectors: tagsFor.filter(([, e]) => !e).map(([id]) => id), problems, nodes,
  };
})()
