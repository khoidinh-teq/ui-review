# `.ui-review/config.json`

Commit this file to share it with your team. The `reports/` folder is already ignored by git.

```jsonc
{
  "baseUrl": "http://localhost:3000",
  "base": "origin/develop",      // optional: code changed since this branch is new, the rest is old; found automatically when left out
  "tolerance": 1,                // px, for sizes and spacing; colors and fonts must always match
  "layout": {
    "mode": "webview",           // one phone-style column, centered on an empty background on desktop
    "min": 360, "max": 430,      // smallest and largest column width
    "desktop": 1280,             // width used to check the column
    "ignoreOutside": [".qr-panel"] // parts that are meant to be outside the column
  },
  // or: "layout": { "mode": "responsive", "widths": [375, 768, 1440] }
  "sharedComponents": [          // found by init; design differences here become "To confirm"
    // selector: root class, needed only when the page does not expose component names (production builds, server components)
    { "name": "Button", "path": "src/components/ui/Button.tsx", "selector": ".btn" }
  ],
  "uiKitPrefixes": ["ant-"],     // UI kit classes, treated as shared components
  "screens": [{
    "name": "orders", "url": "/orders",
    // root, steps, viewport, and height can be set on the screen or on a frame; the frame wins
    // viewport: page width, needed only when the frame is part of a page (popup, card)
    "frames": [
      { "nodeId": "12:34", "width": 393, "state": "default" },
      { "nodeId": "13:07", "width": 315, "viewport": 393, "state": "confirm", "root": "[role=dialog]", "steps": ["click #edit", "wait [role=dialog]"] },
      { "nodeId": "15:02", "width": 393, "state": "empty", "mock": [{ "match": "/api/orders", "mode": "empty" }] }
    ],
    "matches": { "12:56": "[data-testid=total]" }  // manual pairs, for when automatic matching is wrong
  }],
  "approvedDeviations": [{
    "component": "Button", "property": "Height", "design": "40px", "actual": "44px",
    "decision": "Keep 44px, as in the design system", "by": "designer", "date": "2026-01-31"
  }]
}
```

Saved URLs have ids and secrets replaced with `<placeholders>`. A screen with a placeholder in its URL needs `--url` each time.

Run `init` again to update the component list. Screens, approved differences, and selectors you added are kept.

An approval applies only to the exact pair of values recorded. If the design or the component changes, the agent asks again.
