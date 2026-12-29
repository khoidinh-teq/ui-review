#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import * as cfg from "./lib/config.mjs";
import * as figma from "./lib/figma.mjs";
import * as browser from "./lib/browser.mjs";
import { compare, confirmTwice } from "./lib/compare.mjs";
import { findShared } from "./lib/shared.mjs";
import { compareWidths } from "./lib/widths.mjs";
import { report } from "./lib/report.mjs";

const USAGE = `ui-review <lệnh>   (chạy trong thư mục dự án; chỉ ghi vào .ui-review/)

  doctor                                 kiểm tra công cụ
  init                                   tìm component dùng chung, ghi .ui-review/config.json
           --mode webview --min 360 --max 430 --desktop 1280
           --mode responsive --widths 375,768,1440
                                         khai báo kiểu màn, chỉ cần cho lệnh widths
  bridge   --stop                        dừng cầu nối Figma gắn kèm (tự dừng sau 10 phút không dùng)
  frames                                 liệt kê frame và phần đang chọn trong Figma
  design   --node <id|link> --out <dir>  tải cây design và ảnh
  login    --url <url> | --done          đăng nhập một lần, lưu phiên ngoài repo
  capture  --url <url> --width <n> --out <dir> [--height n] [--state tên] [--screen tên]
           [--root selector] [--step "hover .btn"]... [--stretch selector] [--mock rules.json]
           [--attach phiên]              đo trong tab của phiên agent-browser đã gắn vào Chrome đang mở
           [--dark]                      đo trang; <dir> có design.json thì so luôn, không thì chỉ kiểm tra vỡ layout
  check    --frame <id|link> --url <url> --out <dir> [--width n] [--screen tên] [các tham số của capture]
                                         chỉ kiểm tra frame được đưa: tải design, đo hai lần, giữ kết quả giống nhau;
                                         --width là chiều rộng trang, chỉ cần khi frame là một phần của trang
  widths   --url <url> --out <dir> [các tham số của capture]
                                         đo mọi bề rộng trong "layout"; webview thì kiểm tra cột ở desktop và so các bề rộng
  compare  --out <dir>                   so lại từ số đo đã lưu
  snippet  --out <dir> [--root selector]  tạo đoạn mã để đo trong trình duyệt CLI không với tới
  import   --out <dir> [--state tên]      nhận kết quả đo từ stdin
  report   --dir <dir> [--title tên]     gộp thành report.md
`;
const [cmd, ...rest] = process.argv.slice(2);
const s = { type: "string" }, b = { type: "boolean" }, many = { type: "string", multiple: true };
const main = async () => {
  if (!cmd || cmd === "help" || process.argv.includes("--help")) return console.log(USAGE);
  const { values: o } = parseArgs({ args: rest, options: { node: s, out: s, url: s, done: b, stop: b, width: s, height: s, state: s, screen: s, frame: many, root: s, step: many, stretch: s, mock: s, dark: b, attach: s, mode: s, min: s, max: s, desktop: s, widths: s, dir: s, title: s, project: s } });
  const need = (...ks) => ks.forEach((k) => { if (!o[k]) throw new Error(`Thiếu --${k}`); });
  const root = path.resolve(o.project || cfg.projectRoot());
  const config = cfg.loadConfig(root);
  const print = (x) => console.log(JSON.stringify(x, null, 2));
  const inside = (p) => { // never write outside .ui-review
    const abs = path.resolve(root, p), home = path.join(cfg.ensureDir(root), "reports");
    if (abs !== home && !abs.startsWith(home + path.sep)) throw new Error(`--out phải nằm trong ${path.relative(root, home)}/`);
    fs.mkdirSync(abs, { recursive: true });
    return abs;
  };

  const shoot = (width, out, f = {}, screen = config?.screens?.find((x) => x.name === o.screen)) => {
    const l = config?.layout;
    if (l?.mode === "webview" && width < l.min) throw new Error(`${width}px nhỏ hơn bề rộng tối thiểu ${l.min}px mà dự án hỗ trợ`);
    return browser.capture(root, {
      attach: o.attach, url: o.url || f.url, width, height: Number(o.height) || f.height, out, state: o.state || f.state, root: o.root || f.root, steps: o.step || f.steps, stretch: o.stretch, dark: o.dark || f.dark,
      mock: o.mock ? cfg.readJson(path.resolve(root, o.mock)) : f.mock, matches: screen?.matches, baseline: fs.existsSync(path.join(out, "design.json")) ? path.join(out, "design.png") : null,
      column: l?.mode === "webview" && width > l.max ? { max: l.max, ignore: l.ignoreOutside } : undefined,
    });
  };
  /** Saves how this frame was measured, so next time the frame link alone is enough. */
  const remember = (name, nodeId, m) => {
    const c = cfg.loadConfig(root);
    if (!c) return;
    let screen = (c.screens ||= []).find((x) => x.name === name);
    const u = new URL(m.url);
    // The config may be committed: record ids stay out of it.
    if (!screen) c.screens.push((screen = { name, url: (u.pathname + u.search).replace(/\d{5,}/g, "<id>"), frames: [] }));
    const frame = { nodeId, width: m.frameWidth, state: m.state };
    if (m.width !== m.frameWidth && m.width !== screen.viewport) frame.viewport = m.width;
    for (const k of ["root", "steps", "mock"]) if (m[k] && JSON.stringify(m[k]) !== JSON.stringify(screen[k])) frame[k] = m[k];
    screen.frames = [...(screen.frames || []).filter((x) => x.nodeId !== nodeId), { ...screen.frames?.find((x) => x.nodeId === nodeId), ...frame }];
    cfg.writeJson(cfg.configPath(root), c);
  };
  const saveLayout = (out, dom, kind) => cfg.writeJson(path.join(out, "layout.json"), { screen: o.screen || path.basename(path.dirname(out)), state: dom.state, kind, viewport: dom.viewport, warnings: dom.warnings, problems: dom.problems });

  switch (cmd) {
    case "doctor": {
      const v = browser.version(), bridge = await figma.ensureBridge().catch((e) => ({ error: e.message }));
      const checks = [
        { name: "Node 20+", ok: Number(process.versions.node.split(".")[0]) >= 20, detail: process.version },
        { name: "agent-browser", ok: !!v, detail: v || "Cài: npm i -g agent-browser && agent-browser install" },
        { name: "Cầu nối Figma", ok: !!bridge.port, detail: bridge.error || `cổng ${bridge.port}, ${bridge.readOnly ? "bản chỉ đọc gắn kèm" : "figma-ui-mcp đang chạy sẵn trên máy"}` },
        { name: "Plugin Figma", ok: !!bridge?.connected, detail: bridge?.connected ? bridge.sessions.map((x) => x.fileName).filter(Boolean).join(", ") || "đã kết nối" : figma.HELP },
        { name: "Cấu hình dự án", ok: !!config, detail: config ? "có" : "Chưa có, chạy init" },
      ];
      return print({ root, ready: checks.every((c) => c.ok), checks });
    }
    case "init": {
      const nums = (x) => String(x).split(",").map(Number);
      const layout = !o.mode ? config?.layout && cfg.checkLayout(config.layout) : cfg.checkLayout(o.mode === "webview" ? { mode: "webview", min: Number(o.min || 360), max: Number(o.max || 430), desktop: Number(o.desktop || 1280) } : { mode: o.mode, widths: nums(o.widths || "375,768,1440") });
      const found = findShared(root), { baseUrl = "http://localhost:3000", tolerance = 1, screens = [], approvedDeviations = [], sharedComponents, uiKitPrefixes } = config || {};
      // Selectors added by hand survive a new scan.
      const manual = (sharedComponents || []).filter((c) => c.selector);
      const shared = found.sharedComponents.map((c) => ({ ...c, ...manual.find((m) => m.path === c.path) }));
      cfg.ensureDir(root);
      cfg.writeJson(cfg.configPath(root), { baseUrl, tolerance, ...(layout && { layout: { ...config?.layout?.mode === layout.mode && config.layout, ...layout } }), sharedComponents: [...shared, ...manual.filter((m) => !shared.some((c) => c.path === m.path))], uiKitPrefixes: [...new Set([...(uiKitPrefixes || []), ...found.uiKitPrefixes])], screens, approvedDeviations });
      return print({ file: path.relative(root, cfg.configPath(root)), layout, sharedComponents: shared.length, top: shared.slice(0, 15).map((c) => c.name) });
    }
    case "bridge": if (!o.stop) throw new Error("Thiếu --stop"); return print(await figma.stopBridge());
    case "frames": return print(await figma.listFrames());
    case "design": need("node", "out"); return print(await figma.fetchDesign(o.node, inside(o.out)));
    case "login": if (o.done) return print(browser.loginDone(root)); need("url"); return print(browser.login(root, o.url));
    case "capture": {
      need("url", "width", "out");
      const out = inside(o.out), df = path.join(out, "design.json"), r = shoot(Number(o.width), out);
      const dom = cfg.readJson(path.join(out, "dom.json")), meta = { screen: o.screen || path.basename(out), state: dom.state };
      if (!fs.existsSync(df)) {
        saveLayout(out, dom);
        return print({ ...r, compared: false });
      }
      const c = compare(cfg.readJson(df), dom, config || {}, meta);
      cfg.writeJson(path.join(out, "compare.json"), c);
      return print({ compared: true, summary: c.summary, warnings: c.warnings, notes: c.notes, problems: c.problems, file: path.relative(root, path.join(out, "compare.json")) });
    }
    case "check": { // only the frames that were asked for, never the rest of the screen's list
      need("frame", "out");
      const done = [], screens = config?.screens || [];
      for (const id of new Set(o.frame.map(figma.nodeIdOf))) {
        const screen = (o.screen ? screens.find((x) => x.name === o.screen) : null) || screens.find((x) => x.frames?.some((f) => f.nodeId === id)), f = screen?.frames?.find((x) => x.nodeId === id) || {};
        const name = o.screen || screen?.name || `frame-${id.replace(/\W/g, "-")}`, state = o.state || f.state || "default";
        const url = o.url || (screen?.url && new URL(screen.url, config.baseUrl).href);
        if (!url) throw new Error("Thiếu --url: frame này chưa được dùng lần nào");
        if (/<|%3C/i.test(url)) throw new Error(`URL đã lưu còn chỗ cần điền (${screen.url}), hãy truyền --url`);
        cfg.assertLocal(url);
        const out = inside(path.join(o.out, `${state}-${id.replace(/\W/g, "-")}`)), at = { url, state, height: f.height || screen?.height, root: f.root ?? screen?.root, steps: f.steps ?? screen?.steps, mock: f.mock, dark: f.dark };
        try {
          fs.rmSync(path.join(out, "failed.json"), { force: true });
          const frame = await figma.fetchDesign(id, out), width = Number(o.width) || f.viewport || screen?.viewport || frame.width;
          const design = cfg.readJson(path.join(out, "design.json")), passes = [];
          for (const dir of [out, inside(path.join(out, "lan-2"))]) {
            shoot(width, dir, at, screen);
            passes.push(compare(design, cfg.readJson(path.join(dir, "dom.json")), config || {}, { screen: name, state }));
          }
          const c = confirmTwice(...passes);
          cfg.writeJson(path.join(out, "compare.json"), c);
          remember(name, id, { url, width, frameWidth: frame.width, state, root: o.root ?? at.root, steps: o.step ?? at.steps, mock: o.mock ? cfg.readJson(path.resolve(root, o.mock)) : at.mock });
          done.push({ frame: id, name: frame.name, width, state, summary: c.summary, warnings: c.warnings, notes: c.notes });
        } catch (e) {
          fs.rmSync(path.join(out, "compare.json"), { force: true });
          cfg.writeJson(path.join(out, "failed.json"), { screen: name, state, frame: { id }, error: e.message });
          done.push({ frame: id, state, error: e.message });
        }
      }
      return print({ frames: done });
    }
    case "widths": {
      need("url", "out");
      const layout = cfg.checkLayout(config?.layout), out = inside(o.out), state = o.state || "default", doms = {}, notes = [], runs = [], failed = [];
      for (const { w, kind } of cfg.requiredWidths(layout)) {
        const dir = inside(path.join(out, `${w}-${state}-layout`));
        try {
          shoot(w, dir);
          doms[kind] = cfg.readJson(path.join(dir, "dom.json"));
          saveLayout(dir, doms[kind], kind);
          runs.push({ width: w, problems: doms[kind].problems, warnings: doms[kind].warnings });
        } catch (e) { failed.push({ width: w, error: e.message }); } // the report shows it as not checked
      }
      const meta = { screen: o.screen || path.basename(out), state, notes };
      const findings = layout.mode === "webview" ? compareWidths(doms.min, doms.max, doms.desktop, config, meta) : [];
      cfg.writeJson(path.join(out, `widths-${state}.json`), { ...meta, findings });
      return print({ runs, findings: findings.map((f) => ({ id: f.id, category: f.category, element: f.node.name, property: f.property, was: f.design, now: f.actual, selector: f.element.selector })), notes, ...(failed.length && { failed }) });
    }
    case "snippet": { // for a browser the CLI cannot reach: the person pastes this into the DevTools console
      need("out");
      const out = inside(o.out), screen = config?.screens?.find((x) => x.name === o.screen);
      const js = fs.readFileSync(new URL("./lib/measure-page.js", import.meta.url), "utf8").replace("__OPTIONS__", () => JSON.stringify({ root: o.root, matches: screen?.matches }));
      const f = path.join(out, "measure-snippet.js");
      fs.writeFileSync(f, `copy(JSON.stringify(${js.trim().replace(/^(\/\/.*\n)+/, "").replace(/;$/, "")}))\n`);
      return print({ file: path.relative(root, f), next: "Dán vào DevTools Console, rồi chạy: pbpaste | ui-review import --out <dir>" });
    }
    case "import": {
      need("out");
      const dom = JSON.parse(fs.readFileSync(0, "utf8"));
      if (dom.error) throw new Error(dom.error);
      if (!Array.isArray(dom.nodes)) throw new Error("Dữ liệu dán không phải kết quả đo");
      cfg.assertLocal(dom.url);
      dom.state = o.state || "default";
      dom.warnings = ["Đo trong trình duyệt của người dùng, không có ảnh chụp tự động."];
      cfg.writeJson(path.join(inside(o.out), "dom.json"), dom);
      return print({ url: dom.url, viewport: dom.viewport, root: dom.root, elements: dom.nodes.length });
    }
    case "compare": { // re-run matching without opening the browser
      need("out");
      const out = inside(o.out), dom = cfg.readJson(path.join(out, "dom.json"));
      const c = compare(cfg.readJson(path.join(out, "design.json")), dom, config || {}, { screen: o.screen || path.basename(out), state: dom.state });
      cfg.writeJson(path.join(out, "compare.json"), c);
      return print(c.summary);
    }
    case "report": need("dir"); return print(report(inside(o.dir), o.title, config?.layout));
    default: throw new Error(`Không có lệnh ${cmd}\n\n${USAGE}`);
  }
};
main().catch((e) => { console.error(`Lỗi: ${e.message}`); process.exit(1); });
