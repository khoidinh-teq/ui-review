// Cuts the place of each difference out of the screenshots and marks it. The browser does the drawing,
// so no image library is needed.
import fs from "node:fs";
import path from "node:path";
import { draw } from "./browser.mjs";

const PAD = 28, MIN_W = 240, MIN_H = 90, MAX_H = 700;
/** Area to cut out around a box, kept inside the picture. Null when the box is not in the picture. */
export function around(b, pic) {
  if (!b || b.x >= pic.w || b.y >= pic.h || b.x + b.w <= 0 || b.y + b.h <= 0) return null;
  const w = Math.min(pic.w, Math.max(MIN_W, b.w + 2 * PAD)), h = Math.min(pic.h, MAX_H, Math.max(MIN_H, b.h + 2 * PAD));
  const fit = (at, size, len, max) => Math.round(Math.min(Math.max(0, size > len ? at - PAD : at + size / 2 - len / 2), max - len));
  return { x: fit(b.x, b.w, w, pic.w), y: fit(b.y, b.h, h, pic.h), w: Math.round(w), h: Math.round(h) };
}
export function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** items: [{ key, app, design, missing }] with boxes in screenshot pixels. Returns key -> { app, design } file paths. */
export function cut(root, dir, items, files = { app: path.join(dir, "actual.png"), design: path.join(dir, "design.png") }, folder = "diffs") {
  const out = new Map(), jobs = [];
  for (const side of Object.keys(files)) {
    if (!fs.existsSync(files[side])) continue;
    const pic = pngSize(files[side]), cuts = [];
    for (const it of items) {
      const area = around(it[side], pic);
      if (area) cuts.push({ key: it.key, area, box: it[side], dashed: side === "app" && !!it.missing });
    }
    if (cuts.length) jobs.push({ side, png: fs.readFileSync(files[side]).toString("base64"), cuts });
  }
  if (!jobs.length) return out;
  const to = path.join(dir, folder);
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  for (const { side, key, data } of draw(root, jobs)) {
    const f = path.join(to, `${key}-${side}.png`);
    fs.writeFileSync(f, Buffer.from(data.split(",")[1], "base64"));
    out.set(key, { ...out.get(key), [side]: f });
  }
  return out;
}
