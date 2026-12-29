// After the first UI file edited in a session, asks Claude to mention /ui-review when the work is done.
// Says it once per session and never runs the review itself.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
try {
  const input = JSON.parse(raw);
  const file = input.tool_input?.file_path || "";
  const ui = /\.(tsx|jsx|vue|svelte|css|scss|sass|less)$/.test(file) && !/\.(test|spec|stories)\.|[\\/](node_modules|\.ui-review)[\\/]/.test(file);
  const id = String(input.session_id || "").replace(/[^\w-]/g, "");
  if (ui && id) {
    const dir = path.join(os.tmpdir(), "ui-review-reminders");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, id), "", { flag: "wx" }); // throws when already reminded
    console.log(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext: "UI files were edited in this session. When the UI work is finished, tell the user in one sentence that they can type /ui-review:ui-review to compare it with the Figma design. Do not run the review yourself.",
      },
    }));
  }
} catch { /* a reminder must never block an edit */ }
