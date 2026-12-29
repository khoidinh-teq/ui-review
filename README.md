# ui-review

Plugin Claude Code để so UI trên localhost với design Figma trước khi đưa lên môi trường khác. Plugin chỉ báo cáo, không sửa code.

## Kiểm tra những gì

- **Design:** kích thước, khoảng cách, bo góc, viền, bóng, màu, font, cỡ chữ, line-height, số dòng, phần tử thiếu. Lệch tối đa 1px; màu và font phải khớp. Mỗi frame được đo hai lần, và báo cáo có một bảng riêng cho mỗi frame.
- **Phạm vi:** chỉ đúng frame bạn đưa.
- **Bề rộng (khi bạn yêu cầu):** web responsive thì kiểm tra vỡ layout ở từng bề rộng. Dự án webview thì thêm: trên desktop cột nội dung đúng bề rộng, nằm giữa, không có gì lọt ra ngoài và giống bản điện thoại.
- **Trạng thái (theo frame, hoặc khi bạn yêu cầu):** hover, focus, modal, loading, lỗi, rỗng, text dài. Không có design thì chỉ kiểm tra vỡ layout.
- **Khác design do component có sẵn:** tách riêng để bạn confirm, không tính là bug.

Plugin không kiểm tra convention của code; việc đó thuộc về code review.

## Cần có

1. Node 20 trở lên.
2. `npm i -g agent-browser && agent-browser install`
3. Figma Desktop và quyền mở file design.

Cầu nối đọc Figma đã gắn kèm trong plugin, không cần cài MCP. Chỉ cần import plugin Figma **một lần**:

1. Chạy `node <thư mục plugin>/scripts/ui-review.mjs doctor` để xem đường dẫn `manifest.json`.
2. Trong Figma Desktop: Plugins → Development → Import plugin from manifest... rồi chọn file đó.

Mỗi lần review, mở đúng trang chứa frame và chạy plugin **Figma UI MCP Bridge**. Cầu nối tự bật khi cần và tự tắt sau 10 phút không dùng.

## Cài

Trong Claude Code ở terminal:

```
/plugin marketplace add <đường dẫn tới thư mục này>
/plugin install ui-review@ui-review-local
```

## Dùng

```
/ui-review:ui-review http://localhost:3000/orders <link frame Figma>
```

Cách đo của mỗi frame được lưu lại, nên lần sau chỉ cần đưa link frame. Cấu hình nằm ở `.ui-review/config.json`, nên commit để cả team dùng chung. Báo cáo nằm ở `.ui-review/reports/` và không vào git.

## Quyền truy cập Figma

Cầu nối gắn kèm chỉ nghe trên máy bạn, chỉ cho đọc và từ chối mọi lệnh sửa Figma. Nếu máy đã chạy sẵn `figma-ui-mcp` thì plugin dùng luôn cái đó, và vẫn chỉ gọi lệnh đọc. Ngược lại, khi cầu nối gắn kèm đang giữ cổng, `figma-ui-mcp` sẽ không sửa được Figma; dừng bằng `ui-review.mjs bridge --stop`.

Cầu nối lấy từ [figma-ui-mcp](https://github.com/TranHoaiHung/figma-ui-mcp) của TranHoaiHung, giấy phép MIT. Các thay đổi ghi trong `vendor/figma-ui-mcp/README.md`.

## Giới hạn

- Kích thước đọc từ Figma được làm tròn tới 1px.
- Gradient, nội dung ảnh và hình dạng icon được xem bằng ảnh, không đo bằng số.
- Tên component đọc được khi chạy dev server. Với bản build production hoặc server component, thêm `selector` trong cấu hình.
- Trạng thái dữ liệu được giả lập ở trình duyệt. Dữ liệu lấy ở server cần seed hoặc mock riêng.
- Nếu trang gốc `/` của dev server trả về 404 rỗng, phiên đăng nhập lưu bằng localStorage sẽ không nạp lại được. Đăng nhập bằng cookie không bị ảnh hưởng.
- Phiên đăng nhập do agent-browser lưu trong thư mục người dùng, ngoài repo. Đặt `AGENT_BROWSER_ENCRYPTION_KEY` nếu muốn mã hoá.
