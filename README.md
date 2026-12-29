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

## Requirements

1. Node 20 or later.
2. `npm i -g agent-browser && agent-browser install`
3. Figma Desktop, and access to the design file.
4. [figma-ui-mcp](https://github.com/TranHoaiHung/figma-ui-mcp) by TranHoaiHung, which reads the design from Figma. Install both parts once:
   - **MCP server:** run `claude mcp add --scope user figma-mcp -- npx figma-ui-mcp`, then restart Claude Code.
   - **Figma plugin:** download and unzip [plugin.zip](https://github.com/TranHoaiHung/figma-ui-mcp/raw/main/plugin.zip). In Figma Desktop, choose Plugins → Development → Import plugin from manifest... and select the unzipped `manifest.json`.

For each review, open the page that contains the frame in Figma Desktop, run Plugins → Development → **Figma UI MCP Bridge**, and keep its window open until the review is done.

## Install

In Claude Code in a terminal:

```
/plugin marketplace add khoidinh-teq/ui-review
/plugin install ui-review@ui-review-local
```

The repository is private, so you need access to it and a GitHub sign-in that git can use on your machine. Start a new Claude Code session after installing.

To update to the latest version, run in a terminal:

```
claude plugin marketplace update ui-review-local
claude plugin update ui-review@ui-review-local
```

To work on the plugin itself, clone the repository and use the path to your clone in `/plugin marketplace add`. Run the tests with `node --test tests/`; the one that opens a browser is skipped if agent-browser is not installed.

## Use

```
/ui-review:ui-review http://localhost:3000/orders <Figma frame link>
```

How each frame was measured is saved, so next time the frame link is enough. The configuration is in `.ui-review/config.json`; commit it to share it with your team. Reports are in `.ui-review/reports/` and stay out of git.

## Limitations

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
