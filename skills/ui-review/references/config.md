# `.ui-review/config.json`

Nên commit file này để cả team dùng chung. Thư mục `reports/` đã được bỏ qua trong git.

```jsonc
{
  "baseUrl": "http://localhost:3000",
  "tolerance": 1,                // px cho kích thước và khoảng cách; màu và font luôn phải khớp
  "layout": {
    "mode": "webview",           // một cột kiểu điện thoại, trên desktop nằm giữa nền trống
    "min": 360, "max": 430,      // bề rộng nhỏ nhất và lớn nhất của cột
    "desktop": 1280,             // bề rộng dùng để kiểm tra cột
    "ignoreOutside": [".qr-panel"] // phần cố ý nằm ngoài cột
  },
  // hoặc: "layout": { "mode": "responsive", "widths": [375, 768, 1440] }
  "sharedComponents": [          // tự tìm khi chạy init; lệch design ở đây thành "Cần bạn confirm"
    // selector: class gốc, chỉ cần khi trang không cho biết tên component (bản build production, server component)
    { "name": "Button", "path": "src/components/ui/Button.tsx", "selector": ".btn" }
  ],
  "uiKitPrefixes": ["ant-"],     // class của UI kit, coi như component có sẵn
  "screens": [{
    "name": "orders", "url": "/orders",
    // root, steps, viewport, height đặt ở màn hoặc ở từng frame; frame được ưu tiên
    // viewport: chiều rộng trang, chỉ cần khi frame là một phần của trang (popup, card)
    "frames": [
      { "nodeId": "12:34", "width": 393, "state": "default" },
      { "nodeId": "13:07", "width": 315, "viewport": 393, "state": "confirm", "root": "[role=dialog]", "steps": ["click #edit", "wait [role=dialog]"] },
      { "nodeId": "15:02", "width": 393, "state": "empty", "mock": [{ "match": "/api/orders", "mode": "empty" }] }
    ],
    "matches": { "12:56": "[data-testid=total]" }  // ghép tay khi tự động ghép sai
  }],
  "approvedDeviations": [{
    "component": "Button", "property": "Chiều cao", "design": "40px", "actual": "44px",
    "decision": "Giữ 44px theo design system", "by": "designer", "date": "2026-01-31"
  }]
}
```

Chạy lại `init` để cập nhật danh sách component. Màn, khác biệt đã duyệt và `selector` thêm tay được giữ nguyên.

Duyệt khác biệt chỉ có hiệu lực với đúng cặp giá trị đã ghi. Nếu design hoặc component đổi, agent sẽ hỏi lại.
