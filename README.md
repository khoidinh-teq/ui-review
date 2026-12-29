# ui-review

A Claude Code plugin that compares a UI running on localhost with its Figma design before it reaches any other environment. It only reports; it never changes your code.

## What it checks

- **Design:** size, spacing, corner radius, borders, shadows, colors, opacity, font, font size, line height, number of lines, and missing elements. Extra text, icons, and images are listed too. Sizes may differ by up to 1px; colors and fonts must match. Every frame is measured twice, and the report has a separate table for each frame.
- **Scope:** only the frames you provide.
- **Text:** text that is cut off, runs out of its box or the card around it, or covers something else; text cut short with "..." where the design shows all of it; line breaks typed in the design.
- **Longer text:** each text that comes from data is made longer, one at a time, to find what other data would break. This is a separate table in the report. Labels written in the code are left out.
- **Widths (on request):** for responsive sites, broken layout at each width. For webview projects, also that on desktop the content column has the right width, is centered, has nothing outside it, and looks the same as on a phone.
- **States (from the frame, or on request):** hover, focus, modal, loading, error, empty, long text. Without a design, only broken layout is checked.
- **Old and new code:** differences in parts that were not changed on the current git branch are listed as "Old code", apart from the bugs of the current work.
- **Pictures:** each difference is shown cut out of the app and the design, with the element marked.
- **Differences caused by shared components:** listed separately for you to confirm, not counted as bugs.

The plugin does not check code conventions; that belongs in code review.

## Install

You only need to do this once.

### Step 1: Check the requirements

- [Node.js](https://nodejs.org) 22 or later. Check with `node --version`.
- Figma Desktop (the installed app, not the website), and access to the design file.
- [Claude Code](https://code.claude.com/docs) in the terminal. Check with `claude --version`.

### Step 2: Add the plugin to Claude Code

Run these in a terminal, one after the other:

```bash
claude plugin marketplace add khoidinh-teq/ui-review
```

```bash
claude plugin install ui-review@ui-review-local
```

### Step 3: Run setup

Start a **new** Claude Code session and type:

```
/ui-review:ui-review setup
```

Claude checks what is missing and asks before installing it. After you agree, it installs:

- [agent-browser](https://www.npmjs.com/package/agent-browser), which opens and measures the page
- Chrome for Testing, if you have no Chrome
- [figma-ui-mcp](https://github.com/TranHoaiHung/figma-ui-mcp) by TranHoaiHung, which reads the design from Figma. It goes into `~/.ui-review/`.

You do not need to clone anything or add an MCP server. If you already have the figma-ui-mcp MCP server, it keeps working.

### Step 4: Add the plugin to Figma

1. Open Figma Desktop and open any file.
2. Choose **Plugins → Development → Import plugin from manifest...**
3. Select the `manifest.json` that setup shows, usually `~/.ui-review/node_modules/figma-ui-mcp/plugin/manifest.json`. On a Mac, press **Cmd + Shift + G** in the file window to paste the path.
4. Run **Plugins → Development → Figma UI MCP Bridge**, then tell Claude you are done. The installation is complete when every check is ready.

## Use

1. In Figma, open the page that contains the frame, run **Plugins → Development → Figma UI MCP Bridge**, and keep its window open until the review is done.
2. Start your project on localhost.
3. In Figma, right-click the frame and choose **Copy/Paste as → Copy link to selection**.
4. Start Claude Code in your project folder and type:

   ```
   /ui-review:ui-review http://localhost:3000/orders <Figma frame link>
   ```

How each frame was measured is saved, so next time the frame link is enough. The configuration is in `.ui-review/config.json`; commit it to share it with your team. Reports are in `.ui-review/reports/` and stay out of git.

## Update

```bash
claude plugin marketplace update ui-review-local
```

```bash
claude plugin update ui-review@ui-review-local
```

Then start a new Claude Code session.

## If something does not work

Run `/ui-review:ui-review setup` again; it shows what is not ready.

| Problem | What to do |
|---|---|
| `command not found: claude` | Install Claude Code (step 1), then open a new terminal |
| `/ui-review:ui-review` is not found | Start a new Claude Code session |
| "The Figma plugin is not connected" | Run **Figma UI MCP Bridge** in Figma again and keep its window open. It connects within a few seconds. |
| "Figma did not answer in time" | Bring the Figma window to the front and try again. Figma works slowly in the background. |
| "The frame is not in the file..." or "not on the page..." | Open the file and page that contain the frame in Figma |
| npm has no permission to install (`EACCES`) | Install `agent-browser` another way, for example `brew install agent-browser`, then run setup again |

## Development

Clone the repository and use the path to your clone in `/plugin marketplace add`. Run the tests with `node --test tests/`; the ones that open a browser are skipped if agent-browser is not installed.

## Limitations

- Used on macOS so far; Windows and Linux have not been tried.
- Sizes read from Figma are rounded to 1px.
- Gradients, image content, and icon shapes are checked by looking at screenshots, not by measuring.
- The Figma bridge does not provide shadow opacity, border widths that differ per side, or text with several colors in one font style. The report notes where this applies.
- Old and new code are told apart by file: an old part of a file that was changed counts as new. The agent checks the lines behind each bug. Elements that cannot be traced to a file stay bugs.
- Figma does not say where text wraps by itself, so the agent compares those line breaks in the screenshots.
- Longer text is tried on text that is already on the page, except dates and times. Numbers are tried with a larger amount, and only addresses, links, and single words are also tried as one long word. Layout that JavaScript adjusts to its content is not updated during the trial. For a list, one row of each kind is tried.
- Lines thinner than 1px in the design (hairlines) arrive as 1px; compare them in the screenshots.
- Layers completely covered by an opaque layer are left out, and the report counts them.
- `::before` and `::after` are measured only when absolutely positioned and not rotated; the report counts the others.
- Component names are available when running a dev server. For production builds or server components, add a `selector` in the configuration.
- Data states are simulated in the browser. Data fetched on the server needs its own seed or mock.
- If the dev server's root page `/` returns an empty 404, a sign-in session stored in localStorage cannot be restored. Cookie sessions are not affected.
- agent-browser stores sign-in sessions in your home folder, outside the repo. Set `AGENT_BROWSER_ENCRYPTION_KEY` to encrypt them.
