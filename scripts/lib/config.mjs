import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const DIR = ".ui-review";
export const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
export function writeJson(f, data) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(data, null, 2) + "\n");
}
export function git(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 });
  } catch { return null; }
}
export const projectRoot = (cwd = process.cwd()) => git(cwd, ["rev-parse", "--show-toplevel"])?.trim() || cwd;
export const configPath = (root) => path.join(root, DIR, "config.json");
export function loadConfig(root) {
  const f = configPath(root);
  return fs.existsSync(f) ? readJson(f) : null;
}
/** Reports stay out of git; config.json is meant to be committed. */
export function ensureDir(root) {
  const d = path.join(root, DIR);
  fs.mkdirSync(d, { recursive: true });
  const gi = path.join(d, ".gitignore");
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, "reports/\n");
  return d;
}

/** Widths a screen must be checked at, besides the widths that have a design. */
export function requiredWidths(layout) {
  if (layout?.mode === "webview") return [[layout.min, "min"], [layout.max, "max"], [layout.desktop, "desktop"]].filter(([w]) => w).map(([w, kind]) => ({ w, kind }));
  return (layout?.widths || []).map((w) => ({ w, kind: "extra" }));
}
export function checkLayout(l) {
  if (!l) throw new Error('Chưa khai báo "layout" trong .ui-review/config.json. Chạy: init --mode webview --min 360 --max 430 --desktop 1280, hoặc init --mode responsive --widths 375,768,1440');
  const ok = l.mode === "webview" ? l.min > 0 && l.max >= l.min && (!l.desktop || l.desktop > l.max) : l.mode === "responsive" && l.widths?.length && l.widths.every((w) => w > 0);
  if (!ok) throw new Error(`"layout" không hợp lệ: ${JSON.stringify(l)}`);
  return l;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/;
export function assertLocal(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || !LOCAL.test(u.hostname))
    throw new Error(`Chỉ chạy trên localhost, không mở ${u.origin}`);
  return url;
}

const SKIP = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.nuxt|\.output|\.turbo|\.git|\.ui-review|storybook-static)(\/|$)/;
export function listFiles(root) {
  const out = git(root, ["ls-files", "-co", "--exclude-standard"]);
  let files = out?.split("\n").filter(Boolean);
  if (!files) {
    files = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        const rel = d ? `${d}/${e.name}` : e.name;
        if (SKIP.test(rel)) continue;
        if (e.isDirectory()) walk(rel);
        else files.push(rel);
      }
    };
    walk("");
  }
  return files.filter((f) => !SKIP.test(f) && fs.existsSync(path.join(root, f)));
}
