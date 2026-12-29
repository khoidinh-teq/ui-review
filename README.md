# ui-review

A Claude Code plugin that compares a UI running on localhost with its Figma design before it reaches any other environment. It only reports; it never changes your code.

## What it checks

- **Design:** size, spacing, corner radius, borders, shadows, colors, opacity, font, font size, line height, number of lines, and missing elements. Extra text, icons, and images are listed too. Sizes may differ by up to 1px; colors and fonts must match. Every frame is measured twice, and the report has a separate table for each frame.
- **Scope:** only the frames you provide.
- **Widths (on request):** for responsive sites, broken layout at each width. For webview projects, also that on desktop the content column has the right width, is centered, has nothing outside it, and looks the same as on a phone.
- **States (from the frame, or on request):** hover, focus, modal, loading, error, empty, long text. Without a design, only broken layout is checked.
- **Old and new code:** differences in parts that were not changed on the current git branch are listed as "Old code", apart from the bugs of the current work.
- **Pictures:** each difference is shown cut out of the app and the design, with the element marked.
- **Differences caused by shared components:** listed separately for you to confirm, not counted as bugs.

The plugin does not check code conventions; that belongs in code review.

## Install

You need Node 22 or later, Figma Desktop, and access to the design file.

1. In Claude Code in a terminal, add the plugin, then start a new session:

   ```
   /plugin marketplace add khoidinh-teq/ui-review
   /plugin install ui-review@ui-review-local
   ```

2. In the new session, run:

   ```
   /ui-review:ui-review setup
   ```

   It checks your machine and, after you agree, installs what is missing: [agent-browser](https://www.npmjs.com/package/agent-browser), Chrome for Testing if you have no Chrome, and [figma-ui-mcp](https://github.com/TranHoaiHung/figma-ui-mcp) by TranHoaiHung, which reads the design from Figma. The last one goes into `~/.ui-review/`.

3. Import the Figma plugin once: in Figma Desktop, open any file, choose Plugins → Development → Import plugin from manifest..., and select the file that setup shows. On a Mac, press Cmd+Shift+G in the file window to paste the path.

You do not need to add the figma-ui-mcp MCP server to Claude Code. If you already have it, it keeps working.

### Update

```
claude plugin marketplace update ui-review-local
claude plugin update ui-review@ui-review-local
```

Then start a new session.

## Use

Open the page that contains the frame in Figma Desktop, run Plugins → Development → **Figma UI MCP Bridge**, and keep its window open until the review is done. Then, in Claude Code:

```
/ui-review:ui-review http://localhost:3000/orders <Figma frame link>
```

How each frame was measured is saved, so next time the frame link is enough. The configuration is in `.ui-review/config.json`; commit it to share it with your team. Reports are in `.ui-review/reports/` and stay out of git.

## If something does not work

Run `/ui-review:ui-review setup` again; it shows what is not ready.

- **"The Figma plugin is not connected":** run the plugin in Figma again and keep its window open. It connects within a few seconds.
- **"Figma did not answer in time":** bring the Figma window to the front and try again. Figma works slowly in the background.
- **"The frame is not in the file that is open in Figma" or "not on the page":** open the file and page that contain the frame.
- **npm has no permission to install globally:** run `npm install -g agent-browser` yourself in the way your machine allows, then run setup again.

## Development

Clone the repository and use the path to your clone in `/plugin marketplace add`. Run the tests with `node --test tests/`; the ones that open a browser are skipped if agent-browser is not installed.

## Limitations

- Used on macOS so far; Windows and Linux have not been tried.
- Sizes read from Figma are rounded to 1px.
- Gradients, image content, and icon shapes are checked by looking at screenshots, not by measuring.
- The Figma bridge does not provide shadow opacity, border widths that differ per side, or text with several colors in one font style. The report notes where this applies.
- Old and new code are told apart by file: an old part of a file that was changed counts as new. The agent checks the lines behind each bug. Elements that cannot be traced to a file stay bugs.
- Lines thinner than 1px in the design (hairlines) arrive as 1px; compare them in the screenshots.
- Layers completely covered by an opaque layer are left out, and the report counts them.
- `::before` and `::after` are measured only when absolutely positioned and not rotated; the report counts the others.
- Component names are available when running a dev server. For production builds or server components, add a `selector` in the configuration.
- Data states are simulated in the browser. Data fetched on the server needs its own seed or mock.
- If the dev server's root page `/` returns an empty 404, a sign-in session stored in localStorage cannot be restored. Cookie sessions are not affected.
- agent-browser stores sign-in sessions in your home folder, outside the repo. Set `AGENT_BROWSER_ENCRYPTION_KEY` to encrypt them.
