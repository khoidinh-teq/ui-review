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
3. MCP Figma: `claude mcp add --scope user figma-mcp -- npx figma-ui-mcp`
4. Figma Desktop, chạy plugin **Figma UI MCP Bridge** trong file design.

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

## Giới hạn

- Kích thước đọc từ Figma được làm tròn tới 1px.
- Gradient, nội dung ảnh và hình dạng icon được xem bằng ảnh, không đo bằng số.
- Tên component đọc được khi chạy dev server. Với bản build production hoặc server component, thêm `selector` trong cấu hình.
- Trạng thái dữ liệu được giả lập ở trình duyệt. Dữ liệu lấy ở server cần seed hoặc mock riêng.
- Nếu trang gốc `/` của dev server trả về 404 rỗng, phiên đăng nhập lưu bằng localStorage sẽ không nạp lại được. Đăng nhập bằng cookie không bị ảnh hưởng.
- Phiên đăng nhập do agent-browser lưu trong thư mục người dùng, ngoài repo. Đặt `AGENT_BROWSER_ENCRYPTION_KEY` nếu muốn mã hoá.
