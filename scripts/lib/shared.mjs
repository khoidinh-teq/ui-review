// Finds a project's shared components, so differences they cause go to "confirm" instead of "bug".
import fs from "node:fs";
import path from "node:path";
import { listFiles } from "./config.mjs";
const CODE = /\.(tsx|jsx|vue|svelte|ts|js|mjs)$/, VIEW = /\.(tsx|jsx|vue|svelte)$/;
const TEST = /(\.(test|spec|stories|d)\.[a-z]+$)|(^|\/)(__tests__|__mocks__|tests?|e2e|cypress)\//;
const KITS = { antd: "ant-", "ant-design-vue": "ant-", "@mui/material": "Mui", "element-plus": "el-", "element-ui": "el-", vuetify: "v-", "@chakra-ui/react": "chakra-", "@mantine/core": "mantine-", primevue: "p-", "naive-ui": "n-", quasar: "q-" };
const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const read = (root, f) => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return ""; } };
const count = (o, k) => { o[k] = (o[k] || 0) + 1; };
const componentName = (f) => {
  const base = path.basename(f).replace(/\.[^.]+$/, "");
  const raw = base === "index" ? path.basename(path.dirname(f)) : base;
  return raw.replace(/(^|[-_.])(\w)/g, (_, __, c) => c.toUpperCase());
};

export function findShared(root) {
  const files = listFiles(root), deps = {};
  for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x))) {
    try { const j = JSON.parse(read(root, f)); Object.assign(deps, j.dependencies, j.devDependencies); } catch { /* skip */ }
  }
  // shared components, ranked by how often they are imported
  // Imports are resolved to files, because large projects reuse names such as Footer or Typography.
  const uses = {};
  const code = files.filter((f) => CODE.test(f) && !TEST.test(f));
  const stem = (f) => f.replace(/\.[^./]+$/, "").replace(/\/index$/, "");
  const byStem = new Map(), byTail = new Map();
  for (const f of code) {
    byStem.set(stem(f), f);
    const parts = stem(f).split("/");
    for (let k = 1; k < Math.min(parts.length, 4); k++) { const t = parts.slice(k).join("/"); byTail.set(t, byTail.has(t) && byTail.get(t) !== f ? null : f); }
  }
  const locate = (spec, from) => {
    if (spec.startsWith(".")) return byStem.get(stem(path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)) + ".x"));
    const p = spec.replace(/^[@~#]\/?/, "").replace(/\/index$/, "");
    return byStem.get("src/" + p) || byStem.get(p) || byStem.get("app/" + p) || byTail.get(p);
  };
  for (const f of code) {
    const text = read(root, f), hit = new Set();
    for (const m of text.matchAll(/import\s+([^;'"]*?)\s*from\s*["']([^"']+)["']/g)) {
      const pkg = m[2].split("/").slice(0, m[2].startsWith("@") ? 2 : 1).join("/");
      if (deps[pkg] || /^node:/.test(m[2]) || /^type\s/.test(m[1])) continue;
      const target = locate(m[2], f);
      if (!target) continue;
      if (VIEW.test(target) && target !== f) hit.add(target);
      // Barrel file: credit the component of that name in the same folder.
      if (/(^|\/)index\.(ts|js)$/.test(target)) for (const id of m[1].replace(/[{}*]/g, ",").split(",")) {
        const n = flat(id.trim().split(/\s+as\s+/)[0]);
        const c = n && code.find((x) => VIEW.test(x) && x.startsWith(path.posix.dirname(target) + "/") && flat(componentName(x)) === n);
        if (c) hit.add(c);
      }
    }
    hit.forEach((x) => count(uses, x));
  }
  const sharedDir = /(^|\/)(components?\/(ui|common|commons|shared|base|atoms|molecules|core|elements|global)|shared\/(ui|components)|packages\/[^/]*ui[^/]*|ui\/components)\//i;
  const shared = [];
  for (const f of code.filter((x) => VIEW.test(x))) {
    const name = componentName(f), n = uses[f] || 0;
    const inShared = sharedDir.test(f);
    if (!inShared && !(n >= 3 && /(^|\/)components?\//i.test(f))) continue;
    if (/(^|\/)(icons?|svgs?)\//i.test(f)) continue;
    shared.push({ name, path: f, uses: n });
  }
  shared.sort((a, b) => b.uses - a.uses);
  return { sharedComponents: shared.slice(0, 120), uiKitPrefixes: [...new Set(Object.keys(KITS).filter((d) => d in deps).map((k) => KITS[k]))] };
}
