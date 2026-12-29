// Color parsing without dependencies. Everything becomes [r, g, b, a] with rgb 0-255 and a 0-1.
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (s, base = 1) => (String(s).endsWith("%") ? (parseFloat(s) / 100) * base : parseFloat(s));

function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}

function oklch(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.round(clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1) * 255));
}

export function parseColor(input) {
  if (!input) return null;
  const s = String(input).trim().toLowerCase();
  if (s === "transparent") return [0, 0, 0, 0];
  if (s === "white") return [255, 255, 255, 1];
  if (s === "black") return [0, 0, 0, 1];
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return [...v, h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
  }
  m = s.match(/^(rgba?|hsla?|oklch)\(([^()]+)\)$/);
  if (m) {
    const p = m[2].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const a = p[3] === undefined ? 1 : num(p[3]);
    let out;
    if (m[1].startsWith("rgb")) out = p.slice(0, 3).map((x) => Math.round(num(x, 255)));
    else if (m[1].startsWith("hsl")) out = hsl(parseFloat(p[0]), num(p[1]), num(p[2]));
    else out = oklch(num(p[0]), num(p[1], 0.4), parseFloat(p[2]));
    return [...out, a].some(Number.isNaN) ? null : [...out, a];
  }
  // shadcn style triple: "222.2 47.4% 11.2%"
  m = s.match(/^(-?[\d.]+)(?:deg)?\s+([\d.]+%)\s+([\d.]+%)$/);
  return m ? [...hsl(parseFloat(m[1]), num(m[2]), num(m[3])), 1] : null;
}

export function toHex(c) {
  if (!c) return "none";
  const h = "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  return c[3] < 0.995 ? `${h} ${Math.round(c[3] * 100)}%` : h;
}

export const over = (top, bottom) =>
  [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);

/** Exact match, allowing one step of rounding per channel. */
export const sameColor = (a, b) =>
  !!a && !!b && [0, 1, 2].every((i) => Math.abs(a[i] - b[i]) <= 1) && Math.abs(a[3] - b[3]) <= 0.015;
