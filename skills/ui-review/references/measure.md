# Measuring one screen

`UR` is the CLI command and `OUT` is the report folder. Each frame and state has its own subfolder, for example `OUT/1440-default`.

## 1. Compare with the design

Measure only the frames you were given:

```
UR check --frame <id|link> --url <url> --out OUT [--width <n>] [--root <sel>] [--step ...] [--state <name>] [--attach <session>]
```

This downloads the latest design, measures the page twice independently, keeps only the differences seen both times, and saves the setup so that `--frame` is enough next time. An `unstable` result means the two passes disagree: find the cause (changing data, slow images, animation) and run it again; do not report it as a bug.

A frame is done when nothing is `unstable`, there are no warnings, and every design element is either matched or confirmed from the screenshots to be missing. Otherwise add `matches` and measure again.

Differences are split into new and old code by comparing the current branch with the branch it started from, which is named in the report. If that is the wrong branch, add `--base <branch>` (or `base` in the configuration). If the caller says which part of the page is new, pass `--new "<selector>"` instead. If the notes say that no UI file changed, tell the caller that old code could not be told apart.

`check` also makes each text that comes from data longer, one at a time, and lists what breaks under `longText` in `compare.json`, with the texts in `long-text.png`. Labels written in the code are left out and only named. `capture` does this with `--long-text`.

`design` and `capture` are single-pass versions, for trying things out or finding selectors. When the frame is a whole page, the width comes from the frame.

If the frame is only part of a page (card, modal), add `--root "<selector>"` and set `--width` to the real page width. Choose the layer that carries the block's background and corner radius, usually the outermost one (`.ReactModal__Content` with react-modal), not the content layer inside it.

To measure in the Chrome the user already has open: they turn on remote debugging, you run `agent-browser --session <name> --auto-connect tab new <url>`, then add `--attach <name>`. Work only in the tab you opened, and close only that tab when done. Do not run `close` on this session.

If `actual.png` shows the sign-in page although the user has signed in, stop and tell the caller: either the session has expired, or the root page `/` returns no content, so the session cannot be restored.

If a frame fails with "The page redirected from ... to ...", stop and pass that message to the caller: the user has to sign in or reconnect the account themselves.

Read `warnings` and `notes` before the findings. A width mismatch, a redirect, or fewer than about 70% of elements matched means the measurement is not usable yet: fix the cause and measure again instead of reporting a flood of differences.

## 2. Put the page in the frame's state

| State | How |
|---|---|
| Hover, focus | `--step "hover <sel>"`, `--step "focus <sel>"` |
| Active | `--step "hover <sel>" --step "mouse down"` |
| Modal, dropdown | `--step "click <sel>" --step "wait <sel>"` |
| Typed text | `--step "fill <sel> <text>"`; if the selector contains spaces, `--step '["fill", "<sel>", "<text>"]'` |
| Disabled | Find an element that is already disabled, or leave a required field empty |
| Loading, error, empty | `--mock file.json` with `[{"match":"/api/orders","mode":"loading"}]`; modes are `loading`, `error`, `empty`, and `body` |
| Long text | `--stretch "<sel>"` |
| Many items | mode `body` with a long array in the real API structure |

- Name the state with `--state`, and use a separate `--out` folder for each one. If asked to look at a state without a frame, use `capture`, which checks only for broken layout.
- Find the API path in the code. Check whether an empty response is `[]` or `{ "items": [] }`, and use `body` to match that structure.
- `--mock` only intercepts requests made by the browser. If there is a warning that no request matched, or the data is fetched on the server, record that state in `notTested`.
- Do not press buttons that change real data (submit, delete, pay).

## 3. Judge each finding

Open `design.png`, `actual.png`, and `diff.png`. Use `diff.png` only as a guide, because the two sides render text differently. For each finding in `compare.json`:

- **Find the cause in the code** and record the file and line. If one cause produces several differences, keep one main id and mention the others in its note.
- **`via: position` or `geometry`** is a guessed match; confirm it from the screenshots.
- **Missing element:** look for it in the screenshot first. If it is there but was not matched, return its selector so it can be saved in `matches`, and measure that element separately.
- **`confirm`:** open the component and look at its variants. If a variant fits the design and the code chose the wrong one, change it to `bug`. If the page overrides the component's style, that is also a `bug`. Otherwise keep `confirm` with 2-3 options.
- **`existing`:** the element is drawn by files that did not change on this branch, so it already differed from the design. Still find the cause, but give no `category` unless it is a `false-positive`. If the cause is a line that did change (check with `git diff <base> -- <file>` or `git blame`), add `"age": "new"`; if a `bug` comes from lines that did not change, add `"age": "old"`.
- **Line breaks:** for each entry in `lineBreaks` of `compare.json`, compare its `lines` with the same text in `design.png`. If a line starts at another word, add it to `extra` with property "Line breaks" as `confirm`, because the browser and Figma wrap slightly differently; if the cause is a wrong width or a wrong `word-break` or `text-wrap` in the code, it is a `bug`.
- **`longText`:** these are not differences from the design. For each one, find the style that causes it and record `file`, `line`, and a `note` with the fix under its id in `findings` of `verdicts.json`. If the text can never be that long (a fixed list of values, a limit in the form or API that you found in the code), use `false-positive` and say why.
- **`content`:** leave sample data as it is. If a label, heading, or button has the wrong text, change it to `bug`.
- **Design measurements are rounded to 1px**, so check 1-2px differences in nested frames in Figma.
- **Letter spacing with two values** means Figma did not say whether the unit is px or %. Check the unit in Figma before concluding.
- **`Total offset`** means each gap is within tolerance but the errors add up along the list. Look for one cause, such as a wrong gap or line height.
- **`Extra element`** for an icon or image may only mean it was not matched. Check the screenshots; if it really is extra, change it to `bug`.
- Look at the screenshots for what measuring cannot catch: anything `notes` says was not checked, gradients, wrong images, wrong icons, layer order, and extra elements in `extras`.

Write `OUT/verdicts.json`:

```json
{
  "summary": "One or two sentences with the conclusion.",
  "findings": {
    "a1b2c3d4": { "category": "bug", "file": "src/pages/Orders.tsx", "line": 21, "note": "Cause" },
    "e5f6a7b8": { "category": "confirm", "note": "...", "options": ["Keep the component", "Add an md size"] },
    "0f1e2d3c": { "category": "false-positive", "note": "Specific reason" }
  },
  "extra": [{ "title": "Icon", "property": "Wrong icon", "design": "...", "actual": "...", "severity": "medium", "file": "...", "line": 1, "frame": "12:34", "selector": "<element in dom.json>", "layer": "<Figma node id>" }],
  "notTested": ["Error state: the data is fetched on the server"]
}
```

For `extra`, give `selector` (a `sel` from `dom.json`) and `layer` when you can: the report cuts the pictures from them.

`category`: `bug`, `confirm`, `content`, `false-positive`. Dismissing a finding needs a reason that can be verified. If you are not sure, keep it and say so. Write all text in this file in English.

## 4. Write the report

Run `UR report --dir OUT --title "<screen>"`. It lists old code in a table of its own and adds pictures of each difference, cut from the app and the design with the element marked. Open a few to check that the mark is in the right place.

## 5. Extra checks (only on request)

```
UR widths --url <url> --out OUT --screen <screen> [--root, --step, --state, --attach as for capture]
```

This measures every width in the configuration's `layout`; run it only when the user asks. Declare the layout first with `init --mode ...`: find the column width and breakpoints in the styles, then ask whether the project is `webview` (one phone-style column, centered on an empty background on desktop) or `responsive`. Without a design, do not guess how it should look.

| Mode | What is checked |
|---|---|
| `webview`, smallest and largest | Broken layout; blocks that fit exactly at the smallest width but do not stretch at the largest |
| `webview`, desktop | The content column has the right width and is centered; no text, image, button, header, or popup is outside it; sizes are the same as at the largest width |
| `responsive` | Broken layout only, because the layout is allowed to change with the width |

- For parts that are meant to be outside the column (such as a QR code panel beside it), ask the user, then add the selector to `layout.ignoreOutside`.
- Size differences between the largest width and desktop are always `confirm`. Find the CSS rule that causes them, usually a media query, and record the file and line in `verdicts.json`.
- A `failed` entry means that width was not checked, and the report says so.
